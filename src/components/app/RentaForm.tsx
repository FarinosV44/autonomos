"use client";

import { type CalculationResult, type FiscalYear, type RentaAutonomoResult, calculateRentaAutonomo, explainResult } from "@cuadra/tax-engine";
import { useMemo, useState } from "react";
import { SiteLink } from "@/components/layout/SiteLink";
import { Field } from "@/components/tools/Calculator";
import { ResultDetails } from "@/components/tools/ResultDetails";
import type { FieldDef } from "@/content/tools";
import { formatEur } from "@/lib/format";

type Values = Record<string, unknown>;

const FIELDS: FieldDef[] = [
  { name: "annualRevenue", label: "Ingresos de la actividad (sin IVA)", type: "money", default: 0, help: "Precargado con tus facturas emitidas confirmadas del ejercicio." },
  { name: "annualExpenses", label: "Gastos deducibles (sin IVA)", type: "money", default: 0, help: "Precargado con la parte deducible de tus facturas recibidas confirmadas." },
  { name: "socialSecurityPaid", label: "Cuotas de autónomos pagadas en el año", type: "money", default: 0, help: "Si ya registraste las cuotas como gasto, déjalo a 0 para no duplicarlas." },
  { name: "simplifiedDirectEstimation", label: "Estimación directa simplificada (aplica gastos de difícil justificación)", type: "boolean", default: true },
  { name: "activityWithholdings", label: "Retenciones que te han practicado tus clientes", type: "money", default: 0, help: "Precargado con las retenciones de tus facturas emitidas." },
  { name: "modelo130Paid", label: "Pagos fraccionados (modelo 130) ingresados en el año", type: "money", default: 0, help: "Calculado con tu libro de facturas; cámbialo por lo que realmente ingresaste." },
  { name: "workGrossIncome", label: "Otros rendimientos del trabajo (sueldo bruto anual)", type: "money", default: 0 },
  { name: "workSocialSecurity", label: "Seguridad Social de esa nómina", type: "money", default: 0 },
  { name: "workWithholdings", label: "Retenciones de esa nómina", type: "money", default: 0 },
  { name: "pensionPlanContributions", label: "Aportaciones propias a planes de pensiones individuales", type: "money", default: 0, help: "Límite general de 1.500 € al año (y el 30 % de tus rendimientos)." },
  { name: "pensionPlanSelfEmployedContributions", label: "Aportaciones propias a planes de empleo de autónomos o sectoriales", type: "money", default: 0, help: "Permiten hasta 4.250 € más de límite (art. 52.1.b.2.º de la Ley del IRPF)." },
  { name: "pensionPlanEmployerContributions", label: "Contribuciones empresariales a tu plan de pensiones", type: "money", default: 0, help: "Permiten hasta 8.500 € más de límite (art. 52.1.b.1.º); el incremento conjunto máximo es de 8.500 €." },
  { name: "otherQuotaDeductions", label: "Deducciones en la cuota que ya conoces (estatales o autonómicas)", type: "money", default: 0, help: "El cálculo no incluye deducciones autonómicas: si tienes alguna, escribe aquí su importe." },
  { name: "age", label: "Edad", type: "number", default: 40, min: 16, max: 120 },
  { name: "descendantsAges", label: "Hijos a tu cargo", type: "ages", default: [] },
];

const TONE = { a_pagar: "text-hacienda-fuerte", a_devolver: "text-cuadra", cero: "text-tinta" } as const;

/** Estimación de la renta con el motor fiscal en el navegador, partiendo de las cifras del libro de facturas. */
export function RentaForm({ initial, fiscalYear, region, explanations }: { initial: Values; fiscalYear: FiscalYear; region: string; explanations: boolean }) {
  const defaults = useMemo(() => ({ ...Object.fromEntries(FIELDS.map((f) => [f.name, f.default])), ...initial }), [initial]);
  const [values, setValues] = useState<Values>(defaults);

  const { result, error } = useMemo(() => {
    try {
      return { result: calculateRentaAutonomo({ ...values, fiscalYear, region } as never), error: null as string | null };
    } catch {
      return { result: null, error: "Revisa los datos: algún importe no tiene un valor válido." };
    }
  }, [values, fiscalYear, region]);

  const set = (name: string, v: unknown) => setValues((prev) => ({ ...prev, [name]: v }));
  const r = result?.result;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-10">
      <form className="formulario-tarjeta space-y-5 self-start p-5 sm:p-6" onSubmit={(e) => e.preventDefault()} aria-label="Datos de tu renta">
        {FIELDS.map((f) => (
          <Field key={f.name} field={f} value={values[f.name]} onChange={(v) => set(f.name, v)} />
        ))}
        <button type="button" className="text-sm text-tinta-3 underline underline-offset-4 hover:text-tinta" onClick={() => setValues(defaults)}>
          Volver a los datos de mi libro
        </button>
      </form>

      <section id="resultado" aria-live="polite" aria-label="Resultado" className="scroll-mt-20">
        {error && (
          <div role="alert" data-testid="calc-error" className="rounded-md border border-aviso bg-aviso-claro p-4 text-aviso">
            {error}
          </div>
        )}
        {result && r && (
          <div className="rounded-lg border border-linea bg-blanco">
            <div className="border-b border-linea-suave p-5 sm:p-6">
              <p className="text-sm text-tinta-2" data-testid="renta-outcome">
                {r.outcome === "a_pagar" ? "Tu renta de " + result.fiscalYear + " saldría a pagar" : r.outcome === "a_devolver" ? "Tu renta de " + result.fiscalYear + " saldría a devolver" : "Tu renta de " + result.fiscalYear + " saldría a cero"}
              </p>
              <p className={`cifra mt-1 text-4xl font-[750] tracking-[-0.03em] sm:text-5xl ${TONE[r.outcome]}`} data-testid="renta-result">
                {formatEur(Math.abs(r.result))}
              </p>
              <p className="mt-2 text-sm text-tinta-3">Estimación con normativa {result.fiscalYear}. No es tu declaración.</p>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2">
              {[
                ["Rendimiento neto de la actividad", r.activityNetIncome],
                ["Gastos de difícil justificación", r.hardToJustifyExpenses],
                ["Base imponible general", r.generalTaxableBase],
                ["Cuota líquida", r.quotaAfterDeductions],
                ["Retenciones y pagos ya hechos", r.totalPaidOnAccount],
                ...(r.resultWithoutDa67 !== null ? [["Resultado sin la DA 67.ª (5 % y 2.000 €), si el RDL no se convalida", r.resultWithoutDa67]] : []),
              ].map(([label, v]) => (
                <div key={label as string} className="border-b border-linea-suave p-4 sm:px-6 sm:odd:border-r">
                  <dt className="text-sm text-tinta-2">{label}</dt>
                  <dd className="cifra mt-0.5 text-xl font-semibold text-tinta">{formatEur(v as number)}</dd>
                </div>
              ))}
            </dl>
            <ResultDetails result={result as CalculationResult<RentaAutonomoResult>} explanations={explanations ? explainResult(result) : undefined} />
          </div>
        )}
        <p className="mt-4 text-sm text-tinta-3">
          ¿Prefieres que lo revise un profesional? <SiteLink href="/contacto/" className="text-cuadra underline underline-offset-4">Habla con un asesor</SiteLink>.
        </p>
      </section>
    </div>
  );
}
