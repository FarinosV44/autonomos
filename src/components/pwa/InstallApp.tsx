"use client";

import { useEffect, useId, useState } from "react";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Mode = "none" | "prompt" | "ios";

/**
 * «Instalar app». Android y escritorio (Chrome, Edge): usa el aviso nativo (beforeinstallprompt). iPhone y iPad no lo
 * tienen: se explica «Compartir → Añadir a pantalla de inicio». No aparece si la app ya está instalada.
 * Sin script en línea: componente empaquetado. No renderiza nada hasta saber qué ofrecer (sin saltos de hidratación).
 */
export function InstallApp({ tone = "light", className = "" }: { tone?: "light" | "dark"; className?: string }) {
  const [mode, setMode] = useState<Mode>("none");
  const [event, setEvent] = useState<InstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const helpId = useId();

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;
    const ua = navigator.userAgent;
    const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios) setMode("ios");
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallPromptEvent);
      setMode("prompt");
    };
    const onInstalled = () => {
      setMode("none");
      setEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (mode === "none") return null;
  const btn = tone === "dark" ? "btn btn-contorno-claro" : "btn btn-secundario";
  const text = tone === "dark" ? "text-white/80" : "text-tinta-2";

  if (mode === "prompt") {
    return (
      <button
        type="button"
        className={`${btn} ${className}`}
        data-testid="install-app"
        onClick={async () => {
          if (!event) return;
          await event.prompt();
          await event.userChoice.catch(() => undefined);
          // El aviso solo se puede usar una vez.
          setEvent(null);
          setMode("none");
        }}
      >
        Instalar app
      </button>
    );
  }
  return (
    <div className={className}>
      <button type="button" className={btn} data-testid="install-app" aria-expanded={open} aria-controls={helpId} onClick={() => setOpen((v) => !v)}>
        Instalar app
      </button>
      <p id={helpId} hidden={!open} className={`mt-2 max-w-xs text-sm ${text}`}>
        En iPhone o iPad: toca el botón Compartir de Safari y elige «Añadir a pantalla de inicio».
      </p>
    </div>
  );
}
