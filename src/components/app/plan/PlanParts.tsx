import { AppLink } from "@/components/app/ui/AppLink";
import type { UsageMeter } from "@/server/billing/subscription";

/**
 * Piezas de «Plan y suscripción» (/app/plan/), a la manera de DECA: medidores de uso, franja del plan gratuito y bloque
 * del próximo cobro. Solo servidor, sin JavaScript de cliente.
 */
export function UsageMeters({ meters, enforced }: { meters: UsageMeter[]; enforced: boolean }) {
  if (meters.length === 0) return <p className="text-tinta-2">Todavía no hay uso que mostrar.</p>;
  return (
    <ul className="space-y-4" data-testid="usage-meters">
      {meters.map((m) => {
        const pct = m.limit === null || m.limit === 0 ? 0 : Math.min(100, Math.round((m.used / m.limit) * 100));
        const state = m.limit !== null && m.used >= m.limit ? "full" : pct >= 80 ? "near" : "ok";
        const bar = state === "full" ? "bg-aviso" : state === "near" ? "bg-hacienda" : "bg-cuadra";
        return (
          <li key={m.id} data-meter={m.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-medium" id={`meter-${m.id}`}>{m.label}</p>
              <p className="cifra text-sm text-tinta-2">
                {m.detail}
                {state === "full" && enforced ? " · límite alcanzado" : ""}
              </p>
            </div>
            {m.limit !== null && (
              <div role="progressbar" aria-labelledby={`meter-${m.id}`} aria-valuemin={0} aria-valuemax={m.limit} aria-valuenow={Math.min(m.used, m.limit)} aria-valuetext={m.detail} className="mt-1.5 h-2 overflow-hidden rounded-full bg-linea-suave">
                <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Franja discreta del plan gratuito: una sola línea y un enlace a los planes (nunca bloquea nada por sí misma). */
export function FreePlanStrip({ opsUsed, opsLimit }: { opsUsed: number | null; opsLimit: number | null }) {
  const exhausted = opsLimit !== null && opsUsed !== null && opsUsed >= opsLimit;
  return (
    <div data-testid="free-plan-strip" className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border px-4 py-3 ${exhausted ? "border-cuadra bg-cuadra-claro" : "border-linea bg-blanco"}`}>
      <p className="min-w-0">
        <strong>Plan Gratis</strong>
        {opsLimit !== null && opsUsed !== null && (
          <span className="text-tinta-2">
            {" "}
            · {Math.min(opsUsed, opsLimit)} de {opsLimit} operaciones manuales este mes
          </span>
        )}
        {exhausted && <span className="block font-medium">Has usado las operaciones manuales de este mes en el plan gratuito.</span>}
      </p>
      <AppLink href="#planes" className={exhausted ? "btn btn-primario" : "min-h-11 font-semibold text-cuadra underline underline-offset-4"}>
        {exhausted ? "Elegir plan" : "Ver planes"}
      </AppLink>
    </div>
  );
}
