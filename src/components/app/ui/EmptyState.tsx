import type { ReactNode } from "react";
import { AppIcon, type AppIconName } from "./icons";

/** Pantalla vacía estándar: icono, título claro, una frase de qué aparecerá aquí y una acción opcional. */
export function EmptyState({ icon = "inbox", title, children, action, className = "" }: { icon?: AppIconName; title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col items-center gap-1 px-5 py-10 text-center ${className}`}>
      <span aria-hidden className="mb-3 grid size-12 place-items-center rounded-full bg-cuadra-claro text-cuadra">
        <AppIcon name={icon} className="size-6" />
      </span>
      <h3 className="text-lg font-[700]">{title}</h3>
      {children && <p className="max-w-[46ch] text-tinta-2">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}
