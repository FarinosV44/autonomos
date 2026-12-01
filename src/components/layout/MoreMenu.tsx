"use client";

import { useEffect, useId, useRef, useState } from "react";
import { SiteLink } from "@/components/layout/SiteLink";
import { Icon } from "@/components/ui/Icon";

export interface MoreItem {
  href: string;
  label: string;
  hint: string;
}

/**
 * Desplegable compacto de escritorio (patrón de divulgación: botón + lista de enlaces).
 * Escape lo cierra y devuelve el foco al botón; también se cierra al salir con el foco o al pulsar fuera.
 */
export function MoreMenu({ label, items }: { label: string; items: MoreItem[] }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-md px-2 text-tinta-2 transition-colors hover:bg-cuadra-claro hover:text-cuadra-oscuro xl:px-3 aria-expanded:bg-cuadra-claro aria-expanded:text-cuadra-oscuro"
      >
        {label}
        <Icon name="chevronDown" className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={panel} hidden={!open} className="absolute right-0 top-full z-50 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] rounded-md border border-linea bg-blanco p-2 shadow-[0_8px_24px_-14px_rgba(12,28,61,0.3)]">
        <ul>
          {items.map((it) => (
            <li key={it.href}>
              <SiteLink href={it.href} onClick={() => setOpen(false)} className="group block rounded-md px-3 py-2.5 hover:bg-cuadra-claro">
                <span className="block font-semibold text-tinta">{it.label}</span>
                <span className="block text-sm text-tinta-2">{it.hint}</span>
              </SiteLink>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
