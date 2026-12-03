import Link from "next/link";
import { AppIcon } from "@/components/app/ui/icons";

/**
 * Bloque de cuenta del menú de la app: correo con el plan debajo (alineados al mismo borde) y «Cerrar sesión» como botón
 * propio a lo ancho, para que un plan con nombre largo («Profesional · cortesía») no se amontone con él.
 */
export function AccountCard({ email, planLabel, free, signOutAction }: { email: string; planLabel: string | null; free: boolean; signOutAction: () => Promise<void> }) {
  const initial = (email || "?").trim().charAt(0).toUpperCase();
  return (
    <div data-testid="account-card" className="rounded-xl bg-papel p-3">
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-marino text-sm font-bold text-white">
          {initial}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium leading-5 text-tinta" title={email}>
            {email}
          </p>
          {planLabel && (
            <Link
              href="/app/plan/"
              data-testid="plan-pill"
              aria-label={`Tu plan: ${planLabel}. Ver plan y suscripción`}
              title={planLabel}
              className={`mt-1 inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-xs font-semibold leading-4 ${free ? "bg-linea-suave text-tinta-2" : "bg-cuadra-claro text-cuadra-oscuro"}`}
            >
              <span className="truncate">{planLabel}</span>
            </Link>
          )}
        </div>
      </div>
      {/* Acción discreta (texto, sin borde ni fondo) para no confundirse con el botón «Instalar app» de encima. */}
      <form action={signOutAction} className="mt-3 border-t border-linea pt-2">
        <button className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-sm text-tinta-2 transition-colors hover:bg-linea-suave hover:text-tinta">
          <AppIcon name="logout" className="size-4" />
          Cerrar sesión
        </button>
      </form>
    </div>
  );
}
