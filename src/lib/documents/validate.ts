import { checkSpanishTaxId, looksLikeEuVatId, normalizeTaxId } from "@/lib/tax-id";
import type { BreakdownItem, Confidence, Extraction } from "./extraction";

/**
 * Validación DETERMINISTA de lo que ha leído la IA (céntimos enteros, sin coma flotante): sumas, cuota de cada tipo,
 * recargo de equivalencia, retención, NIF con su control, fechas plausibles, tipos de IVA vigentes y destinatario. Un
 * fallo baja la confianza del campo y deja un aviso explicado. Nada de esto decide la deducibilidad.
 */

export type CheckField =
  | "document_type"
  | "number"
  | "issue_date"
  | "operation_date"
  | "due_date"
  | "issuer_name"
  | "issuer_tax_id"
  | "recipient_tax_id"
  | "currency"
  | "vat_breakdown"
  | "withholding"
  | "total";

/** «extraction»: posible error de lectura (justifica repetir con un modelo mayor). «business»: el dato está bien leído pero hay que revisarlo. */
export interface Issue {
  field: CheckField;
  level: "medium" | "low";
  kind: "extraction" | "business";
  message: string;
}

export interface ValidationContext {
  /** Hoy (AAAA-MM-DD, hora de Madrid). */
  today: string;
  /** NIF del usuario (perfil), si lo ha indicado. */
  userTaxId: string | null;
}

export interface Validation {
  issues: Issue[];
  /** Avisos informativos que no restan confianza (tickets sin tus datos, inversión del sujeto pasivo...). */
  notes: string[];
  confidence: Record<CheckField, Confidence>;
  overall: Confidence;
  /** true: las cuentas cuadran; false: no cuadran; null: no hay datos para comprobarlo. */
  arithmeticOk: boolean | null;
  foreign: boolean;
  /** Gasto (factura recibida) salvo que el emisor sea el propio usuario. */
  direction: "received" | "issued";
  /** Desglose usado en las comprobaciones (el de la factura o, si no lo trae, el calculado con las líneas). */
  breakdown: BreakdownItem[];
  breakdownFromLines: boolean;
}

export const VAT_RATES_ES = [0, 4, 10, 21];
/** Tipos ya no vigentes que aún aparecen en facturas de 2022-2024 (rebajas temporales de alimentos y energía). */
export const VAT_RATES_HISTORIC = [2, 5, 7.5];
export const WITHHOLDING_RATES_ES = [1, 2, 7, 15, 19];
/** Recargo de equivalencia por tipo de IVA (art. 161 LIVA); 1,75 % en el tabaco. */
export const SURCHARGE_FOR_VAT: Record<number, number[]> = { 21: [5.2, 1.75], 10: [1.4], 4: [0.5], 5: [0.62], 2: [0.26], 0: [0] };

const RANK: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
const worse = (a: Confidence, b: Confidence): Confidence => (RANK[a] >= RANK[b] ? a : b);

export const roundHalfAway = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
/** Base (céntimos) × tipo (%), redondeado al céntimo. El tipo se pasa a centésimas para no arrastrar decimales. */
export const pctOf = (baseCents: number, rate: number) => roundHalfAway((baseCents * Math.round(rate * 100)) / 10_000);
const euros = (cents: number) => (cents / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const pct = (r: number) => r.toLocaleString("es-ES") + " %";

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Desglose por tipo a partir de las líneas (si la factura no trae el resumen por tipos). */
function breakdownFromLines(e: Extraction): BreakdownItem[] {
  const by = new Map<number, number>();
  for (const l of e.lines) {
    if (l.baseCents === null || l.vatRate === null) return [];
    by.set(l.vatRate, (by.get(l.vatRate) ?? 0) + l.baseCents);
  }
  return [...by.entries()].map(([rate, base]) => ({ rate, baseCents: base, vatCents: pctOf(base, rate), surchargeRate: null, surchargeCents: null }));
}

export function validateExtraction(e: Extraction, ctx: ValidationContext): Validation {
  const issues: Issue[] = [];
  const notes: string[] = [];
  const confidence: Record<CheckField, Confidence> = {
    document_type: e.documentTypeConfidence,
    number: e.number.confidence,
    issue_date: e.issueDate.confidence,
    operation_date: e.operationDate.confidence,
    due_date: e.dueDate.confidence,
    issuer_name: e.issuerName.confidence,
    issuer_tax_id: e.issuerTaxId.confidence,
    recipient_tax_id: e.recipientTaxId.confidence,
    currency: e.currency.confidence,
    vat_breakdown: e.vatBreakdownConfidence,
    withholding: worse(e.withholdingRate.confidence, e.withholdingCents.confidence),
    total: e.totalCents.confidence,
  };
  const issue = (field: CheckField, level: "medium" | "low", kind: Issue["kind"], message: string) => {
    issues.push({ field, level, kind, message });
    confidence[field] = worse(confidence[field], level);
  };

  for (const f of e.unreadable) {
    const field = UNREADABLE_FIELD[f];
    if (field) issue(field, "low", "extraction", "Hemos leído algo en este campo pero no tiene un formato válido: escríbelo tú.");
  }

  // Extranjera: tipo de documento, moneda distinta del euro o NIF-IVA de otro país.
  const issuerId = e.issuerTaxId.value;
  const issuerSpanish = issuerId ? checkSpanishTaxId(issuerId) : null;
  const foreign = e.documentType === "extranjera" || (e.currency.value !== null && e.currency.value !== "EUR") || Boolean(issuerId && !issuerSpanish?.valid && looksLikeEuVatId(issuerId));
  const user = ctx.userTaxId ? normalizeTaxId(ctx.userTaxId) : null;
  const direction: Validation["direction"] = user && issuerId && normalizeTaxId(issuerId) === user ? "issued" : "received";

  // Datos clave.
  if (e.totalCents.value === null) issue("total", "low", "extraction", "No hemos encontrado el importe total: escríbelo tú.");
  if (e.issueDate.value === null) issue("issue_date", "low", "extraction", "No hemos encontrado la fecha de la factura.");
  if (e.issuerName.value === null && issuerId === null) issue("issuer_name", "low", "extraction", "No hemos encontrado quién emite el documento.");
  if (e.currency.value !== null && e.currency.value !== "EUR")
    issue("currency", "low", "business", "Importes en " + e.currency.value + ": anota el equivalente en euros con el tipo de cambio de la fecha de la operación (art. 79.Once de la Ley del IVA).");

  // Fechas.
  const checkDate = (field: "issue_date" | "operation_date", value: string | null, label: string) => {
    if (!value) return;
    const year = Number(value.slice(0, 4));
    if (year < 2000 || year > Number(ctx.today.slice(0, 4)) + 1) {
      issue(field, "low", "extraction", "La " + label + " tiene un año imposible (" + year + "): está mal leída.");
      return;
    }
    if (value > addDays(ctx.today, 1)) issue(field, "low", "extraction", "La " + label + " es posterior a hoy: compruébala.");
    else if (value < addDays(ctx.today, -6 * 366)) issue(field, "medium", "extraction", "La " + label + " tiene más de seis años: compruébala.");
  };
  checkDate("issue_date", e.issueDate.value, "fecha de la factura");
  checkDate("operation_date", e.operationDate.value, "fecha de la operación");
  if (e.dueDate.value && e.issueDate.value && e.dueDate.value < e.issueDate.value) issue("due_date", "medium", "extraction", "El vencimiento es anterior a la fecha de la factura.");

  // NIF del emisor y del destinatario (solo con formato español; los extranjeros no tienen un control común).
  if (issuerId && !foreign && !issuerSpanish?.valid) issue("issuer_tax_id", "low", "extraction", "El NIF del emisor no supera la comprobación de su letra o dígito de control: puede estar mal leído.");
  const recipientId = e.recipientTaxId.value;
  if (recipientId && !looksLikeEuVatId(recipientId) && !checkSpanishTaxId(recipientId).valid) issue("recipient_tax_id", "low", "extraction", "El NIF del destinatario no supera la comprobación de su control: puede estar mal leído.");
  if (direction === "received" && user && recipientId && normalizeTaxId(recipientId) !== user)
    issue("recipient_tax_id", "low", "business", "La factura está a nombre de otro NIF (" + recipientId + "), no del tuyo: para deducir el gasto y su IVA debe estar a tu nombre.");
  if (direction === "received" && !recipientId && e.documentType === "factura" && !foreign)
    notes.push("La factura no lleva tu NIF: para deducir el IVA, una factura completa debe identificarte (art. 6 del Reglamento de facturación). Pide al proveedor que te la haga a tu nombre.");
  if (e.documentType === "simplificada")
    notes.push("Es un ticket (factura simplificada): el gasto puede deducirse si está vinculado a tu actividad, pero el IVA solo si el ticket incluye tu NIF, tu domicilio y la cuota de IVA por separado (art. 7.2 del Reglamento de facturación).");

  // Importes negativos.
  const total = e.totalCents.value;
  if (total !== null && total < 0 && e.documentType !== "rectificativa" && e.documentType !== "abono")
    issue("document_type", "medium", "extraction", "El total es negativo: ¿es una factura rectificativa o un abono?");

  // Desglose por tipos.
  let breakdown = e.vatBreakdown;
  let fromLines = false;
  if (breakdown.length === 0 && e.lines.length > 0) {
    breakdown = breakdownFromLines(e);
    fromLines = breakdown.length > 0;
    if (fromLines) issue("vat_breakdown", "medium", "extraction", "El documento no trae el resumen por tipos de IVA: lo hemos calculado con las líneas.");
  }
  const complete = breakdown.length > 0 && breakdown.every((b) => b.rate !== null && b.baseCents !== null && b.vatCents !== null);
  if (breakdown.length === 0) issue("vat_breakdown", "medium", "extraction", "No hemos encontrado la base imponible ni el tipo de IVA: escríbelos tú.");
  else if (!complete) issue("vat_breakdown", "low", "extraction", "El desglose de IVA está incompleto: revisa la base y la cuota de cada tipo.");

  for (const b of breakdown) {
    if (b.rate === null) continue;
    const rate = b.rate;
    if (!foreign && !VAT_RATES_ES.includes(rate)) {
      if (VAT_RATES_HISTORIC.includes(rate)) issue("vat_breakdown", "medium", "business", "Tipo de IVA del " + pct(rate) + ": solo estuvo vigente de forma temporal (2022-2024). Comprueba la fecha.");
      else issue("vat_breakdown", "low", "extraction", "Tipo de IVA del " + pct(rate) + ": no es un tipo vigente en España. Puede estar mal leído.");
    }
    if (b.baseCents !== null && b.vatCents !== null) {
      const tol = Math.max(2, e.lines.filter((l) => l.vatRate === rate).length);
      const expected = pctOf(b.baseCents, rate);
      if (Math.abs(expected - b.vatCents) > tol)
        issue("vat_breakdown", "low", "extraction", "La cuota del " + pct(rate) + " no cuadra: " + euros(b.baseCents) + " × " + pct(rate) + " = " + euros(expected) + ", y el documento dice " + euros(b.vatCents) + ".");
    }
    if (b.surchargeRate !== null && b.surchargeRate > 0) {
      const allowed = SURCHARGE_FOR_VAT[rate] ?? [];
      if (!allowed.includes(b.surchargeRate)) issue("vat_breakdown", "medium", "extraction", "Recargo de equivalencia del " + pct(b.surchargeRate) + " con IVA del " + pct(rate) + ": no corresponde a ese tipo (art. 161 de la Ley del IVA).");
      if (b.baseCents !== null && b.surchargeCents !== null && Math.abs(pctOf(b.baseCents, b.surchargeRate) - b.surchargeCents) > 2)
        issue("vat_breakdown", "low", "extraction", "El recargo de equivalencia del " + pct(b.surchargeRate) + " no cuadra con su base.");
    }
  }
  if (breakdown.some((b) => (b.surchargeCents ?? 0) !== 0))
    notes.push("Incluye recargo de equivalencia: no es IVA deducible. La factura se registra con su base y su IVA; el recargo forma parte del coste.");
  if (e.reverseCharge === "si") notes.push("Inversión del sujeto pasivo: el IVA no lo cobra el proveedor, lo declaras tú en el 303 (autorrepercusión).");
  if (breakdown.some((b) => b.rate === 0) && !e.exemptionNote.value && e.reverseCharge !== "si" && !foreign)
    notes.push("Hay importes al 0 % sin mención de exención: comprueba si la operación está exenta y por qué artículo.");

  // Retención.
  const whRate = e.withholdingRate.value;
  const whCents = e.withholdingCents.value;
  if (whRate !== null && whRate > 0 && !foreign && !WITHHOLDING_RATES_ES.includes(whRate))
    issue("withholding", "medium", "extraction", "Retención del " + pct(whRate) + ": no es un tipo habitual (15 %, 7 %, 19 %, 2 % o 1 %).");
  const baseSum = complete ? breakdown.reduce((s, b) => s + (b.baseCents ?? 0), 0) : null;
  if (whRate !== null && whRate > 0 && whCents !== null && baseSum !== null && Math.abs(pctOf(Math.abs(baseSum), whRate) - Math.abs(whCents)) > 2)
    issue("withholding", "low", "extraction", "La retención no cuadra: " + euros(baseSum) + " × " + pct(whRate) + " = " + euros(pctOf(baseSum, whRate)) + ", y el documento dice " + euros(Math.abs(whCents)) + ".");

  // Suma: base + IVA + recargo − retención = total.
  let arithmeticOk: boolean | null = null;
  if (complete && total !== null && baseSum !== null) {
    const vat = breakdown.reduce((s, b) => s + (b.vatCents ?? 0), 0);
    const surcharge = breakdown.reduce((s, b) => s + (b.surchargeCents ?? 0), 0);
    const sign = baseSum < 0 ? -1 : 1;
    const wh = whCents !== null ? Math.abs(whCents) * sign : whRate !== null ? pctOf(baseSum, whRate) : 0;
    const computed = baseSum + vat + surcharge - wh;
    arithmeticOk = Math.abs(computed - total) <= 2 + breakdown.length;
    if (!arithmeticOk) {
      const parts = ["base " + euros(baseSum), "IVA " + euros(vat)];
      if (surcharge) parts.push("recargo " + euros(surcharge));
      const sum = parts.join(" + ") + (wh ? " − retención " + euros(wh) : "");
      issue("total", "low", "extraction", "Las cuentas no cuadran: " + sum + " = " + euros(computed) + ", y el total del documento es " + euros(total) + ".");
      confidence.vat_breakdown = "low";
    }
  }

  const overall = KEY_FIELDS.reduce<Confidence>((acc, k) => worse(acc, confidence[k]), "high");
  return { issues, notes, confidence, overall, arithmeticOk, foreign, direction, breakdown, breakdownFromLines: fromLines };
}

const KEY_FIELDS: CheckField[] = ["total", "issue_date", "issuer_name", "vat_breakdown", "issuer_tax_id", "recipient_tax_id", "currency", "document_type", "withholding"];

const UNREADABLE_FIELD: Partial<Record<string, CheckField>> = {
  number: "number",
  issue_date: "issue_date",
  operation_date: "operation_date",
  due_date: "due_date",
  issuer_name: "issuer_name",
  issuer_tax_id: "issuer_tax_id",
  recipient_tax_id: "recipient_tax_id",
  currency: "currency",
  withholding_rate: "withholding",
  withholding_amount: "withholding",
  total: "total",
};

/**
 * ¿Hay que repetir la lectura con el modelo mayor? Solo por motivos de LECTURA (cuentas que no cuadran, datos clave que
 * faltan, NIF con control erróneo, baja confianza del propio modelo en un dato clave, documento poco legible). Un dato
 * bien leído que el usuario debe revisar (moneda extranjera, factura a otro NIF) no justifica pagar otra llamada.
 */
export function escalationReason(e: Extraction, v: Validation): string | null {
  if (v.arithmeticOk === false) return "arithmetic";
  if (e.totalCents.value === null || e.issueDate.value === null || (e.issuerName.value === null && e.issuerTaxId.value === null)) return "missing_key_fields";
  if (v.issues.some((i) => i.kind === "extraction" && i.level === "low")) return "validation_failed";
  if ([e.totalCents.confidence, e.issueDate.confidence, e.vatBreakdownConfidence].includes("low")) return "low_confidence";
  if (e.legibility === "mala") return "low_legibility";
  return null;
}
