"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { parseSseBuffer, USER_MESSAGE_MAX_CHARS, type AssistantSource, type AssistantStatus } from "@/lib/assistant/shared";
import { acknowledgeAssistantNotice } from "@/app/app/asistente/actions";
import { RichText } from "./AssistantRichText";

export interface ChatMessage {
  id: number | string;
  role: "user" | "assistant";
  content: string;
  sources: AssistantSource[];
  status: AssistantStatus;
}

const ESCALATE = "Quiero hablar con un asesor sobre esta consulta.";

export function AssistantChat({
  available,
  noticeAccepted,
  conversationId,
  initialMessages,
}: {
  available: boolean;
  /** Reconocimiento del aviso guardado en servidor (perfil); el API lo vuelve a exigir en cada mensaje. */
  noticeAccepted: boolean;
  conversationId: string | null;
  initialMessages: ChatMessage[];
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [noticeRead, setNoticeRead] = useState<boolean>(noticeAccepted);
  const [saving, setSaving] = useState(false);
  const convRef = useRef<string | null>(conversationId);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages]);

  const acknowledge = async () => {
    setSaving(true);
    setError("");
    try {
      if (await acknowledgeAssistantNotice()) setNoticeRead(true);
      else setError("No se ha podido guardar tu conformidad. Recarga la página e inténtalo de nuevo.");
    } catch {
      setError("No se ha podido guardar tu conformidad. Recarga la página e inténtalo de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  const patchLast = (fn: (m: ChatMessage) => ChatMessage) => setMessages((list) => list.map((m, i) => (i === list.length - 1 && m.role === "assistant" ? fn(m) : m)));

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError("");
    setStatus("Pensando la respuesta…");
    const startedNew = convRef.current === null;
    setMessages((list) => [...list, { id: `u${Date.now()}`, role: "user", content: message, sources: [], status: "ok" }, { id: `a${Date.now()}`, role: "assistant", content: "", sources: [], status: "ok" }]);
    setDraft("");
    let finished = false;
    try {
      const res = await fetch("/api/asistente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(convRef.current ? { conversationId: convRef.current, message } : { message }),
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "No se ha podido enviar el mensaje.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseSseBuffer(buffer);
        buffer = parsed.rest;
        for (const ev of parsed.events) {
          if (ev.type === "meta") convRef.current = ev.conversationId;
          else if (ev.type === "text") patchLast((m) => ({ ...m, content: m.content + ev.delta }));
          else if (ev.type === "tool") setStatus(`${ev.label}…`);
          else if (ev.type === "discard") patchLast((m) => ({ ...m, content: "" }));
          else if (ev.type === "sources") patchLast((m) => ({ ...m, sources: ev.sources }));
          else if (ev.type === "done") {
            finished = true;
            patchLast((m) => ({ ...m, content: ev.text, status: ev.status }));
          } else if (ev.type === "error") throw new Error(ev.message);
        }
      }
      if (!finished) throw new Error("La respuesta se ha cortado. Inténtalo de nuevo.");
      setStatus("Respuesta lista.");
      if (startedNew && convRef.current) router.replace(`/app/asistente/?c=${convRef.current}`, { scroll: false });
    } catch (e) {
      setMessages((list) => (list[list.length - 1]?.role === "assistant" && !list[list.length - 1].content ? list.slice(0, -1) : list));
      setError(e instanceof Error ? e.message : "No se ha podido enviar el mensaje.");
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(draft);
    }
  };

  if (!available) {
    return (
      <div className="rounded-lg border border-linea bg-blanco p-5" data-testid="assistant-unavailable">
        <p className="font-semibold">El asistente no está disponible ahora mismo</p>
        <p className="mt-1 text-tinta-2">El resto de tu cuenta funciona con normalidad. Si tienes una duda, escríbenos y te contestará una persona.</p>
        <a href="/contacto/" className="btn btn-secundario mt-3">Ir a contacto</a>
      </div>
    );
  }

  return (
    <section aria-labelledby="chat-h" className="rounded-lg border border-linea bg-blanco">
      <h2 id="chat-h" className="sr-only">Conversación con el asistente</h2>
      {noticeRead === false && (
        <div className="m-4 rounded-lg border border-hacienda bg-hacienda-claro p-4 text-sm" role="note" aria-labelledby="aviso-h">
          <p id="aviso-h" className="font-semibold">Antes de empezar: cómo tratamos lo que escribes</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-tinta-2">
            <li>Tus mensajes y las cifras agregadas de tu cuenta que haga falta consultar se envían a Anthropic, el proveedor del modelo de IA, que actúa como encargado del tratamiento y no los usa para entrenar sus modelos.</li>
            <li>No enviamos tu nombre ni tu NIF, y ocultamos los DNI, NIE, IBAN, correos y teléfonos que escribas. Aun así, no pegues datos identificativos ni documentos.</li>
            <li>Las conversaciones se guardan en tu cuenta hasta que las borres. Puedes borrarlas cuando quieras desde la lista.</li>
            <li>Es información general y orientativa: para decisiones importantes, pide que lo revise un asesor.</li>
          </ul>
          <p className="mt-2 text-tinta-2">Más detalle en la <a className="text-cuadra underline" href="/legal/privacidad/">política de privacidad</a>.</p>
          <button type="button" onClick={() => void acknowledge()} disabled={saving} className="btn btn-primario mt-3">{saving ? "Guardando…" : "Entendido"}</button>
        </div>
      )}
      <div ref={logRef} role="log" aria-label="Mensajes" tabIndex={0} className="max-h-[60vh] min-h-48 overflow-y-auto p-4">
      <ul className="space-y-4">
        {messages.length === 0 && <li className="text-tinta-3">Por ejemplo: «¿Cuánto me sale el 303 si este trimestre he facturado 6.000 € más IVA y he tenido 1.200 € de gastos con IVA?»</li>}
        {messages.map((m) => (
          <li key={m.id} className={m.role === "user" ? "ml-auto max-w-[85%] rounded-lg bg-linea-suave p-3" : "max-w-[95%]"}>
            <p className="text-xs font-semibold uppercase tracking-wide text-tinta-3">{m.role === "user" ? "Tú" : "Asistente"}</p>
            <div className="mt-1 break-words">{m.role === "user" ? <p className="whitespace-pre-wrap">{m.content}</p> : m.content ? <RichText text={m.content} /> : <p className="text-tinta-3">…</p>}</div>
            {m.sources.length > 0 && (
              <div className="mt-2 text-sm">
                <p className="font-semibold">Fuentes</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {m.sources.map((s) => (
                    <li key={s.url}>
                      <a href={s.url} className="text-cuadra underline" {...(s.url.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer" })}>{s.title}</a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>
      </div>
      <p aria-live="polite" role="status" className="min-h-6 px-4 text-sm text-tinta-3">{status}</p>
      {error && <p role="alert" className="mx-4 rounded-md border border-red-300 bg-red-50 p-2 text-sm text-red-800">{error}</p>}
      <form onSubmit={onSubmit} className="border-t border-linea p-4">
        <label htmlFor="asistente-mensaje" className="font-medium">Tu pregunta</label>
        <textarea id="asistente-mensaje" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown} maxLength={USER_MESSAGE_MAX_CHARS} rows={3} disabled={busy || noticeRead !== true} aria-describedby="asistente-ayuda" className="campo mt-1 w-full" />
        <p id="asistente-ayuda" className="mt-1 text-xs text-tinta-3">Intro para enviar, Mayúsculas + Intro para una línea nueva. No escribas DNI, IBAN ni otros datos identificativos.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="submit" className="btn btn-primario" disabled={busy || noticeRead !== true || !draft.trim()}>{busy ? "Respondiendo…" : "Enviar"}</button>
          <button type="button" className="btn btn-secundario" disabled={busy || noticeRead !== true} onClick={() => void send(ESCALATE)}>Hablar con un asesor</button>
        </div>
      </form>
    </section>
  );
}
