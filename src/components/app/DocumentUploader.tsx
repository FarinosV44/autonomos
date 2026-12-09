"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type DragEvent } from "react";
import { ACCEPT, ACCEPT_EXT, MAX_BYTES, STANDARD_MAX_FILES } from "@/lib/documents/upload-client";
import { AppIcon } from "./ui/icons";


type ItemState = { name: string; state: "waiting" | "uploading" | "done" | "duplicate" | "error"; message?: string; id?: string };
type UploadJson = { results?: Array<{ ok: boolean; id?: string; status?: string; error?: string }>; error?: string };

const STATE_LABEL: Record<ItemState["state"], string> = { waiting: "En cola", uploading: "Subiendo…", done: "Subido", duplicate: "Repetido", error: "No subido" };

/**
 * Captura de tickets y facturas: cámara del móvil (input con capture="environment"), galería o archivos (varios a la
 * vez) y, en escritorio, arrastrar y soltar. Sube los archivos de uno en uno a /api/documentos/subir (el servidor lo
 * comprueba todo de nuevo) y la lectura sigue en segundo plano: se puede salir y volver.
 */
export function DocumentUploader({ enabled, disabledReason, preview = false, compact = false }: { enabled: boolean; disabledReason?: string; preview?: boolean; compact?: boolean }) {
  const router = useRouter();
  const id = useId();
  const [items, setItems] = useState<ItemState[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState(0);

  async function upload(list: FileList | File[]) {
    const all = Array.from(list);
    const files = all.slice(0, STANDARD_MAX_FILES);
    if (files.length === 0 || !enabled) return;
    setOver(all.length - files.length);
    const start = items.length;
    setItems((prev) => [...prev, ...files.map((f) => ({ name: f.name || "foto", state: "waiting" as const }))]);
    setBusy(true);
    const update = (i: number, patch: Partial<ItemState>) => setItems((prev) => prev.map((it, j) => (j === start + i ? { ...it, ...patch } : it)));
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.size > MAX_BYTES) {
        update(i, { state: "error", message: "Pesa más de 15 MB." });
        continue;
      }
      if (f.type && !f.type.startsWith("image/") && f.type !== "application/pdf" && !ACCEPT_EXT.test(f.name)) {
        update(i, { state: "error", message: "Formato no admitido: foto o PDF." });
        continue;
      }
      if (preview) {
        update(i, { state: "done", message: "Vista previa: no se sube nada." });
        continue;
      }
      update(i, { state: "uploading" });
      try {
        const body = new FormData();
        body.append("files", f, f.name || "foto.jpg");
        const res = await fetch("/api/documentos/subir", { method: "POST", body, credentials: "same-origin" });
        const json = (await res.json().catch(() => null)) as UploadJson | null;
        const r = json?.results?.[0];
        if (r?.ok && r.status === "duplicate") update(i, { state: "duplicate", id: r.id, message: "Ya lo habías subido." });
        else if (r?.ok) update(i, { state: "done", id: r.id, message: "Subido. Lo estamos leyendo." });
        else update(i, { state: "error", message: r?.error ?? json?.error ?? "No se ha podido subir." });
      } catch {
        update(i, { state: "error", message: "Sin conexión: vuelve a intentarlo." });
      }
    }
    setBusy(false);
    if (!preview) router.refresh();
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) void upload(e.dataTransfer.files);
  };

  const sectionClass = "rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)] " + (compact ? "p-4" : "p-5 sm:p-6");
  const zoneClass = "mt-4 rounded-xl border-2 border-dashed p-4 transition-colors sm:p-6 " + (dragging ? "border-cuadra bg-cuadra-claro/60" : "border-linea");
  const btnFocus = " cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-cuadra";

  return (
    <section aria-labelledby={id + "-h"} className={sectionClass} data-testid="document-uploader">
      <h2 id={id + "-h"} className="text-lg font-[700]">Escanear factura o ticket</h2>
      <p className="mt-1 text-[0.95rem] text-tinta-2">Haz una foto o sube el PDF. Leemos los datos y te los dejamos preparados para que los revises: nada se registra sin tu confirmación.</p>
      {!enabled ? (
        <p className="mt-4 rounded-xl border border-hacienda/40 bg-hacienda-claro p-4 text-[0.95rem]" role="status" data-testid="uploader-disabled">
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
          data-testid="dropzone"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label htmlFor={id + "-camera"} className={"btn btn-primario btn-lg w-full" + btnFocus}>
              <AppIcon name="camera" className="size-5" />
              Hacer una foto
            </label>
            <input
              id={id + "-camera"}
              type="file"
              accept={ACCEPT}
              capture="environment"
              className="sr-only"
              data-testid="camera-input"
              disabled={busy}
              onChange={(e) => {
                if (e.target.files) void upload(e.target.files);
                e.target.value = "";
              }}
            />
            <label htmlFor={id + "-files"} className={"btn btn-secundario btn-lg w-full" + btnFocus}>
              <AppIcon name="upload" className="size-5" />
              Elegir fotos o PDF
            </label>
            <input
              id={id + "-files"}
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              data-testid="files-input"
              disabled={busy}
              onChange={(e) => {
                if (e.target.files) void upload(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          <p className="mt-3 hidden text-center text-sm text-tinta-2 sm:block">o arrastra aquí las fotos o los PDF</p>
          <p className="mt-2 text-center text-xs text-tinta-2">JPEG, PNG, WebP, HEIC o PDF de hasta 10 páginas. Como mucho 15 MB por archivo y {STANDARD_MAX_FILES} archivos de cada vez.</p>
        </div>
      )}
      <ul className="mt-4 space-y-2 empty:hidden" aria-live="polite" aria-label="Archivos subidos">
        {items.map((it, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-linea px-3 py-2 text-sm">
            <span className="romper min-w-0 font-medium">{it.name}</span>
            <span className={it.state === "error" ? "font-medium text-tinta" : "text-tinta-2"}>
              <strong>{STATE_LABEL[it.state]}</strong>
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
      {over > 0 ? (
        <p className="mt-3 text-sm font-medium" data-testid="uploader-over">
          Se suben {STANDARD_MAX_FILES} archivos de cada vez: {over} se han quedado fuera. Vuelve a elegirlos cuando termine.
        </p>
      ) : null}
      {items.length > 0 && !busy && !preview ? (
        <p className="mt-3 text-sm">
          <a href="/app/documentos/" className="font-semibold text-cuadra-oscuro underline underline-offset-2">
            Ir a la bandeja de documentos
          </a>
        </p>
      ) : null}
    </section>
  );
}
