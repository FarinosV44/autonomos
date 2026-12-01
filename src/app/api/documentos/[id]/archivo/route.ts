import { z } from "zod";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Original de un documento PROPIO para la vista previa. Se lee con el cliente de SESIÓN (RLS de la tabla y del bucket:
 * nadie descarga lo de otro). Las imágenes se sirven en línea; un PDF solo como descarga (nunca se muestra un PDF del
 * usuario dentro de nuestro dominio). Cabeceras: sin caché, sin «sniffing» y una CSP que no deja ejecutar nada.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const notFound = () => new Response("No encontrado", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  if (!z.uuid().safeParse(id).success) return notFound();
  const supabase = await createSessionClient();
  if (!supabase) return new Response("Inicia sesión", { status: 401 });
  const state = await sessionMfaState(supabase);
  if (!state || state.blocked) return new Response("Inicia sesión", { status: 401 });
  const { data: doc } = await supabase.from("documents").select("storage_path,mime_type").eq("id", id).eq("owner_id", state.user.id).maybeSingle<{ storage_path: string; mime_type: string }>();
  if (!doc) return notFound();
  const { data, error } = await supabase.storage.from("documents").download(doc.storage_path);
  if (error || !data) return notFound();
  const inline = IMAGE_TYPES.has(doc.mime_type);
  const type = inline || doc.mime_type === "application/pdf" ? doc.mime_type : "application/octet-stream";
  const ext = type === "application/pdf" ? "pdf" : type.split("/")[1] ?? "bin";
  return new Response(await data.arrayBuffer(), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": (inline ? "inline" : "attachment") + "; filename=\"documento." + ext + "\"",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
