import type { Metadata } from "next";
import { obligationsForProfile, type Obligation } from "@cuadra/tax-engine";
import { Alert, AppIcon, Card, PageHeader, Pill } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { formatMoney } from "@/components/app/ui/money";
import { findEpigrafe } from "@/content/iae-epigrafes";
import { formatDate } from "@/lib/format";
import { createSessionClient } from "@/lib/supabase/server";
import { profileToObligations } from "@/lib/year-plan";
import { loadAccount, madridIso, resolveFiscalYear } from "@/server/account";

export const metadata: Metadata = { title: "Tu año fiscal", robots: { index: false, follow: false } };

const APPLIES = { yes: { tone: "ok", label: "Te toca" }, maybe: { tone: "warn", label: "Depende" }, no: { tone: "neutral", label: "No te toca" } } as const;

function Sources({ sources }: { sources: Obligation["sources"] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {sources.map((s) => (
        <li key={`${s.id}-${s.reference ?? ""}`}>
          <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-cuadra underline underline-offset-2 hover:text-cuadra-oscuro">
            {s.title.length > 70 ? `${s.title.slice(0, 67)}…` : s.title}
            {s.reference ? ` (${s.reference})` : ""}
          </a>
        </li>
      ))}
    </ul>
  );
}

function ObligationCard({ o, today }: { o: Obligation; today: string }) {
  const a = APPLIES[o.applies];
  return (
    <li className="rounded-2xl border border-linea bg-blanco p-5 shadow-[0_1px_2px_rgba(20,35,31,0.05)] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-lg font-[700]">{o.title}</h3>
        <Pill tone={a.tone}>{a.label}</Pill>
      </div>
      <p className="mt-2 text-tinta-2">{o.why}</p>
      <p className="mt-2 text-sm text-tinta-2">
        <strong className="text-tinta">Regla:</strong> {o.rule}
      </p>
      <Sources sources={o.sources} />
      {o.deadlines.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[22rem] text-left text-sm">
            <caption className="sr-only">Plazos de {o.title}</caption>
            <thead>
              <tr className="border-b border-linea text-tinta-2">
                <th scope="col" className="py-1.5 pr-4 font-semibold">Modelo</th>
                <th scope="col" className="py-1.5 pr-4 font-semibold">Periodo</th>
                <th scope="col" className="py-1.5 font-semibold">Último día</th>
              </tr>
            </thead>
            <tbody>
              {o.deadlines.map((d) => (
                <tr key={d.key} className="border-b border-linea-suave last:border-0">
                  <td className="py-1.5 pr-4 font-medium">{d.model}</td>
                  <td className="py-1.5 pr-4">{d.period}</td>
                  <td className="py-1.5 cifra-tab">
                    {formatDate(d.date)} {d.date < today && <span className="text-tinta-3">(pasado)</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { profile } = await loadAccount(supabase, data.user!.id);
  const fy = resolveFiscalYear();
  const today = madridIso();
  const plan = obligationsForProfile(profileToObligations(profile!, fy.year, today));
  const mine = plan.obligations.filter((o) => o.applies !== "no");
  const notMine = plan.obligations.filter((o) => o.applies === "no");
  const epigrafe = findEpigrafe(profile?.iae_code);
  const incomplete = profile?.onboarding_step !== "done";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Ejercicio ${plan.fiscalYear}`}
        title="Tu año fiscal"
        description="Qué modelos te tocan, por qué y cuándo. Se calcula con las reglas del motor fiscal a partir de tus datos."
        actions={
          <>
            <AppLink href="/app/trimestre/" className="btn btn-primario">
              Cerrar el trimestre
              <AppIcon name="arrowRight" className="size-4" />
            </AppLink>
            <AppLink href="/app/cierre-de-ano/" className="btn btn-secundario">Cierre de año</AppLink>
            <AppLink href="/app/ajustes/#situacion" className="btn btn-secundario">Editar mis datos</AppLink>
          </>
        }
      />
      {incomplete && (
        <Alert tone="warn" title="Todavía no has completado tus datos">
          Mientras no lo hagas usamos los valores más habituales (régimen general de IVA, directa simplificada). <AppLink href="/app/bienvenida/" className="font-semibold underline underline-offset-2">Completar ahora</AppLink>.
        </Alert>
      )}
      {fy.unsupported && <Alert tone="info">El motor aún no tiene parámetros de {fy.currentYear}: mostramos {plan.fiscalYear}.</Alert>}
      <Alert tone="info" title="Orientativo, y no presentamos por ti">
        Esto es una guía de tus obligaciones y plazos con las reglas de {plan.fiscalYear}. La presentación la haces tú (o tu gestor) en la sede electrónica de la Agencia Tributaria. {epigrafe ? `Tu epígrafe: ${epigrafe.code === "otra" ? epigrafe.label : `${epigrafe.code} · ${epigrafe.label}`} (lista orientativa).` : ""}
      </Alert>
      {plan.warnings.map((w) => (
        <Alert key={w} tone="warn">{w}</Alert>
      ))}

      <section aria-labelledby="mis-modelos" className="space-y-4">
        <h2 id="mis-modelos" className="text-xl font-[700]">Tus modelos</h2>
        <ul className="space-y-4">
          {mine.map((o) => (
            <ObligationCard key={o.key} o={o} today={today} />
          ))}
        </ul>
      </section>

      <Card title="Retención en tus facturas" description="Lo que tus clientes te retienen de IRPF.">
        <p className="flex flex-wrap items-center gap-2 text-tinta-2">
          <Pill tone={plan.withholding.applies ? "info" : "neutral"}>{plan.withholding.rate ? `${plan.withholding.rate} %` : "Sin retención"}</Pill>
          <span>{plan.withholding.why}</span>
        </p>
        <Sources sources={plan.withholding.sources} />
      </Card>

      {plan.reta && (
        <Card title="Base de cotización sugerida" description="Cuota de autónomos (RETA) por ingresos reales.">
          <p className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <span>
              <span className="block text-sm font-medium text-tinta-2">Base mensual</span>
              <span className="cifra text-2xl font-[750]">{formatMoney(plan.reta.contributionBase)}</span>
            </span>
            <span>
              <span className="block text-sm font-medium text-tinta-2">Cuota mensual</span>
              <span className="cifra text-2xl font-[750]">{formatMoney(plan.reta.monthlyFee)}</span>
              {plan.reta.flatRateApplied && <Pill tone="ok" className="ml-2">Tarifa plana</Pill>}
            </span>
          </p>
          <p className="mt-3 text-tinta-2">{plan.reta.why}</p>
          <p className="mt-2 text-sm text-tinta-2">Es una sugerencia con tus datos de hoy: Seguridad Social regulariza la cuota con tus rendimientos reales. Puedes cambiar de base hasta seis veces al año.</p>
          <Sources sources={plan.reta.sources} />
        </Card>
      )}

      {notMine.length > 0 && (
        <section aria-labelledby="no-modelos" className="space-y-4">
          <h2 id="no-modelos" className="text-xl font-[700]">Lo que no te toca (y por qué)</h2>
          <ul className="space-y-4">
            {notMine.map((o) => (
              <ObligationCard key={o.key} o={o} today={today} />
            ))}
          </ul>
        </section>
      )}

      <Card surface="muted">
        <p className="text-sm text-tinta-2">
          Motor fiscal {plan.engineVersion} · calendario {plan.calendarVersion} · parámetros {plan.rulesetVersion}. {plan.assumptions.join(" ")}
        </p>
      </Card>
    </div>
  );
}
