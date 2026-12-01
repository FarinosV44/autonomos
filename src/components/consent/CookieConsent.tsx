"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { isAnalyticsExcludedPath } from "@/lib/security/csp";
import {
  ACCEPT_ALL,
  OPEN_SETTINGS_EVENT,
  REJECT_ALL,
  readConsent,
  writeConsent,
  type ConsentChoice,
  type StoredConsent,
} from "@/lib/consent/consent";
import { googleConsent } from "@/lib/consent/google";

/**
 * Aviso de cookies y gestor de consentimiento (ver src/lib/consent/google.ts para las reglas).
 *
 * - Se monta desde el layout raíz sin APIs dinámicas: la página sigue siendo estática. El HTML del servidor no
 *   lleva el aviso; aparece tras la hidratación (posición fija: no desplaza el contenido).
 * - Primera capa: texto corto y «Aceptar» / «Rechazar» con el mismo aspecto, más «Configurar».
 * - Segunda capa: diálogo modal nativo con las categorías (necesarias siempre activas; analítica y publicidad
 *   desactivadas por defecto). El enlace «Configurar cookies» del pie lo reabre.
 * - No se muestra (ni carga nada de Google) en las rutas de isAnalyticsExcludedPath: área privada y acceso.
 */
export function CookieConsent() {
  const pathname = usePathname();
  // Sin ruta conocida se falla cerrado: ni aviso ni Google.
  const excluded = pathname === null || isAnalyticsExcludedPath(pathname);
  const [stored, setStored] = useState<StoredConsent | null>(null);
  const [ready, setReady] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    if (excluded) return;
    const current = readConsent();
    googleConsent().apply(current);
    // La lectura de la cookie solo es posible en el navegador: se hace tras montar.
    setStored(current);
    setReady(true);
  }, [excluded]);

  useEffect(() => {
    if (excluded) return;
    const open = () => setPanelOpen(true);
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, [excluded]);

  const commit = useCallback((choice: ConsentChoice) => {
    const saved = writeConsent(choice);
    googleConsent().apply(saved);
    setStored(saved);
    setPanelOpen(false);
  }, []);

  if (excluded || !ready) return null;
  return (
    <>
      {stored === null && !panelOpen && <Banner onChoose={commit} onConfigure={() => setPanelOpen(true)} />}
      {panelOpen && <Panel initial={stored} onChoose={commit} onClose={() => setPanelOpen(false)} />}
    </>
  );
}

function Banner({ onChoose, onConfigure }: { onChoose: (c: ConsentChoice) => void; onConfigure: () => void }) {
  const titleId = useId();
  // No se roba el foco al cargar (interrumpiría a quien ya está escribiendo o navegando): el componente se monta
  // ANTES del contenido en el layout raíz, así que el aviso es lo primero que alcanza el Tabulador y lo primero
  // que lee un lector de pantalla, aunque visualmente esté abajo (posición fija). No bloquea nada.
  return (
    <section aria-labelledby={titleId} className="fixed inset-x-0 bottom-0 z-50 p-3 sm:p-4">
      <div className="mx-auto max-w-3xl rounded-xl border border-linea bg-blanco p-4 shadow-pop sm:p-5">
        <h2 id={titleId} className="text-base font-[750]">
          Cookies en asesoriafiscaldigital.es
        </h2>
        <p className="mt-1.5 text-sm text-tinta-2">
          Usamos cookies técnicas necesarias. Con tu permiso, también cookies de analítica de Google para mejorar el sitio. Puedes aceptarlas,
          rechazarlas o elegir cuáles.{" "}
          <a className="font-semibold text-cuadra underline underline-offset-4" href="/legal/cookies/">
            Política de cookies
          </a>
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-secundario min-w-32 flex-1 sm:flex-none" onClick={() => onChoose(ACCEPT_ALL)}>
            Aceptar
          </button>
          <button type="button" className="btn btn-secundario min-w-32 flex-1 sm:flex-none" onClick={() => onChoose(REJECT_ALL)}>
            Rechazar
          </button>
          <button
            type="button"
            className="inline-flex min-h-11 items-center px-2 font-semibold text-cuadra underline underline-offset-4"
            onClick={onConfigure}
          >
            Configurar
          </button>
        </div>
      </div>
    </section>
  );
}

function Panel({ initial, onChoose, onClose }: { initial: StoredConsent | null; onChoose: (c: ConsentChoice) => void; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [analytics, setAnalytics] = useState(initial?.analytics ?? false);
  const [marketing, setMarketing] = useState(initial?.marketing ?? false);
  const titleId = useId();
  const id = useId();

  // Diálogo modal nativo: atrapa el foco, se cierra con Escape y devuelve el foco al elemento que lo abrió.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[calc(100dvh-1.5rem)] w-[min(34rem,calc(100vw-1.5rem))] overflow-auto rounded-xl border border-linea bg-blanco p-0 text-tinta shadow-pop backdrop:bg-marino/60"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-xl font-[750]">
            Configurar cookies
          </h2>
          <button type="button" className="btn btn-secundario -mt-1 -mr-2 min-h-11 px-3" onClick={() => dialogRef.current?.close()}>
            Cerrar
          </button>
        </div>
        <p className="mt-2 text-sm text-tinta-2">
          Elige qué cookies permites. Puedes cambiarlo cuando quieras desde «Configurar cookies» en el pie de la página.{" "}
          <a className="font-semibold text-cuadra underline underline-offset-4" href="/legal/cookies/">
            Más información
          </a>
        </p>

        <ul className="mt-5 space-y-3">
          <Category
            id={`${id}-nec`}
            title="Necesarias"
            text="Mantienen la sesión y la seguridad y recuerdan esta elección. No se pueden desactivar."
            checked
            disabled
          />
          <Category
            id={`${id}-ana`}
            title="Analítica"
            text="Google Tag Manager y Google Analytics: cuentan visitas y páginas vistas para mejorar el sitio."
            checked={analytics}
            onChange={setAnalytics}
          />
          <Category
            id={`${id}-pub`}
            title="Publicidad"
            text="Medición de campañas y anuncios personalizados de Google. Desactivada por defecto."
            checked={marketing}
            onChange={setMarketing}
          />
        </ul>

        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className="btn btn-secundario min-w-32 flex-1" onClick={() => onChoose(ACCEPT_ALL)}>
            Aceptar todas
          </button>
          <button type="button" className="btn btn-secundario min-w-32 flex-1" onClick={() => onChoose(REJECT_ALL)}>
            Rechazar todas
          </button>
          <button type="button" className="btn btn-primario w-full" onClick={() => onChoose({ analytics, marketing })}>
            Guardar selección
          </button>
        </div>
      </div>
    </dialog>
  );
}

function Category({
  id,
  title,
  text,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  title: string;
  text: string;
  checked: boolean;
  disabled?: boolean;
  onChange?: (v: boolean) => void;
}) {
  return (
    <li className="rounded-lg border border-linea p-3.5">
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
        <input
          id={id}
          type="checkbox"
          className="mt-0.5 size-6 shrink-0 accent-cuadra"
          checked={checked}
          disabled={disabled}
          aria-describedby={`${id}-desc`}
          onChange={(e) => onChange?.(e.target.checked)}
        />
        <span className="font-semibold">
          {title}
          {disabled && <span className="ml-2 text-sm font-normal text-tinta-2">Siempre activas</span>}
        </span>
      </label>
      <p id={`${id}-desc`} className="mt-1 pl-9 text-sm text-tinta-2">
        {text}
      </p>
    </li>
  );
}
