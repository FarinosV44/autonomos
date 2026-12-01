import type { ReactNode } from "react";
import { AppLink } from "@/components/app/ui/AppLink";
import { AppIcon } from "./icons";

/** Cabecera de página: migas opcionales, título, descripción y acciones. Un solo h1 por pantalla. */
export function PageHeader({ title, description, eyebrow, actions, back }: { title: ReactNode; description?: ReactNode; eyebrow?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <p className="mb-2 text-sm">
            <AppLink href={back.href} className="inline-flex items-center gap-1 text-tinta-2 hover:text-tinta">
              <AppIcon name="arrowLeft" className="size-4" />
              {back.label}
            </AppLink>
          </p>
        )}
        {eyebrow && <p className="mb-1 text-sm font-semibold text-cuadra">{eyebrow}</p>}
        <h1 className="romper text-[1.75rem] font-[750] leading-tight sm:text-[2rem]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-tinta-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-3 sm:shrink-0">{actions}</div>}
    </header>
  );
}
