"use client";

import { useEffect, useRef, useState } from "react";
import { AppIcon } from "./ui/icons";

/**
 * Copia un texto al portapapeles (cifra de una casilla). Sin scripts en línea: es un componente empaquetado.
 * El resultado se anuncia en una región `role="status"` y el botón conserva su nombre accesible con la casilla.
 * Si el navegador no deja usar el portapapeles (p. ej. contexto no seguro), se prueba un `textarea` temporal y, si
 * tampoco, se avisa de que hay que copiar a mano.
 */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "ok" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    setState(ok ? "ok" : "error");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2500);
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={copy}
        data-testid="copy-box"
        data-copy={text}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-linea bg-blanco px-3 text-sm font-semibold text-tinta hover:border-cuadra focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-cuadra"
      >
        <AppIcon name={state === "ok" ? "check" : "copy"} className="size-4" />
        {state === "ok" ? "Copiado" : "Copiar"}
        <span className="sr-only"> {label}: {text}</span>
      </button>
      <span role="status" className={state === "error" ? "text-sm text-aviso" : "sr-only"}>
        {state === "ok" ? `Copiado: ${text}` : state === "error" ? "No se ha podido copiar: selecciona la cifra y cópiala a mano." : ""}
      </span>
    </span>
  );
}
