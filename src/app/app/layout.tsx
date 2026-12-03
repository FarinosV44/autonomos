import type { Metadata } from "next";
import Link from "next/link";
import { AppNav, MobileMenu } from "@/components/app/AppNav";
import { AppIcon } from "@/components/app/ui/icons";
import { Logo } from "@/components/brand/Logo";
import { InstallApp } from "@/components/pwa/InstallApp";
import { PRICING_APPROVED } from "@/content/pricing";
import { loadEntitlements, loadPlans } from "@/server/billing/entitlements";
import { requirePrivacyAccepted, requireSessionUser } from "@/server/session";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "Tu cuenta", robots: { index: false, follow: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Sesión y segundo factor (aal2 si hay factor verificado) comprobados en el servidor.
  const { supabase, user } = await requireSessionUser("/app/");
  // Condiciones aceptadas (un alta con Google nace sin aceptación): si no constan, antes de nada a /aceptar-condiciones/.
  await requirePrivacyAccepted(supabase, user.id);

  // Píldora con el plan efectivo (suscripción o cortesía), el mismo cálculo que aplica los límites.
  const [ent, plans] = PRICING_APPROVED ? await Promise.all([loadEntitlements(supabase, user.id), loadPlans()]) : [null, null];
  const planName = ent ? (plans?.find((p) => p.id === ent.plan)?.name ?? ent.plan) : null;
  const planLabel = planName ? `${planName}${ent?.granted ? " · cortesía" : ""}` : null;

  const initial = (user.email ?? "?").trim().charAt(0).toUpperCase();
  const account = (
    <div className="space-y-3">
      <InstallApp className="w-full" />
      <form action={signOut} className="flex items-center gap-3 rounded-xl bg-papel p-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-marino text-sm font-bold text-white">
          {initial}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-tinta" title={user.email ?? undefined}>
            {user.email}
          </p>
          {planLabel && (
            <Link href="/app/plan/" data-testid="plan-pill" aria-label={`Tu plan: ${planLabel}. Ver plan y suscripción`} className={`mt-1 inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-xs font-semibold ${ent?.plan === "free" ? "bg-linea-suave text-tinta-2" : "bg-cuadra-claro text-cuadra-oscuro"}`}>
              {planLabel}
            </Link>
          )}
          <button className="mt-0.5 inline-flex items-center gap-1 rounded text-sm text-tinta-2 hover:text-tinta">
            <AppIcon name="logout" className="size-4" />
            Cerrar sesión
          </button>
        </div>
      </form>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-blanco focus:px-4 focus:py-2 focus:font-semibold focus:shadow-pop">
        Saltar al contenido
      </a>
      <header className="sticky top-0 z-40 flex h-16 items-center justify-between gap-3 border-b border-linea bg-blanco px-4 lg:hidden">
        <Link href="/" aria-label="Asesoría Fiscal Digital, ir a la página principal">
          <Logo />
        </Link>
        <MobileMenu>
          <AppNav />
          <div className="mt-6">{account}</div>
        </MobileMenu>
      </header>
      <aside className="hidden border-r border-linea bg-blanco lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto">
        <div className="flex h-20 shrink-0 items-center justify-center px-5">
          <Link href="/" aria-label="Asesoría Fiscal Digital, ir a la página principal">
            <Logo compact />
          </Link>
        </div>
        <div className="flex-1 px-3 pt-2">
          <AppNav />
        </div>
        <div className="p-3">{account}</div>
      </aside>
      <main id="contenido" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-10">
        {children}
      </main>
    </div>
  );
}
