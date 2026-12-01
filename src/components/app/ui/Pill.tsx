import type { ReactNode } from "react";
import { AppIcon, type AppIconName } from "./icons";

export type PillTone = "ok" | "warn" | "stop" | "info" | "neutral";

const TONE: Record<PillTone, { cls: string; icon: AppIconName | null }> = {
  ok: { cls: "bg-cuadra-claro text-cuadra-oscuro border-cuadra/25", icon: "check" },
  warn: { cls: "bg-hacienda-claro text-hacienda-fuerte border-hacienda/35", icon: "clock" },
  stop: { cls: "bg-aviso-claro text-aviso border-aviso/30", icon: "alert" },
  info: { cls: "bg-ss-claro text-ss border-ss/25", icon: "info" },
  neutral: { cls: "bg-linea-suave text-tinta-2 border-linea", icon: null },
};

/** Estado como glifo más texto (nunca solo color). Se usa en tablas, tarjetas y fichas. */
export function Pill({ tone = "neutral", children, className = "" }: { tone?: PillTone; children: ReactNode; className?: string }) {
  const t = TONE[tone];
  return (
    <span className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${t.cls} ${className}`}>
      {t.icon && <AppIcon name={t.icon} className="size-3" strokeWidth={2.4} />}
      {children}
    </span>
  );
}
