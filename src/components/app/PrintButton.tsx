"use client";

/** Abre el diálogo de impresión del navegador (también sirve para «Guardar como PDF»). */
export function PrintButton({ children = "Imprimir o guardar en PDF" }: { children?: React.ReactNode }) {
  return (
    <button type="button" className="btn btn-secundario no-print" onClick={() => window.print()}>
      {children}
    </button>
  );
}
