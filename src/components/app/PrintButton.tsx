"use client";

import { AppIcon } from "./ui/icons";

/** Abre el diálogo de impresión del navegador (también sirve para «Guardar como PDF»). */
export function PrintButton({ children = "Imprimir o guardar en PDF" }: { children?: React.ReactNode }) {
  return (
    <button type="button" className="btn btn-secundario no-print" onClick={() => window.print()}>
      <AppIcon name="print" className="size-4" />
      {children}
    </button>
  );
}
