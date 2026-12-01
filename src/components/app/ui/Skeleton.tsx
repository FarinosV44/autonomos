import type { ReactNode } from "react";

/** Marcador de carga: opacidad pulsante (se desactiva con «reducir movimiento»). Oculto a lectores de pantalla. */
export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`block animate-[app-pulse_1.6s_ease-in-out_infinite] rounded-md bg-linea-suave motion-reduce:animate-none ${className}`} />;
}

export function SkeletonCard({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <div aria-hidden className={`rounded-2xl border border-linea bg-blanco p-5 ${className}`}>
      {children}
    </div>
  );
}
