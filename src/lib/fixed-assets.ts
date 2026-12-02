import { ASSET_KINDS, ASSET_KIND_LABELS, AssetInputSchema, NORMAL_TABLE, SIMPLIFIED_TABLE, calculateAmortization, isCoefficientAllowed, type AmortizationMode, type AmortizationResult, type AssetInput, type AssetKind, type CalculationResult, type FiscalYear } from "@cuadra/tax-engine";
import { z } from "zod";
import { parseEsNumber } from "@/lib/es-number";

/**
 * Bienes amortizables del titular (tabla `fixed_assets`, migración 20261202000200) y su puente con el motor fiscal. Todo
 * puro (sin acceso a la base de datos): lo usan `summarize` (130 y renta), la pantalla de amortizaciones y el CSV.
 */

export const FIXED_ASSET_COLUMNS = "id,invoice_id,name,kind,in_service_date,base_cents,non_deductible_vat_cents,units,is_new,business_use_percent,free_depreciation,double_coefficient,coefficient_percent";

export interface FixedAssetRow {
  id: string;
  invoice_id: string | null;
  name: string;
  kind: AssetKind;
  in_service_date: string;
  base_cents: number;
  non_deductible_vat_cents: number;
  units: number;
  is_new: boolean;
  business_use_percent: number;
  free_depreciation: boolean;
  double_coefficient: boolean;
  coefficient_percent: number | null;
}

/** Fila de Supabase (bigint y numeric pueden llegar como texto) → fila con números. */
export function normaliseAssetRow(r: Record<string, unknown>): FixedAssetRow {
  return {
    id: String(r.id),
    invoice_id: r.invoice_id == null ? null : String(r.invoice_id),
    name: String(r.name ?? ""),
    kind: r.kind as AssetKind,
    in_service_date: String(r.in_service_date ?? ""),
    base_cents: Number(r.base_cents),
    non_deductible_vat_cents: Number(r.non_deductible_vat_cents ?? 0),
    units: Number(r.units ?? 1),
    is_new: r.is_new !== false,
    business_use_percent: Number(r.business_use_percent ?? 100),
    free_depreciation: r.free_depreciation !== false,
    double_coefficient: r.double_coefficient === true,
    coefficient_percent: r.coefficient_percent == null ? null : Number(r.coefficient_percent),
  };
}

/** El coeficiente guardado ya no es válido con la modalidad actual (p. ej. al pasar de simplificada a normal): se aplica el máximo. */
export function storedCoefficientInvalid(a: FixedAssetRow, mode: AmortizationMode): boolean {
  return a.coefficient_percent !== null && !isCoefficientAllowed(mode, a.kind, a.double_coefficient && a.is_new, a.coefficient_percent);
}

export function toEngineAsset(a: FixedAssetRow, mode: AmortizationMode): AssetInput {
  const doubled = a.double_coefficient && a.is_new;
  const coefficient = a.coefficient_percent !== null && isCoefficientAllowed(mode, a.kind, doubled, a.coefficient_percent) ? a.coefficient_percent : undefined;
  return {
    id: a.id,
    name: a.name,
    kind: a.kind,
    inServiceDate: a.in_service_date,
    baseCents: a.base_cents,
    nonDeductibleVatCents: a.non_deductible_vat_cents,
    units: a.units,
    isNew: a.is_new,
    businessUsePercent: a.business_use_percent,
    freeDepreciation: a.free_depreciation,
    doubleCoefficient: a.double_coefficient,
    ...(coefficient !== undefined ? { coefficientPercent: coefficient } : {}),
  };
}

export interface AssetProfileLike {
  entity_type?: string | null;
  irpf_regime?: string | null;
  estimation_mode?: "directa_simplificada" | "directa_normal" | "modulos" | null;
}
export interface InvoiceStatusLike {
  id: string;
  status: string;
}

/**
 * Tabla de amortización: la del art. 12.1.a LIS («normal») si el perfil indica estimación directa normal o es una sociedad
 * (tributa por el Impuesto sobre Sociedades, sin tabla simplificada); si no, la simplificada (la más habitual en autónomos).
 */
export const amortizationModeOf = (p: AssetProfileLike): AmortizationMode => (p.estimation_mode === "directa_normal" || p.entity_type === "sociedad" ? "normal" : "simplificada");
/** Los módulos no amortizan por bien en el 130/131: el cuadro solo cuenta en estimación directa. */
export const amortizationApplies = (p: AssetProfileLike): boolean => p.irpf_regime !== "modulos" && p.estimation_mode !== "modulos";

/** Amortización de cada trimestre con los trimestres aún no empezados a cero (en el ejercicio en curso no hay gasto del futuro). */
export function capQuarterCents(cents: readonly number[], currentQuarter: number): [number, number, number, number] {
  return [0, 1, 2, 3].map((q) => (q + 1 > currentQuarter ? 0 : (cents[q] ?? 0))) as [number, number, number, number];
}

export interface AccountAmortization {
  mode: AmortizationMode;
  /** Cálculo del motor del ejercicio; null si no hay bienes aplicables. */
  calc: CalculationResult<AmortizationResult> | null;
  /** Facturas vinculadas a un bien aplicado: dejan de ser gasto corriente del IRPF (su IVA no cambia). */
  linkedInvoiceIds: Set<string>;
  /** Avisos (bienes no aplicados, coeficientes guardados que ya no valen). */
  warnings: string[];
  /** Bienes guardados que NO se cuentan, con su motivo: se listan para poder editarlos o borrarlos. */
  excluded: ExcludedAsset[];
}

export interface ExcludedAsset {
  id: string;
  name: string;
  kind: AssetKind;
  kindLabel: string;
  inServiceDate: string;
  /** Coste de adquisición sin IVA deducible (céntimos). */
  costCents: number;
  reason: string;
}

const pctText = (n: number) => `${n.toLocaleString("es-ES")} %`;
const excludedOf = (a: FixedAssetRow, reason: string): ExcludedAsset => ({ id: a.id, name: a.name, kind: a.kind, kindLabel: ASSET_KIND_LABELS[a.kind] ?? a.kind, inServiceDate: a.in_service_date, costCents: a.base_cents + a.non_deductible_vat_cents, reason });

/**
 * Amortización del ejercicio para el resumen de la cuenta. Un bien cuya factura de compra está anulada o sin confirmar no
 * se aplica (y se avisa); un bien con datos fuera de rango se omite y se avisa. Nunca lanza.
 */
export function amortizationForAccount(profile: AssetProfileLike, invoices: readonly InvoiceStatusLike[], assets: readonly FixedAssetRow[], year: FiscalYear): AccountAmortization {
  const mode = amortizationModeOf(profile);
  const out: AccountAmortization = { mode, calc: null, linkedInvoiceIds: new Set(), warnings: [], excluded: [] };
  if (assets.length === 0) return out;
  if (!amortizationApplies(profile)) {
    out.excluded = assets.map((a) => excludedOf(a, "En estimación objetiva (módulos) el cuadro no se aplica a tus modelos: queda solo como registro."));
    return out;
  }
  const statusById = new Map(invoices.map((i) => [i.id, i.status]));
  const usable: AssetInput[] = [];
  const skipped: string[] = [];
  const notConfirmed: string[] = [];
  const coefficientNotices: string[] = [];
  for (const a of assets) {
    if (a.invoice_id && statusById.has(a.invoice_id) && statusById.get(a.invoice_id) !== "confirmed") {
      notConfirmed.push(a.name);
      out.excluded.push(excludedOf(a, "Su factura de compra está anulada o sin confirmar: no se cuenta hasta que la confirmes."));
      continue;
    }
    const engineAsset = toEngineAsset(a, mode);
    if (!AssetInputSchema.safeParse(engineAsset).success) {
      skipped.push(a.name);
      out.excluded.push(excludedOf(a, "Tiene datos fuera de rango: corrígelo para que se cuente."));
      continue;
    }
    if (storedCoefficientInvalid(a, mode)) {
      const rate = (mode === "normal" ? NORMAL_TABLE : SIMPLIFIED_TABLE)[a.kind];
      const max = rate.maxPercent * (a.double_coefficient && a.is_new ? 2 : 1);
      coefficientNotices.push(`«${a.name}»: el coeficiente guardado (${pctText(Number(a.coefficient_percent))}) ya no es válido con tu modalidad de estimación (máximo ${pctText(max)}); se aplica el máximo de la tabla. Edítalo para elegir otro.`);
    }
    usable.push(engineAsset);
    if (a.invoice_id) out.linkedInvoiceIds.add(a.invoice_id);
  }
  if (notConfirmed.length > 0) out.warnings.push(`${notConfirmed.length === 1 ? "Un bien" : `${notConfirmed.length} bienes`} amortizable${notConfirmed.length === 1 ? "" : "s"} no se cuenta${notConfirmed.length === 1 ? "" : "n"} porque su factura de compra está anulada o sin confirmar (${notConfirmed.slice(0, 3).join(", ")}${notConfirmed.length > 3 ? "…" : ""}).`);
  if (skipped.length > 0) out.warnings.push(`${skipped.length === 1 ? "Un bien amortizable tiene" : `${skipped.length} bienes amortizables tienen`} datos fuera de rango y no se cuenta${skipped.length === 1 ? "" : "n"}: revísalo${skipped.length === 1 ? "" : "s"} en Amortizaciones.`);
  out.warnings.push(...coefficientNotices);
  if (usable.length === 0) return out;
  try {
    const calc = calculateAmortization({ fiscalYear: year, mode, assets: usable });
    out.calc = coefficientNotices.length > 0 ? { ...calc, warnings: [...calc.warnings, ...coefficientNotices] } : calc;
  } catch {
    out.warnings.push("No se ha podido calcular la amortización de tus bienes: revisa el cuadro en Amortizaciones.");
    out.linkedInvoiceIds.clear();
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Formulario                                                           */
/* ------------------------------------------------------------------ */

const MAX_CENTS = 10_000_000_000;
const euros = (label: string, { min }: { min: number }) =>
  z
    .string({ error: `Indica ${label}.` })
    .transform((v, ctx) => {
      const n = parseEsNumber(v);
      if (n === null || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
        ctx.addIssue({ code: "custom", message: "Escribe un importe válido, por ejemplo 1.234,56." });
        return z.NEVER;
      }
      return Math.round(n * 100);
    })
    .pipe(z.number().int().min(min * 100, min > 0 ? "El importe debe ser mayor que cero." : "No puede ser negativo.").max(MAX_CENTS, "Importe demasiado alto."));

const bool = z
  .string()
  .optional()
  .transform((v) => v === "on" || v === "true" || v === "1");
const optionalPercent = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v.trim() === "") return null;
    const n = parseEsNumber(v);
    if (n === null || n <= 0 || n > 100 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
      ctx.addIssue({ code: "custom", message: "Un porcentaje entre 0,01 y 100 con dos decimales como máximo." });
      return z.NEVER;
    }
    return n;
  });

export const AssetFormSchema = z.object({
  name: z.string({ error: "Ponle un nombre al bien." }).trim().min(1, "Ponle un nombre al bien.").max(120, "Como mucho 120 caracteres."),
  kind: z.enum(ASSET_KINDS, { error: "Elige el tipo de bien." }),
  in_service_date: z.iso.date({ error: "Indica la fecha de puesta en funcionamiento." }).refine((v) => v >= "2000-01-01" && v <= "2100-12-31", "Fecha fuera de rango."),
  base: euros("la base imponible", { min: 0.01 }),
  non_deductible_vat: euros("el IVA no deducible", { min: 0 }).optional().default(0),
  units: z.coerce.number({ error: "Indica las unidades." }).int("Un número entero.").min(1, "Al menos 1.").max(100_000, "Demasiadas unidades."),
  business_use_percent: z.string({ error: "Indica el porcentaje de uso." }).transform((v, ctx) => {
    const n = parseEsNumber(v);
    if (n === null || n < 0 || n > 100 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
      ctx.addIssue({ code: "custom", message: "Un porcentaje entre 0 y 100 con dos decimales como máximo." });
      return z.NEVER;
    }
    return n;
  }),
  is_new: bool,
  free_depreciation: bool,
  double_coefficient: bool,
  coefficient_percent: optionalPercent,
  invoice_id: z
    .string()
    .optional()
    .transform((v) => (v && v !== "" ? v : null))
    .pipe(z.uuid("Factura no válida.").nullable()),
});
export type AssetFormValues = z.output<typeof AssetFormSchema>;
export type AssetFormErrors = Partial<Record<keyof z.input<typeof AssetFormSchema> | "form", string>>;

/** Campos de formulario → valores validados, o errores por campo. Las reglas que cruzan campos se comprueban aquí. */
export function parseAssetForm(raw: Record<string, FormDataEntryValue>, mode: AmortizationMode): { ok: true; values: AssetFormValues } | { ok: false; errors: AssetFormErrors } {
  const flat: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") flat[k] = v;
  // Las casillas sin marcar no llegan en el FormData: «is_new» y «free_depreciation» se marcan por defecto en la pantalla.
  const parsed = AssetFormSchema.safeParse(flat);
  if (!parsed.success) {
    const errors: AssetFormErrors = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form") as keyof AssetFormErrors;
      if (!errors[key]) errors[key] = issue.message;
    }
    return { ok: false, errors };
  }
  const v = parsed.data;
  const errors: AssetFormErrors = {};
  if (v.coefficient_percent !== null && !isCoefficientAllowed(mode, v.kind, v.double_coefficient && v.is_new, v.coefficient_percent)) {
    errors.coefficient_percent = "Ese coeficiente supera el máximo de la tabla para este tipo de bien o agotaría el bien en más años que el período máximo.";
  }
  if (v.double_coefficient && !v.is_new) errors.double_coefficient = "El coeficiente ×2 es solo para elementos nuevos.";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, values: v };
}

/** Valores validados → fila de `fixed_assets` (sin owner_id: lo pone quien inserta, desde la sesión). */
export function assetValuesToRow(v: AssetFormValues) {
  return {
    name: v.name,
    kind: v.kind,
    in_service_date: v.in_service_date,
    base_cents: v.base,
    non_deductible_vat_cents: v.non_deductible_vat,
    units: v.units,
    is_new: v.is_new,
    business_use_percent: v.business_use_percent,
    free_depreciation: v.free_depreciation,
    double_coefficient: v.double_coefficient && v.is_new,
    coefficient_percent: v.coefficient_percent,
    invoice_id: v.invoice_id,
  };
}
