"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { ACCEPT, BULK_CONCURRENCY, BULK_MAX_FILES, precheckFile, quotaSplit, readBudget, runQueue, sendFile } from "@/lib/documents/upload-client";
import { AppIcon } from "./ui/icons";

type State = "waiting" | "uploading" | "done" | "duplicate" | "error" | "stopped" | "unknown";
interface Item {
  name: string;
  file: File | null;
  state: State;
  message?: string;
  id?: string;
  /** Subido pero sin lectura hoy: queda pendiente en la bandeja (por cupo agotado o por el tope diario). */
  unread?: "month" | "day";
}

const LABEL: Record<State, string> = { waiting: "En cola", uploading: "Subiendo…", done: "Subido", duplicate: "Repetido", error: "No subido", stopped: "Sin subir", unknown: "Sin confirmar" };
const FINISHED: State[] = ["done", "duplicate", "error", "stopped", "unknown"];

const UNREAD_MESSAGE = {
  month: "Subido, pero sin lectura: no te quedan lecturas. Quedará pendiente hasta que haya cupo.",
  day: "Subido. Hoy no se leerá (tope diario de lecturas con IA): se retomará solo al abrir la bandeja a partir de mañana.",
} as const;

/**
 * Importación documental masiva (plan Pro): elige o arrastra hasta 50 fotos o PDF y se suben como una cola, de dos en
 * dos, al MISMO endpoint de siempre (POST /api/documentos/subir), que vuelve a comprobarlo todo por archivo (sesión,
 * segundo factor, origen, consentimientos, tipo real, PDF, almacenamiento y límites). Antes de empezar se ve cuántas
 * lecturas con IA se pueden hacer HOY (el menor entre el cupo del plan y el tope diario de llamadas al modelo): los
 * archivos que lo superen se pueden subir igualmente, pero quedan pendientes (sin leer) hasta que haya cupo o llegue el
 * día siguiente; o se puede subir solo los que se leerán hoy. La lectura sigue en segundo plano.
 */
export function BulkDocumentUploader({ enabled, disabledReason, quotaLeft, dailyLeft = null, quotaKind }: { enabled: boolean; disabledReason?: string; quotaLeft: number | null; dailyLeft?: number | null; quotaKind?: "month" | "trial" | null }) {
  const router = useRouter();
  const id = useId();
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState("");
  const [announce, setAnnounce] = useState("");
  const stop = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const read = useRef(0);
  const stopButton = useRef<HTMLButtonElement | null>(null);
  const summary = useRef<HTMLDivElement | null>(null);
  const wasRunning = useRef(false);

  // Foco: al empezar, en «Parar»; al terminar o parar, en el resumen (el botón que lo tenía ya no existe).
  useEffect(() => {
    if (running) stopButton.current?.focus();
    // Solo si el foco se ha quedado huérfano (estaba en «Parar»): no se lo quitamos a quien ya está en otra parte.
    else if (wasRunning.current && (document.activeElement === document.body || document.activeElement === null)) summary.current?.focus();
    wasRunning.current = running;
  }, [running]);

  const budget = readBudget(quotaLeft, dailyLeft);
  const waiting = items.filter((i) => i.state === "waiting");
  const finished = items.filter((i) => FINISHED.includes(i.state)).length;
  const counts = {
    done: items.filter((i) => i.state === "done").length,
    unread: items.filter((i) => i.state === "done" && i.unread).length,
    duplicate: items.filter((i) => i.state === "duplicate").length,
    error: items.filter((i) => i.state === "error").length,
    stopped: items.filter((i) => i.state === "stopped").length,
    unknown: items.filter((i) => i.state === "unknown").length,
  };
  const split = quotaSplit(waiting.length, budget.left);
  const quotaWord = quotaKind === "trial" ? "documentos de la prueba" : "lecturas este mes";

  function addFiles(list: FileList | File[]) {
    if (!enabled || running) return;
    const chosen = Array.from(list);
    if (chosen.length === 0) return;
    // Una tanda terminada se sustituye; una sin empezar admite más archivos hasta el tope.
    const base = items.some((i) => i.state === "waiting") ? items : [];
    const room = Math.max(0, BULK_MAX_FILES - base.length);
    const taken = chosen.slice(0, room);
    const added: Item[] = taken.map((f) => {
      const problem = precheckFile(f);
      return problem ? { name: f.name || "foto", file: null, state: "error", message: problem } : { name: f.name || "foto", file: f, state: "waiting" };
    });
    setItems([...base, ...added]);
    const over = chosen.length - room;
    const overText = over > 0 ? "Caben " + BULK_MAX_FILES + " archivos por tanda: " + over + " se han quedado fuera. Súbelos en otra tanda." : "";
    setNotice(overText);
    setAnnounce(added.length + " archivos añadidos a la cola." + (overText ? " " + overText : ""));
  }

  const patch = (i: number, p: Partial<Item>) => setItems((prev) => prev.map((it, j) => (j === i ? { ...it, ...p } : it)));

  async function start(onlyReadable: boolean) {
    const queue = items.map((it, i) => ({ it, i })).filter((x) => x.it.state === "waiting");
    const todo = (onlyReadable ? queue.slice(0, split.readable) : queue).map((x) => x.i);
    const left = onlyReadable ? queue.slice(split.readable).map((x) => x.i) : [];
    if (todo.length === 0) return;
    stop.current = false;
    read.current = 0;
    abort.current = new AbortController();
    setRunning(true);
    setNotice("");
    for (const i of left) patch(i, { state: "stopped", message: "No se ha subido: hoy no se podrían leer. Vuelve a elegirlo cuando haya cupo." });
    let finishedCount = 0;
    const total = todo.length;
    setAnnounce("Empezamos a subir " + total + " archivos.");
    const unstarted = await runQueue(
      todo,
      async (i) => {
        const file = items[i].file;
        if (!file) return;
        patch(i, { state: "uploading", message: undefined });
        const out = await sendFile(file, { signal: abort.current?.signal });
        if (out.kind === "uploaded") {
          read.current += 1;
          // Más allá del cupo mensual no se leerá ni mañana: «month» manda sobre el tope diario.
          const unread = quotaLeft !== null && read.current > quotaLeft ? "month" : budget.left !== null && read.current > budget.left ? (budget.binding ?? "month") : undefined;
          patch(i, { state: "done", id: out.id, unread, message: unread ? UNREAD_MESSAGE[unread] : "Subido. Lo estamos leyendo." });
        } else if (out.kind === "duplicate") patch(i, { state: "duplicate", id: out.id, message: "Ya lo habías subido." });
        else if (out.kind === "stopped") patch(i, { state: "stopped", message: "Parado antes de subirlo." });
        else if (out.kind === "unknown") patch(i, { state: "unknown", message: out.message });
        else if (out.kind === "day_limit") {
          stop.current = true;
          patch(i, { state: "error", message: out.message });
        } else patch(i, { state: "error", message: out.message });
        finishedCount += 1;
        if (finishedCount % 5 === 0 && finishedCount < total) setAnnounce("Van " + finishedCount + " de " + total + ".");
      },
      BULK_CONCURRENCY,
      () => stop.current,
    );
    for (const i of unstarted) patch(i, { state: "stopped", message: "Parado antes de subirlo." });
    setRunning(false);
    abort.current = null;
    setAnnounce("Terminado: se han procesado " + (total - unstarted.length) + " de " + total + " archivos.");
    router.refresh();
  }

  function cancel() {
    stop.current = true;
    abort.current?.abort();
    setAnnounce("Subida parada.");
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  };

  const zoneClass = "mt-4 rounded-xl border-2 border-dashed p-4 transition-colors sm:p-6 " + (dragging ? "border-cuadra bg-cuadra-claro/60" : "border-linea");
  const total = items.length;
  const dayBinds = budget.binding === "day";

  return (
    <section aria-labelledby={id + "-h"} className="min-w-0 rounded-2xl border border-linea bg-blanco p-5 shadow-[0_1px_2px_rgba(20,35,31,0.05)] sm:p-6" data-testid="bulk-uploader">
      <h2 id={id + "-h"} className="text-lg font-[700]">Importación masiva de documentos</h2>
      <p className="mt-1 text-[0.95rem] text-tinta-2">Sube hasta {BULK_MAX_FILES} fotos o PDF de una vez. Se envían en cola, de {BULK_CONCURRENCY} en {BULK_CONCURRENCY}, y los leemos después uno a uno. Nada se registra sin tu confirmación.</p>
      {budget.left !== null && (
        <p className="mt-3 rounded-xl border border-linea bg-papel px-3 py-2 text-sm" data-testid="bulk-quota">
          {dayBinds ? (
            <>
              <strong>Hoy se pueden leer hasta {budget.left} documentos</strong> (tope diario de lecturas con IA){quotaLeft !== null ? "; te quedan " + quotaLeft + " " + quotaWord : ""}. Si alguna lectura necesita repetirse, pueden ser menos. Los archivos que superen ese número se subirán igualmente (si quieres) y se leerán a partir de mañana, al abrir la bandeja.
            </>
          ) : (
            <>
              <strong>Te quedan {budget.left} {quotaWord}.</strong> Los archivos que superen ese número se subirán igualmente (si quieres), pero se quedarán pendientes, sin leer, hasta que tengas cupo.
            </>
          )}
        </p>
      )}
      {!enabled ? (
        <p className="mt-4 rounded-xl border border-hacienda/40 bg-hacienda-claro p-4 text-[0.95rem]" role="status" data-testid="bulk-disabled">
          {disabledReason ?? "La lectura automática no está disponible ahora mismo."}
        </p>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={zoneClass}
          data-testid="bulk-dropzone"
        >
          <label htmlFor={id + "-files"} className={"btn btn-primario btn-lg w-full cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-cuadra" + (running ? " opacity-60" : "")}>
            <AppIcon name="upload" className="size-5" />
            Elegir fotos o PDF (hasta {BULK_MAX_FILES})
            <input
              id={id + "-files"}
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              data-testid="bulk-input"
              disabled={running}
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          <p className="mt-3 hidden text-center text-sm text-tinta-2 sm:block">o arrastra aquí las fotos o los PDF</p>
          <p className="mt-2 text-center text-xs text-tinta-2">JPEG, PNG, WebP, HEIC o PDF de hasta 10 páginas. Como mucho 15 MB por archivo.</p>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="bulk-live">{announce}</p>
      {notice && (
        <p className="mt-3 text-sm font-medium" data-testid="bulk-notice">
          {notice}
        </p>
      )}
      {total > 0 && (
        <div className="mt-4 space-y-3" data-testid="bulk-queue">
          <div ref={summary} tabIndex={-1} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded text-sm focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-cuadra" data-testid="bulk-summary">
            <progress className="h-2 w-full max-w-xs" max={total} value={finished} aria-label="Progreso de la subida" />
            <span>
              {finished} de {total} · {counts.done} subidos{counts.unread > 0 ? " (" + counts.unread + " sin lectura hoy)" : ""} · {counts.duplicate} repetidos · {counts.error} con error{counts.unknown > 0 ? " · " + counts.unknown + " sin confirmar" : ""}{counts.stopped > 0 ? " · " + counts.stopped + " sin subir" : ""}
            </span>
          </div>
          {waiting.length > 0 && !running && split.waiting > 0 && (
            <p className="rounded-xl border border-hacienda/40 bg-hacienda-claro p-3 text-sm" data-testid="bulk-overquota">
              {split.readable === 0
                ? "Hoy no se puede leer ninguno: los " + waiting.length + " archivos se subirían pero quedarían pendientes, sin leer" + (dayBinds ? " hasta mañana." : " hasta que tengas cupo.")
                : "Hoy se leerán " + split.readable + " de los " + waiting.length + " archivos. Los otros " + split.waiting + " se subirían pero quedarían pendientes, sin leer, " + (dayBinds ? "y se leerán a partir de mañana al abrir la bandeja." : "hasta que tengas cupo.")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {waiting.length > 0 && !running && (
              <>
                <button type="button" className="btn btn-primario" onClick={() => void start(false)} data-testid="bulk-start">
                  Subir {waiting.length} {waiting.length === 1 ? "archivo" : "archivos"}
                </button>
                {split.waiting > 0 && split.readable > 0 && (
                  <button type="button" className="btn btn-secundario" onClick={() => void start(true)} data-testid="bulk-start-readable">
                    Subir solo los {split.readable} que se leerán hoy
                  </button>
                )}
              </>
            )}
            {running && (
              <button ref={stopButton} type="button" className="btn btn-secundario" onClick={cancel} data-testid="bulk-stop">
                Parar la subida
              </button>
            )}
            {!running && (
              <button type="button" className="btn btn-secundario" onClick={() => setItems([])} data-testid="bulk-clear">
                Vaciar la lista
              </button>
            )}
          </div>
          <ul className="space-y-2" aria-label="Archivos de la tanda">
            {items.map((it, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-linea px-3 py-2 text-sm" data-state={it.state}>
                <span className="romper min-w-0 font-medium">{it.name}</span>
                <span className={"min-w-0 " + (it.state === "error" ? "font-medium text-tinta" : "text-tinta-2")}>
                  <strong>{it.state === "done" && it.unread === "month" ? "Subido, sin leer" : it.state === "done" && it.unread === "day" ? "Subido, se leerá mañana" : LABEL[it.state]}</strong>
                  {it.message ? ". " + it.message : null}
                  {it.id && (it.state === "done" || it.state === "duplicate") ? (
                    <a className="ml-2 font-semibold underline underline-offset-2" href={"/app/documentos/" + it.id + "/"}>
                      Ver
                    </a>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {!running && finished > 0 && waiting.length === 0 && (
            <p className="text-sm">
              <a href="/app/documentos/" className="font-semibold text-cuadra-oscuro underline underline-offset-2">
                Ir a la bandeja de documentos
              </a>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
