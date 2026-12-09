import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { detectFileKind, inspectPdf, KIND_EXT, KIND_MIME, type DocFileKind } from "@/lib/documents/file-type";
import type { SessionMfaState } from "@/lib/supabase/mfa-session";
import { sameOrigin } from "@/server/assistant/handler";
import { planLimitMessage } from "@/server/billing/limits";
import { DOCUMENT_AI_UNAVAILABLE, UPLOAD_VOLUME, MAX_FILE_BYTES, MAX_FILES_PER_REQUEST, MAX_PDF_PAGES, MAX_REQUEST_BYTES, MAX_UPLOADS_IN_FLIGHT } from "./config";
import { HEIC_UNSUPPORTED } from "./preprocess";

/**
 * POST /api/documentos/subir: subida de UNA foto o PDF de un ticket o factura (multipart, campo «files»).
 * Orden: sesión y segundo factor (401) → mismo origen (403, CSRF) → límite por minuto (429) → multipart (415) → función
 * activa (503, falla cerrado) → política de privacidad y aviso de la lectura con IA aceptados en servidor (403) → subidas
 * en curso en el proceso (503) → tamaño (413) → archivo: tamaño, tipo real por sus primeros bytes, HEIC, PDF (cifrado,
 * contenido activo o externo, flujos no inspeccionables, páginas) → duplicado exacto por sha256 → archivo y alta con
 * service_role, SOLO tras comprobarlo: ruta <usuario>/<uuid>.<ext> construida aquí, `verified_at` y el titular de la
 * sesión (el cliente ya no puede subir al bucket ni dar de alta documentos) → lectura programada tras responder.
 */

export interface UploadDeps {
  sessionClient(): Promise<SupabaseClient | null>;
  mfaState(supabase: SupabaseClient): Promise<SessionMfaState | null>;
  configured(): boolean;
  serviceClient(): SupabaseClient | null;
  /** «any»: tope general (el del plan con importación masiva, antes de consultar nada); «standard»: el más bajo de los planes sin ella. */
  rateLimit(userId: string, tier: "any" | "standard"): { ok: boolean; headers: Record<string, string> };
  /** Plan con importación masiva (función `masiva`) y subidas de las últimas 24 h; lanza si no se puede comprobar (503). */
  volume(supabase: SupabaseClient, userId: string): Promise<{ bulk: boolean; usedLast24h: number }>;
  /** Plan del usuario si se conoce sin consultar (caché en memoria de unos segundos): false = SIN importación masiva. */
  knownBulk?(userId: string): boolean | undefined;
  consents(supabase: SupabaseClient, userId: string): Promise<{ privacy: boolean; notice: boolean }>;
  heicSupported(): Promise<boolean>;
  /** Lectura en segundo plano tras responder (after() en la ruta). */
  schedule(userId: string, ids: string[]): void;
  newId(): string;
  /** Tope de almacenamiento del plan (checkStorage): se comprueba con el tamaño real antes de guardar nada. */
  storage(supabase: SupabaseClient, userId: string, incomingBytes: number): Promise<{ ok: true } | { ok: false; message: string }>;
}

export interface UploadResult {
  name: string;
  ok: boolean;
  id?: string;
  /** «duplicate»: ya subiste este mismo archivo (se enlaza el existente). */
  status?: "uploaded" | "duplicate";
  error?: string;
}

export const PRIVACY_REQUIRED = "Acepta la política de privacidad para subir documentos.";
export const DOCUMENT_NOTICE_REQUIRED = "Antes de escanear, lee y acepta el aviso sobre cómo leemos tus documentos con IA.";

export const MINUTE_LIMIT = "Has subido muchos documentos seguidos: espera un minuto.";
/** Mensaje de los planes sin importación masiva (solo con el cobro activo puede haber uno): dice qué plan la incluye. */
export const MINUTE_LIMIT_STANDARD = MINUTE_LIMIT + " Para subir muchos de una vez, la importación masiva está en el plan Pro.";
export const dayLimitMessage = (bulk: boolean) =>
  "Has llegado al máximo de " + (bulk ? UPLOAD_VOLUME.bulk : UPLOAD_VOLUME.standard).perDay + " documentos subidos en 24 horas." + (bulk ? "" : " La importación masiva (plan Pro) admite más.") + " Vuelve a intentarlo más tarde.";

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const fail = (status: number, error: string, extra: Record<string, string> = {}, code?: string) => Response.json(code ? { error, code } : { error }, { status, headers: { ...NO_STORE, ...extra } });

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
export async function checkFile(bytes: Uint8Array, heicOk: () => Promise<boolean>): Promise<{ ok: true; kind: DocFileKind; pages: number | null } | { ok: false; error: string }> {
  if (bytes.byteLength === 0) return { ok: false, error: "El archivo está vacío." };
  if (bytes.byteLength > MAX_FILE_BYTES) return { ok: false, error: "El archivo pesa más de " + MAX_FILE_BYTES / MB + " MB. Haz la foto de nuevo o reduce el PDF." };
  const kind = detectFileKind(bytes);
  if (!kind) return { ok: false, error: "Formato no admitido: sube una foto (JPEG, PNG, WebP o HEIC) o un PDF." };
  if (kind === "heic" && !(await heicOk())) return { ok: false, error: HEIC_UNSUPPORTED };
  if (kind !== "pdf") return { ok: true, kind, pages: null };
  const pdf = inspectPdf(bytes);
  if (pdf.encrypted) return { ok: false, error: "El PDF está protegido con contraseña o cifrado y no se puede leer. Descárgalo sin protección o haz una captura." };
  if (pdf.active) return { ok: false, error: "El PDF contiene elementos activos o externos (JavaScript, acciones, enlaces, formularios o adjuntos) y no lo aceptamos por seguridad. Imprímelo a PDF de nuevo o haz una captura." };
  if (pdf.uninspectable) return { ok: false, error: "No hemos podido revisar el contenido de este PDF por dentro, así que no lo aceptamos. Imprímelo a PDF de nuevo o haz una captura." };
  if (pdf.pages === null) return { ok: false, error: "No hemos podido leer las páginas del PDF. Prueba a imprimirlo de nuevo a PDF o haz una captura." };
  if (pdf.pages > MAX_PDF_PAGES) return { ok: false, error: "El PDF tiene " + pdf.pages + " páginas y el máximo es " + MAX_PDF_PAGES + ". Sube solo las páginas de la factura." };
  return { ok: true, kind, pages: pdf.pages };
}

/** Subidas en curso en este proceso (todas las cuentas): acota la memoria ante muchas a la vez. */
let inFlight = 0;
export const uploadsInFlight = () => inFlight;

export async function handleDocumentUpload(req: Request, deps: UploadDeps): Promise<Response> {
  const supabase = await deps.sessionClient();
  if (!supabase) return fail(401, "Inicia sesión para subir documentos");
  const state = await deps.mfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para subir documentos");
  if (state.blocked) return fail(401, "Verifica tu segundo factor para subir documentos");
  if (!sameOrigin(req)) return fail(403, "Petición no permitida");
  const userId = state.user.id;
  // Límite por usuario justo después de saber quién es: antes de leer el cuerpo ni consultar nada.
  const rate = deps.rateLimit(userId, "any");
  if (!rate.ok) return fail(429, MINUTE_LIMIT, rate.headers, "rate_minute");
  // Si ya se sabe (memoria, unos segundos) que este usuario NO tiene la importación masiva, su tope estándar por minuto se
  // aplica ya, antes de las consultas de plan y de recuento: una cuenta gratuita no puede forzar 60 rondas por minuto.
  // Sin dato en memoria se consulta y se aplica después (misma garantía, un poco más tarde).
  let standardChecked = false;
  if (deps.knownBulk?.(userId) === false) {
    standardChecked = true;
    const std = deps.rateLimit(userId, "standard");
    if (!std.ok) return fail(429, MINUTE_LIMIT_STANDARD, std.headers, "rate_minute");
  }
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) return fail(415, "Envía los archivos como formulario");
  const service = deps.serviceClient();
  if (!deps.configured() || !service) return fail(503, DOCUMENT_AI_UNAVAILABLE);
  const consents = await deps.consents(supabase, userId);
  if (!consents.privacy) return fail(403, PRIVACY_REQUIRED);
  if (!consents.notice) return fail(403, DOCUMENT_NOTICE_REQUIRED);
  // Volumen del plan: la importación masiva (Pro) tiene topes más altos; el resto, los estándar. Lo decide el servidor.
  let volume: { bulk: boolean; usedLast24h: number };
  try {
    volume = await deps.volume(supabase, userId);
  } catch {
    return fail(503, "No hemos podido comprobar tu límite de subidas. Vuelve a intentarlo en unos segundos.", { "Retry-After": "5" });
  }
  if (!volume.bulk && !standardChecked) {
    const std = deps.rateLimit(userId, "standard");
    if (!std.ok) return fail(429, MINUTE_LIMIT_STANDARD, std.headers, "rate_minute");
  }
  // Tope diario BLANDO: se lee el recuento y luego se inserta (sin bloqueo), y borrar documentos lo libera; basta para
  // frenar abusos y volúmenes anómalos. Lo duro son el cupo de lecturas, el tope diario de llamadas al modelo y el
  // almacenamiento del plan (los tres, atómicos o con disparador en base de datos). Se aplica en `upload`, después de
  // comprobar si el archivo ya estaba subido (un duplicado no crea fila y no debe toparse con él).
  const dayFull = volume.usedLast24h >= (volume.bulk ? UPLOAD_VOLUME.bulk : UPLOAD_VOLUME.standard).perDay ? dayLimitMessage(volume.bulk) : null;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) return fail(413, "El archivo pesa demasiado: como mucho " + MAX_FILE_BYTES / MB + " MB.");
  if (inFlight >= MAX_UPLOADS_IN_FLIGHT) return fail(503, "Hay muchas subidas en curso. Vuelve a intentarlo en unos segundos.", { "Retry-After": "5" });
  inFlight += 1;
  try {
    return await upload(req, deps, supabase, service, userId, contentType, dayFull);
  } finally {
    inFlight -= 1;
  }
}

async function upload(req: Request, deps: UploadDeps, supabase: SupabaseClient, service: SupabaseClient, userId: string, contentType: string, dayFull: string | null): Promise<Response> {
  const body = await readBytesCapped(req, MAX_REQUEST_BYTES);
  if (body === null) return fail(413, "El archivo pesa demasiado: como mucho " + MAX_FILE_BYTES / MB + " MB.");
  let form: FormData;
  try {
    form = await new Response(body as BodyInit, { headers: { "content-type": contentType } }).formData();
  } catch {
    return fail(400, "No hemos podido leer el envío.");
  }
  const files = form.getAll("files").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length === 0) return fail(400, "No has elegido ningún archivo.");
  if (files.length > MAX_FILES_PER_REQUEST) return fail(400, "Sube los archivos de uno en uno.");

  const file = files[0];
  const name = safeFileName(file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = await checkFile(bytes, deps.heicSupported);
  if (!check.ok) return Response.json({ results: [{ name, ok: false, error: check.error }] }, { status: 422, headers: NO_STORE });

  const room = await deps.storage(supabase, userId, bytes.byteLength);
  if (!room.ok) return fail(413, room.message);

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const one = (r: UploadResult, status = 201) => Response.json({ results: [r] }, { status, headers: NO_STORE });
  // Duplicado exacto (mismo archivo): la tabla ya lo impide con unique (owner_id, sha256); se enlaza el existente.
  const { data: existing } = await supabase.from("documents").select("id").eq("owner_id", userId).eq("sha256", sha256).maybeSingle<{ id: string }>();
  if (existing) return one({ name, ok: true, id: existing.id, status: "duplicate" });
  // Tope diario de subidas (blando, ver handleDocumentUpload): solo frena documentos NUEVOS, no los duplicados.
  if (dayFull) return fail(429, dayFull, { "Retry-After": "3600" }, "rate_day");

  const path = userId + "/" + deps.newId() + "." + KIND_EXT[check.kind];
  const mime = KIND_MIME[check.kind];
  const bucket = service.storage.from("documents");
  const up = await bucket.upload(path, bytes, { contentType: mime, upsert: false });
  if (up.error) return one({ name, ok: false, error: "No se ha podido guardar el archivo. Inténtalo de nuevo." }, 422);
  const ins = await service
    .from("documents")
    .insert({ owner_id: userId, storage_path: path, original_name: name, mime_type: mime, size_bytes: bytes.byteLength, sha256, pages: check.pages, verified_at: new Date().toISOString() })
    .select("id")
    .single<{ id: string }>();
  if (ins.error || !ins.data) {
    await bucket.remove([path]).catch(() => null);
    if (ins.error?.code === "23505") {
      const { data: again } = await supabase.from("documents").select("id").eq("owner_id", userId).eq("sha256", sha256).maybeSingle<{ id: string }>();
      if (again) return one({ name, ok: true, id: again.id, status: "duplicate" });
    }
    return one({ name, ok: false, error: planLimitMessage(ins.error) ?? "No se ha podido registrar el documento. Inténtalo de nuevo." }, 422);
  }
  deps.schedule(userId, [ins.data.id]);
  return one({ name, ok: true, id: ins.data.id, status: "uploaded" });
}
