import type { Confidence, Extraction } from "./extraction";
import type { CheckField, Validation } from "./validate";

/**
 * De lo leído (y ya validado) a los valores iniciales del formulario de factura. El usuario revisa y confirma: aquí no
 * se decide nada, solo se rellena y se marca qué campos hay que mirar y por qué.
 */
export interface InvoicePrefill {
  direction: "issued" | "received";
  issue_date: string | null;
  number: string | null;
  counterparty_name: string | null;
  counterparty_tax_id: string | null;
  concept: string | null;
  /** Base en formato español («1234,56»); vacía si no se ha leído. */
  base: string;
  vat_rate: string;
  /** Retención de una factura emitida («0», «7», «15», «19»). */
  withholding_rate: string;
  /** Retención que practica quien registra un gasto («0», «profesional:15», «profesional:7», «alquiler:19»). */
  expense_withholding: string;
  category: string;
  due_date: string | null;
}

/** Otro tipo de IVA de la misma factura: se registra como un apunte más. */
export interface ExtraLine {
  base: string;
  vat_rate: string;
}

export interface FieldHint {
  level: "medium" | "low";
  text: string;
}

export type FormField = "issue_date" | "number" | "counterparty_name" | "counterparty_tax_id" | "concept" | "base" | "vat_rate" | "withholding" | "category";

const FORM_VAT = [0, 4, 10, 21];
const toEsText = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

const FIELD_OF: Partial<Record<CheckField, FormField>> = {
  issue_date: "issue_date",
  number: "number",
  issuer_name: "counterparty_name",
  issuer_tax_id: "counterparty_tax_id",
  vat_breakdown: "base",
  total: "base",
  currency: "base",
  withholding: "withholding",
};

const GENERIC: Record<"medium" | "low", string> = {
  medium: "Lectura con confianza media: compruébalo con el documento.",
  low: "Lectura dudosa: compruébalo con el documento.",
};

export function buildPrefill(e: Extraction, v: Validation, opts: { category: string; categoryFromRule: boolean }) {
  const issued = v.direction === "issued";
  const hints: Partial<Record<FormField, FieldHint>> = {};
  const hint = (field: FormField, level: "medium" | "low", text: string) => {
    const prev = hints[field];
    if (!prev) hints[field] = { level, text };
    else hints[field] = { level: prev.level === "low" || level === "low" ? "low" : "medium", text: prev.text.includes(text) ? prev.text : prev.text + " " + text };
  };

  for (const i of v.issues) {
    const field = FIELD_OF[i.field];
    if (field) hint(field, i.level, i.message);
  }
  const confidenceHint = (field: FormField, c: Confidence) => {
    if (c !== "high" && !hints[field]) hint(field, c, GENERIC[c]);
  };
  confidenceHint("issue_date", e.issueDate.confidence);
  confidenceHint("number", e.number.confidence);
  confidenceHint("counterparty_name", issued ? e.recipientName.confidence : e.issuerName.confidence);
  confidenceHint("counterparty_tax_id", issued ? e.recipientTaxId.confidence : e.issuerTaxId.confidence);
  confidenceHint("base", v.confidence.vat_breakdown);
  if (!opts.categoryFromRule) confidenceHint("category", e.categoryConfidence);

  // Tipo principal: la base mayor; el resto de tipos van como apuntes adicionales.
  const items = v.breakdown.filter((b) => b.rate !== null && b.baseCents !== null);
  const sorted = [...items].sort((a, b) => Math.abs(b.baseCents ?? 0) - Math.abs(a.baseCents ?? 0));
  const main = sorted[0];
  let vatRate = "21";
  if (main && main.rate !== null) {
    if (FORM_VAT.includes(main.rate)) vatRate = String(main.rate);
    else hint("vat_rate", "low", "El tipo leído (" + main.rate.toLocaleString("es-ES") + " %) no se puede registrar: elige el que corresponda.");
  } else hint("vat_rate", "low", "No hemos leído el tipo de IVA: elígelo tú.");
  const extraLines: ExtraLine[] = sorted.slice(1, 6).map((b) => ({ base: toEsText(b.baseCents ?? 0), vat_rate: FORM_VAT.includes(b.rate ?? -1) ? String(b.rate) : "21" }));

  // Retención.
  const wh = e.withholdingRate.value;
  let withholdingRate = "0";
  let expenseWithholding = "0";
  if (wh !== null && wh > 0) {
    if (issued) {
      if ([7, 15, 19].includes(wh)) withholdingRate = String(wh);
      else hint("withholding", "low", "La retención del " + wh.toLocaleString("es-ES") + " % no está en la lista: revísala.");
    } else if (wh === 15 || wh === 7) expenseWithholding = "profesional:" + wh;
    else if (wh === 19) expenseWithholding = "alquiler:19";
    else hint("withholding", "low", "La factura indica una retención del " + wh.toLocaleString("es-ES") + " %: revisa a qué modelo va.");
  }

  const concept = e.lines
    .map((l) => l.description)
    .filter((d): d is string => Boolean(d))
    .slice(0, 4)
    .join("; ")
    .slice(0, 200);

  const prefill: InvoicePrefill = {
    direction: v.direction,
    issue_date: e.issueDate.value,
    number: e.number.value,
    counterparty_name: issued ? e.recipientName.value : e.issuerName.value,
    counterparty_tax_id: issued ? e.recipientTaxId.value : e.issuerTaxId.value,
    concept: concept || null,
    base: main && main.baseCents !== null ? toEsText(main.baseCents) : "",
    vat_rate: vatRate,
    withholding_rate: withholdingRate,
    expense_withholding: expenseWithholding,
    category: opts.category,
    due_date: e.dueDate.value,
  };
  return { prefill, extraLines, hints };
}
