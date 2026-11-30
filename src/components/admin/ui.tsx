import type { ReactNode } from "react";
import { SiteLink } from "@/components/layout/SiteLink";

/**
 * Piezas de presentación del backoffice (densidad de información, tablas reales, estados vacíos útiles).
 * Con los tokens de la marca (papel, línea, tinta, cuadra, hacienda, aviso). Sin JavaScript de cliente.
 */
export function PageHeader({ title, lead, action }: { title: string; lead?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b-2 border-tinta pb-4">
      <div>
        <p aria-hidden="true" className="mb-1.5 flex items-center gap-2 text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-tinta-3">
          <span className="h-[3px] w-6 bg-cuadra" />
          Backoffice
        </p>
        <h1 className="text-2xl font-[750]">{title}</h1>
        {lead && <p className="mt-1 max-w-2xl text-sm text-tinta-2">{lead}</p>}
      </div>
      {action}
    </div>
  );
}

export function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  const id = `s-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="text-base font-bold">
        {title}
      </h2>
      {hint && <p className="mt-0.5 text-sm text-tinta-2">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function KpiGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{children}</div>;
}

export function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-lg border border-linea bg-blanco p-4 shadow-card">
      <div className="text-xs font-medium text-tinta-2">{label}</div>
      <div className="cifra mt-1 text-2xl font-[750] tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-tinta-3">{sub}</div>}
    </div>
  );
}

const TONE = {
  ok: "bg-cuadra-claro text-cuadra-oscuro border-cuadra/30",
  warn: "bg-hacienda-claro text-hacienda-fuerte border-hacienda/40",
  fail: "bg-aviso-claro text-aviso border-aviso/30",
  info: "bg-ss-claro text-ss border-ss/30",
  muted: "bg-linea-suave text-tinta-2 border-linea",
} as const;
export type Tone = keyof typeof TONE;

export function Badge({ tone = "muted", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold ${TONE[tone]}`}>{children}</span>;
}

/** Aviso destacado (p. ej. «el cobro está desactivado»). */
export function Notice({ tone = "info", title, children }: { tone?: "info" | "warn" | "fail"; title: string; children?: ReactNode }) {
  const style = { info: "border-ss/30 bg-ss-claro", warn: "border-hacienda/40 bg-hacienda-claro", fail: "border-aviso/30 bg-aviso-claro" }[tone];
  return (
    <div role="note" className={`rounded-lg border p-4 text-sm ${style}`}>
      <p className="font-semibold text-tinta">{title}</p>
      {children && <div className="mt-1 text-tinta-2">{children}</div>}
    </div>
  );
}

/** Región desplazable y enfocable: en pantallas estrechas la tabla ancha se recorre con teclado y dedo. */
export function DataTable({ caption, head, children, minWidth = "40rem" }: { caption: string; head: { label: string; align?: "right" }[]; children: ReactNode; minWidth?: string }) {
  return (
    <div role="region" aria-label={`${caption}, desplazable`} tabIndex={0} className="overflow-x-auto rounded-lg border border-linea bg-blanco">
      <table className="w-full text-left text-sm" style={{ minWidth }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b-2 border-tinta bg-papel text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-tinta-2">
            {head.map((h) => (
              <th key={h.label} scope="col" className={`px-3 py-2.5 ${h.align === "right" ? "text-right" : ""}`}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <tr className="border-b border-linea-suave last:border-0 hover:bg-papel/60">{children}</tr>;
}

export function Cell({ children, mono, right, nowrap }: { children: ReactNode; mono?: boolean; right?: boolean; nowrap?: boolean }) {
  return <td className={`px-3 py-2.5 align-top ${mono ? "font-mono text-xs" : ""} ${right ? "cifra text-right tabular-nums" : ""} ${nowrap ? "whitespace-nowrap" : ""}`}>{children}</td>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-linea bg-blanco p-8 text-center text-sm text-tinta-2">{children}</div>;
}

export function DefinitionList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
      {items.map((it) => (
        <div key={it.label} className="flex flex-col border-b border-linea-suave py-2">
          <dt className="text-xs text-tinta-3">{it.label}</dt>
          <dd className="mt-0.5 break-words text-sm">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <SiteLink href={href} className="text-sm text-tinta-2 underline-offset-4 hover:underline">
      ← {children}
    </SiteLink>
  );
}

/** Paginación por clave: solo hacia delante (sin OFFSET), con vuelta a la primera página. */
export function Pager({ shown, firstHref, nextHref, isFirst }: { shown: number; firstHref: string; nextHref: string | null; isFirst: boolean }) {
  return (
    <nav aria-label="Paginación" className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-tinta-2" aria-live="polite">
        {shown} {shown === 1 ? "fila" : "filas"} en esta página
      </p>
      <div className="flex gap-2">
        {!isFirst && (
          <SiteLink href={firstHref} className="btn btn-secundario min-h-10 px-3 py-1.5 text-sm no-underline">
            Primera página
          </SiteLink>
        )}
        {nextHref && (
          <SiteLink href={nextHref} rel="next" className="btn btn-secundario min-h-10 px-3 py-1.5 text-sm no-underline">
            Siguiente →
          </SiteLink>
        )}
      </div>
    </nav>
  );
}

export function FilterField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-40 flex-1 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-tinta-2">
        {label}
      </label>
      {children}
    </div>
  );
}

export const inputClass = "campo min-h-10 py-1.5 text-sm";
