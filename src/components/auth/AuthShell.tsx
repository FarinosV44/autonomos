import type { ReactNode } from "react";
import { LogoMark } from "@/components/brand/Logo";
import { Icon } from "@/components/ui/Icon";

const POINTS = [
  "Calculadoras gratis, sin tarjeta y sin permanencia.",
  "Tus cifras con tus facturas reales, trimestre a trimestre.",
  "Documentos cifrados en almacenamiento privado. No entrenamos modelos con ellos.",
  "Nada se presenta en tu nombre sin tu autorización expresa.",
];

/** Marco de las pantallas de acceso: panel de confianza (solo escritorio) y tarjeta con el formulario. */
export function AuthShell({ title, lead, children, footer }: { title: string; lead?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_1.05fr] lg:items-stretch lg:gap-0 lg:py-16">
      <aside className="relative hidden overflow-hidden rounded-l-[1.5rem] bg-marino p-10 text-white lg:block" aria-label="Por qué crear una cuenta">
        <div aria-hidden className="pointer-events-none absolute -bottom-10 -right-16 opacity-[0.07]">
          <LogoMark size={300} />
        </div>
        <p className="kicker kicker-claro">Asesoría Fiscal Digital</p>
        <p className="mt-4 text-3xl font-[760] leading-tight">Tus impuestos, bajo control.</p>
        <ul className="mt-8 space-y-4">
          {POINTS.map((p) => (
            <li key={p} className="flex gap-3 text-white/85">
              <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-white/10 text-[#8fd0bd]">
                <Icon name="check" className="size-4" />
              </span>
              {p}
            </li>
          ))}
        </ul>
      </aside>
      <div className="formulario-tarjeta lg:rounded-l-none lg:rounded-r-[1.5rem]">
        <h1 className="text-3xl font-[760]">{title}</h1>
        {lead && <p className="mt-2 text-tinta-2">{lead}</p>}
        <div className="mt-7">{children}</div>
        {footer && <div className="mt-6 border-t border-linea-suave pt-5 text-sm text-tinta-2">{footer}</div>}
      </div>
    </div>
  );
}
