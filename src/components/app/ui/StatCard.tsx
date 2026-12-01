import type { ReactNode } from "react";

const TONE = { cuadra: "text-cuadra", hacienda: "text-hacienda-fuerte", ss: "text-ss", neutral: "text-tinta", aviso: "text-aviso" } as const;

/** Cifra clave con su etiqueta y una línea de contexto. Se usa dentro de una `<dl>` (StatGrid). */
export function StatCard({ label, value, hint, tone = "neutral", extra }: { label: string; value: ReactNode; hint?: ReactNode; tone?: keyof typeof TONE; extra?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl border border-linea bg-blanco p-4 shadow-[0_1px_2px_rgba(20,35,31,0.05)] sm:p-5">
      <dt className="text-sm font-medium text-tinta-2">{label}</dt>
      <dd className={`cifra romper mt-1 text-[1.65rem] font-[750] leading-tight ${TONE[tone]}`}>{value}</dd>
      {hint && <dd className="mt-1 text-sm text-tinta-3">{hint}</dd>}
      {extra && <dd className="mt-2">{extra}</dd>}
    </div>
  );
}

export function StatGrid({ children, columns = 4, label }: { children: ReactNode; columns?: 2 | 3 | 4; label?: string }) {
  const cols = columns === 2 ? "sm:grid-cols-2" : columns === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2 xl:grid-cols-4";
  return (
    <dl aria-label={label} className={`grid gap-3 ${cols}`}>
      {children}
    </dl>
  );
}
