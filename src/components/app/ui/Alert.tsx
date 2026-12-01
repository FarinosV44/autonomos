import type { ReactNode } from "react";
import { AppIcon, type AppIconName } from "./icons";

export type AlertTone = "info" | "warn" | "error" | "success";

const TONE: Record<AlertTone, { box: string; icon: AppIconName; role: "status" | "alert" }> = {
  info: { box: "border-ss/25 bg-ss-claro/70 text-tinta", icon: "info", role: "status" },
  warn: { box: "border-hacienda/40 bg-hacienda-claro text-tinta", icon: "alert", role: "status" },
  error: { box: "border-aviso/35 bg-aviso-claro text-tinta", icon: "alert", role: "alert" },
  success: { box: "border-cuadra/30 bg-cuadra-claro text-tinta", icon: "check", role: "status" },
};
const ICON_TONE: Record<AlertTone, string> = { info: "text-ss", warn: "text-hacienda-fuerte", error: "text-aviso", success: "text-cuadra" };

/** Aviso en una caja con icono: información, atención, error o confirmación. */
export function Alert({ tone = "info", title, children, className = "", live = true, testId }: { tone?: AlertTone; title?: string; children?: ReactNode; className?: string; live?: boolean; testId?: string }) {
  const t = TONE[tone];
  return (
    <div role={live ? t.role : undefined} data-testid={testId} className={`flex gap-3 rounded-xl border p-4 ${t.box} ${className}`}>
      <AppIcon name={t.icon} className={`mt-0.5 size-5 ${ICON_TONE[tone]}`} />
      <div className="min-w-0 romper">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={`${title ? "mt-0.5" : ""} text-[0.95rem] text-tinta-2`}>{children}</div>}
      </div>
    </div>
  );
}
