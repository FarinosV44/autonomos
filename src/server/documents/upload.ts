import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { detectFileKind, inspectPdf, KIND_EXT, KIND_MIME } from "@/lib/documents/file-type";
import type { SessionMfaState } from "@/lib/supabase/mfa-session";
import { sameOrigin } from "@/server/assistant/handler";
import { DOCUMENT_AI_UNAVAILABLE, MAX_FILE_BYTES, MAX_FILES_PER_REQUEST, MAX_PDF_PAGES, MAX_REQUEST_BYTES } from "./config";
import { HEIC_UNSUPPORTED } from "./preprocess";

/**
 * POST /api/documentos: subida de fotos o PDF de tickets y facturas (multipart, campo «files»).
 * Orden: sesión y segundo factor (401) → mismo origen (403, CSRF) → multipart (415) → función activa (503) → tamaño
 * (413) → límite por minuto (429) → por archivo: tamaño, tipo real por sus primeros bytes, HEIC, PDF (cifrado, contenido
 * activo, páginas), duplicado exacto por sha256 → almacenamiento privado en <usuario>/<uuid>.<ext> con el cliente de
 * SESIÓN (políticas del bucket) → alta del documento con el cliente de sesión (RLS) → lectura programada tras responder.
 */

export interface UploadDeps {
  sessionClient(): Promise<SupabaseClient | null>;
  mfaState(supabase: SupabaseClient): Promise<SessionMfaState | null>;
  configured(): boolean;
  serviceClient(): SupabaseClient | null;
  rateLimit(userId: string): { ok: boolean; headers: Record<string, string> };
  heicSupported(): Promise<boolean>;
  /** Lectura en segundo plano tras responder (after() en la ruta). */
  schedule(userId: string, ids: string[]): void;
  newId(): string;
}

export interface UploadResult {
  name: string;
  ok: boolean;
  id?: string;
  /** «duplicate»: ya subiste este mismo archivo (se enlaza el existente). */
  status?: "uploaded" | "duplicate";
  error?: string;
}

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const fail = (status: number, error: string, extra: Record<string, string> = {}) => Response.json({ error }, { status, headers: { ...NO_STORE, ...extra } });

/** Lee el cuerpo en streaming y corta en cuanto supera maxBytes (no se fía de Content-Length). */
export async function readBytesCapped(req: Request, maxBytes: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    buf.set(c, o);
    o += c.byteLength;
  }
  return buf;
}

/** Nombre original para mostrar: sin ruta, sin caracteres de control, como mucho 120 caracteres. */
export function safeFileName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? "";
  const s = base.replace(/[\u0000-\u001f\u007f<>"]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  return s || "documento";
}

const MB = 1024 * 1024;

/** Comprueba un archivo y devuelve sus datos listos para guardar, o el motivo del rechazo (texto para el usuario). */
export async function checkFile(bytes: Uint8Array, heicOk: () => Promise<boolean>): Promise<{ ok: true; kind: ReturnType<typeof detectFileKind> & string; pages: number | null } | { ok: false; error: string }> {
  if (bytes.byteLength === 0) return { ok: false, error: "El archivo está vacío." };
  if (bytes.byteLength > MAX_FILE_BYTES) return { ok: false, error: "El archivo pesa más de " + MAX_FILE_BYTES / MB + " MB. Haz la foto de nuevo o reduce el PDF." };
  const kind = detectFileKind(bytes);
  if (!kind) return { ok: false, error: "Formato no admitido: sube una foto (JPEG, PNG, WebP o HEIC) o un PDF." };
  if (kind === "heic" && !(await heicOk())) return { ok: false, error: HEIC_UNSUPPORTED };
  if (kind !== "pdf") return { ok: true, kind, pages: null };
  const pdf = inspectPdf(bytes);
  if (pdf.encrypted) return { ok: false, error: "El PDF está protegido con contraseña o cifrado y no se puede leer. Descárgalo sin protección o haz una captura." };
  if (pdf.active) return { ok: false, error: "El PDF contiene elementos activos (JavaScript o acciones) y no lo aceptamos por seguridad. Imprímelo a PDF de nuevo o haz una captura." };
  if (pdf.pages === null) return { ok: false, error: "No hemos podido leer las páginas del PDF. Prueba a imprimirlo de nuevo a PDF o haz una captura." };
  if (pdf.pages > MAX_PDF_PAGES) return { ok: false, error: "El PDF tiene " + pdf.pages + " páginas y el máximo es " + MAX_PDF_PAGES + ". Sube solo las páginas de la factura." };
  return { ok: true, kind, pages: pdf.pages };
}

export async function handleDocumentUpload(req: Request, deps: UploadDeps): Promise<Response> {
  const supabase = await deps.sessionClient();
  if (!supabase) return fail(401, "Inicia sesión para subir documentos");
  const state = await deps.mfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para subir documentos");
  if (state.blocked) return fail(401, "Verifica tu segundo factor para subir documentos");
  if (!sameOrigin(req)) return fail(403, "Petición no permitida");
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) return fail(415, "Envía los archivos como formulario");
  const service = deps.serviceClient();
  if (!deps.configured() || !service) return fail(503, DOCUMENT_AI_UNAVAILABLE);
  const userId = state.user.id;

  if (Number(req.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) return fail(413, "Demasiados datos de golpe: sube los archivos de uno en uno.");
  const body = await readBytesCapped(req, MAX_REQUEST_BYTES);
  if (body === null) return fail(413, "Demasiados datos de golpe: sube los archivos de uno en uno.");
  let form: FormData;
  try {
    form = await new Response(body as BodyInit, { headers: { "content-type": contentType } }).formData();
  } catch {
    return fail(400, "No hemos podido leer el envío.");
  }
  const files = form.getAll("files").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length === 0) return fail(400, "No has elegido ningún archivo.");
  if (files.length > MAX_FILES_PER_REQUEST) return fail(400, "Como mucho " + MAX_FILES_PER_REQUEST + " archivos a la vez.");
  const rate = deps.rateLimit(userId);
  if (!rate.ok) return fail(429, "Has subido muchos documentos seguidos: espera un minuto.", rate.headers);

  const results: UploadResult[] = [];
  const created: string[] = [];
  const bucket = supabase.storage.from("documents");
  for (const file of files) {
    const name = safeFileName(file.name);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const check = await checkFile(bytes, deps.heicSupported);
    if (!check.ok) {
      results.push({ name, ok: false, error: check.error });
      continue;
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    // Duplicado exacto (mismo archivo): la tabla ya lo impide con unique (owner_id, sha256); se enlaza el existente.
    const { data: existing } = await supabase.from("documents").select("id").eq("owner_id", userId).eq("sha256", sha256).maybeSingle<{ id: string }>();
    if (existing) {
      results.push({ name, ok: true, id: existing.id, status: "duplicate" });
      continue;
    }
    const path = userId + "/" + deps.newId() + "." + KIND_EXT[check.kind];
    const mime = KIND_MIME[check.kind];
    const up = await bucket.upload(path, bytes, { contentType: mime, upsert: false });
    if (up.error) {
      results.push({ name, ok: false, error: "No se ha podido guardar el archivo. Inténtalo de nuevo." });
      continue;
    }
    const ins = await supabase
      .from("documents")
      .insert({ owner_id: userId, storage_path: path, original_name: name, mime_type: mime, size_bytes: bytes.byteLength, sha256 })
      .select("id")
      .single<{ id: string }>();
    if (ins.error || !ins.data) {
      await bucket.remove([path]).catch(() => null);
      if (ins.error?.code === "23505") {
        const { data: again } = await supabase.from("documents").select("id").eq("owner_id", userId).eq("sha256", sha256).maybeSingle<{ id: string }>();
        results.push(again ? { name, ok: true, id: again.id, status: "duplicate" } : { name, ok: false, error: "Ya habías subido este archivo." });
      } else results.push({ name, ok: false, error: "No se ha podido registrar el documento. Inténtalo de nuevo." });
      continue;
    }
    if (check.pages !== null) await service.from("documents").update({ pages: check.pages }).eq("id", ins.data.id).eq("owner_id", userId);
    created.push(ins.data.id);
    results.push({ name, ok: true, id: ins.data.id, status: "uploaded" });
  }
  if (created.length > 0) deps.schedule(userId, created);
  const anyOk = results.some((r) => r.ok);
  return Response.json({ results }, { status: anyOk ? 201 : 422, headers: NO_STORE });
}
