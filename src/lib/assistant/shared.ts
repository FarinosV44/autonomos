/**
 * Piezas del asistente fiscal (F8) que comparten el servidor y el navegador: límites, eventos del flujo SSE y
 * saneado de fuentes. Sin dependencias de servidor (lo importa el componente cliente).
 */

/** Longitud máxima de un mensaje del usuario (también la aplica el formulario). */
export const USER_MESSAGE_MAX_CHARS = 4000;

/** Clave de localStorage con la que el navegador recuerda que ya se ha leído el aviso de privacidad. */
export const ASSISTANT_NOTICE_KEY = "afd-asistente-aviso-v1";

export interface AssistantSource {
  title: string;
  /** URL https absoluta (BOE, AEAT…) o ruta del propio sitio que empieza por «/». */
  url: string;
}

export type AssistantStatus = "ok" | "refusal" | "truncated" | "error";

/** Eventos que el servidor envía al navegador (text/event-stream, un JSON por evento). */
export type AssistantStreamEvent =
  | { type: "meta"; conversationId: string; remaining: number | null }
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; label: string }
  | { type: "discard" }
  | { type: "sources"; sources: AssistantSource[] }
  | { type: "done"; status: AssistantStatus; text: string; messageId?: number }
  | { type: "error"; message: string };

/** Solo https absolutas o rutas internas («/x/», nunca «//host»): nada de javascript:, data: ni http:. */
export function safeSourceUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 500) return null;
  if (raw.startsWith("/")) return raw.startsWith("//") || raw.includes("\\") ? null : raw;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Fuentes válidas, sin repetir URL, con título acotado (como mucho `max`). */
export function sanitizeSources(raw: unknown, max = 8): AssistantSource[] {
  if (!Array.isArray(raw)) return [];
  const out: AssistantSource[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { title, url } = item as { title?: unknown; url?: unknown };
    const safe = safeSourceUrl(url);
    if (!safe || seen.has(safe) || typeof title !== "string" || !title.trim()) continue;
    seen.add(safe);
    out.push({ title: title.trim().slice(0, 200), url: safe });
    if (out.length >= max) break;
  }
  return out;
}

/** Trocea un búfer SSE: devuelve los eventos completos y lo que queda pendiente. */
export function parseSseBuffer(buffer: string): { events: AssistantStreamEvent[]; rest: string } {
  const events: AssistantStreamEvent[] = [];
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  for (const part of parts) {
    const data = part
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (!data) continue;
    try {
      const ev = JSON.parse(data) as AssistantStreamEvent;
      if (ev && typeof ev === "object" && typeof ev.type === "string") events.push(ev);
    } catch {
      // Un evento corrupto se ignora; el siguiente «done» o «error» cierra el turno.
    }
  }
  return { events, rest };
}

/** Codifica un evento como bloque SSE. */
export function sseEncode(ev: AssistantStreamEvent): string {
  return `data: ${JSON.stringify(ev)}\n\n`;
}
