import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { SheetTable } from "@/components/app/SheetTable";
import { Alert, AppIcon, Card, PageHeader, Pill, formatMoney } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { YearNotice } from "@/components/app/YearNotice";
import { formatDate } from "@/lib/format";
import { isSheetModel, MODEL_TITLE } from "@/lib/presentation-sheet";
import { SUPPORTED_YEARS } from "@cuadra/tax-engine";
import { AnnualNotApplicable, AnnualSheetView, AnnualYearNav, type AnnualFilingInfo } from "@/components/app/AnnualSheetView";
import { ANNUAL_TITLE, annualYears, defaultAnnualYear, isAnnualModel, parseAnnualYear, type AnnualModel } from "@/lib/annual-sheet";
import { madridIso } from "@/lib/madrid-date";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { createSessionClient } from "@/lib/supabase/server";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
import { loadAccount, resolveFiscalYear, resolveViewPeriod, summarize } from "@/server/account";
import { annualStatus, buildAnnualSheet } from "@/server/annual";
import { buildSheet } from "@/server/presentation";
import { isSupportedYear, loadAnnualFilings } from "@/server/trimestre";

export const metadata: Metadata = { title: "Hoja de presentación", robots: { index: false, follow: false } };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type SP = Record<string, string | string[] | undefined>;

/** Hoja de un modelo anual (390, 347, 190 o 180): el ejercicio sale de `?ejercicio=` (validado) o es el que toca cerrar. */
async function AnnualPage({ modelo, sp }: { modelo: AnnualModel; sp: SP }) {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const access = await featureAccess(supabase, data.user!.id, "preparacion");
  if (!access.allowed) {
    return (
      <div className="space-y-6">
        <PageHeader back={{ href: "/app/impuestos/", label: "Volver a impuestos" }} title={`Hoja de presentación · Modelo ${modelo}`} />
        <div className="max-w-2xl">
          <UpgradeNotice name={FEATURE_NAME.preparacion} plan={access.requiredPlan} />
        </div>
      </div>
    );
  }
  const today = madridIso();
  const fy = resolveFiscalYear();
  const offered = annualYears(fy.currentYear, SUPPORTED_YEARS);
  const year = parseAnnualYear(first(sp.ejercicio), offered) ?? defaultAnnualYear(today, offered);
  if (!isSupportedYear(year)) redirect("/app/impuestos/");
  const { profile, invoices, warnings: loadWarnings, assets } = await loadAccount(supabase, data.user!.id);
  const s = summarize(profile!, invoices, year, undefined, assets);
  const actx = { profile: profile!, invoices, year, today, summary: s };
  const sheet = buildAnnualSheet(modelo, actx);
  const status = annualStatus(modelo, actx, sheet);
  const filings = await loadAnnualFilings(supabase, data.user!.id, year);
  const f = filings.find((x) => x.model === modelo && (x.status === "filed" || x.status === "receipt_received"));
  const filing: AnnualFilingInfo = { applies: status.applies, filed: f ? { filedAt: f.filed_at, receipt: f.receipt_csv } : null };
  const view = { year, currentYear: fy.currentYear, unsupported: false, provisional: sheet.provisionalYear };

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/impuestos/", label: "Volver a impuestos" }}
        eyebrow={`Ejercicio ${year}`}
        title={`Hoja de presentación · Modelo ${modelo}`}
        description={`${ANNUAL_TITLE[modelo]}: ${modelo === "390" ? "cada casilla con la cifra que sale de tus cuatro 303" : "cada fila con sus cifras, el botón de copiar y las facturas de las que salen"}.`}
      />

      <Alert tone="info" title="No presentamos por ti: copia estas cifras en la Sede" testId="aviso-no-presentamos">
        Esta hoja te ahorra el cálculo, pero la presentación la haces tú en la Sede electrónica de la Agencia Tributaria. Son cifras estimadas con las facturas que has confirmado: revísalas antes de presentar.{" "}
        <AppLink href="/precios/" className="font-medium underline underline-offset-2">¿Prefieres que lo presente un asesor? Mira el plan con asesor</AppLink>.
      </Alert>

      <AnnualYearNav model={modelo} years={offered} current={year} />
      <YearNotice fy={view} ignored={0} />
      <AccountWarnings warnings={[...loadWarnings, ...sheet.warnings]} />

      {sheet.notApplicable ? <AnnualNotApplicable text={sheet.notApplicable} /> : <AnnualSheetView sheet={sheet} filing={filing} today={today} />}
    </div>
  );
}

export default async function Page({ params, searchParams }: { params: Promise<{ modelo: string }>; searchParams: Promise<SP> }) {
  const { modelo } = await params;
  const sp = await searchParams;
  if (isAnnualModel(modelo)) return <AnnualPage modelo={modelo} sp={sp} />;
  if (!isSheetModel(modelo)) redirect("/app/impuestos/");

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const access = await featureAccess(supabase, data.user!.id, "preparacion");
  if (!access.allowed) {
    return (
      <div className="space-y-6">
        <PageHeader back={{ href: "/app/impuestos/", label: "Volver a impuestos" }} title={`Hoja de presentación · Modelo ${modelo}`} />
        <div className="max-w-2xl">
          <UpgradeNotice name={FEATURE_NAME.preparacion} plan={access.requiredPlan} />
        </div>
      </div>
    );
  }
  const { profile, invoices, warnings: loadWarnings, assets } = await loadAccount(supabase, data.user!.id);
  // En enero lo que toca presentar es el 4T del año anterior (con sus parámetros), no el 1T que acaba de empezar.
  const view = resolveViewPeriod();
  const fy = view.fy;
  const s = summarize(profile!, invoices, fy.year, undefined, assets);
  const asked = Number.parseInt(first(sp.trimestre) ?? "", 10);
  const quarter = ([1, 2, 3, 4] as const).find((n) => n === asked) ?? view.quarter ?? s.quarter;

  const sheet = buildSheet(modelo, { profile: profile!, invoices, year: fy.year, quarter, summary: s });
  const base = `/app/impuestos/${modelo}/`;

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/impuestos/", label: "Volver a impuestos" }}
        eyebrow={`${quarter}.º trimestre de ${fy.year}`}
        title={`Hoja de presentación · Modelo ${modelo}`}
        description={`${MODEL_TITLE[modelo]}: cada casilla del formulario con la cifra que te sale de tus facturas, de dónde sale y un botón para copiarla.`}
      />

      <Alert tone="info" title="No presentamos por ti: copia estas cifras en la Sede" testId="aviso-no-presentamos">
        Esta hoja te ahorra el cálculo, pero la presentación la haces tú en la Sede electrónica de la Agencia Tributaria. Son cifras estimadas con las facturas que has confirmado: revísalas antes de presentar.{" "}
        <AppLink href="/precios/" className="font-medium underline underline-offset-2">¿Prefieres que lo presente un asesor? Mira el plan con asesor</AppLink>.
      </Alert>

      <nav aria-label="Trimestre de la hoja" className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-tinta-2">Trimestre:</span>
        {([1, 2, 3, 4] as const).map((n) => (
          <AppLink
            key={n}
            href={`${base}?trimestre=${n}`}
            aria-current={n === quarter ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold ${n === quarter ? "border-cuadra bg-cuadra-claro text-cuadra-oscuro" : "border-linea bg-blanco text-tinta hover:border-cuadra"}`}
          >
            {n}T
          </AppLink>
        ))}
      </nav>

      <YearNotice fy={fy} ignored={s.outOfYearInvoices} />
      <AccountWarnings warnings={[...loadWarnings, ...sheet.warnings]} />

      {sheet.notApplicable ? (
        <Alert tone="info" title="No hay hoja para este modelo">{sheet.notApplicable}</Alert>
      ) : (
        <>
          {sheet.result && (
            <Card surface="tint" testId="sheet-result">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-tinta-2">
                    {sheet.dueDate ? <>Plazo hasta el {formatDate(sheet.dueDate)}</> : null}
                    <Pill tone="warn">Estimación</Pill>
                  </p>
                  <p className="mt-1 text-sm text-tinta-3">Motor fiscal {sheet.engineVersion} · parámetros {sheet.rulesetVersion}</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-sm font-medium text-tinta-2">{sheet.result.label}</p>
                  <p className="cifra text-3xl font-[750] text-hacienda-fuerte">{formatMoney(sheet.result.amount)}</p>
                </div>
              </div>
            </Card>
          )}

          <section aria-labelledby="casillas" className="space-y-3">
            <h2 id="casillas" className="text-xl font-[700]">Casilla a casilla</h2>
            <SheetTable model={modelo} boxes={sheet.boxes} />
          </section>

          {sheet.assumptions.length > 0 && (
            <Card title="Criterios aplicados" headingLevel={2}>
              <ul className="list-disc space-y-1 pl-5 text-tinta-2" data-testid="sheet-assumptions">
                {sheet.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </Card>
          )}

          <Card title="Cómo rellenarlo en la Sede" description="Los pasos son orientativos: guíate por el número de casilla, que no cambia, y no por el nombre de las pantallas.">
            <ol className="list-decimal space-y-2 pl-5 text-tinta-2" data-testid="sheet-steps">
              {sheet.steps.map((st) => (
                <li key={st.text}>{st.text}</li>
              ))}
            </ol>
            {sheet.links.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-3">
                {sheet.links.map((l) => (
                  <li key={l.url}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="btn btn-secundario" data-testid="aeat-link">
                      {l.label}
                      <AppIcon name="arrowRight" className="size-4" />
                      <span className="sr-only"> (se abre en una pestaña nueva)</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
