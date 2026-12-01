import type { ReactNode } from "react";

const SURFACE = {
  default: "border-linea bg-blanco",
  tint: "border-cuadra/25 bg-cuadra-claro/60",
  amber: "border-hacienda/40 bg-hacienda-claro/70",
  muted: "border-linea bg-papel",
} as const;

/** Tarjeta: superficie con borde y sombra suave. Con `title` es una sección con su encabezado y acciones. */
export function Card({ title, description, actions, children, surface = "default", padded = true, className = "", id, testId, headingLevel = 2 }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; surface?: keyof typeof SURFACE; padded?: boolean; className?: string; id?: string; testId?: string; headingLevel?: 2 | 3 }) {
  const H = `h${headingLevel}` as "h2" | "h3";
  const hid = id ? `${id}-h` : undefined;
  return (
    <section id={id} aria-labelledby={title && hid ? hid : undefined} data-testid={testId} className={`min-w-0 rounded-2xl border shadow-[0_1px_2px_rgba(20,35,31,0.05)] ${SURFACE[surface]} ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-5 sm:px-6 sm:pt-6">
          <div className="min-w-0">
            {title && <H id={hid} className="text-lg font-[700] leading-snug sm:text-xl">{title}</H>}
            {description && <p className="mt-1 max-w-3xl text-tinta-2">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      <div className={padded ? `px-5 pb-5 sm:px-6 sm:pb-6 ${title || actions ? "pt-4" : "pt-5 sm:pt-6"}` : title || actions ? "pt-4" : ""}>{children}</div>
    </section>
  );
}
