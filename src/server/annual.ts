import "server-only";
import {
  CALENDAR_VERSION,
  SOURCES,
  WITHHOLDING_PERIOD_ASSUMPTION,
  calculateAnnualWithholdings,
  calculateModelo347FromInvoices,
  calculateModelo390FromQuarters,
  getParams,
  isInvestmentGood,
  isProvisionalYear,
  portionCents,
  type AnnualWithholdingPayee,
  type CalculationResult,
  type FiscalYear,
  type Modelo347Party,
} from "@cuadra/tax-engine";
import { vatDeductiblePercent } from "@/lib/ledger-entry";
import { ANNUAL_TITLE, BOX_390, MAX_PARTIES, STEPS_ANNUAL, type AnnualModel, type AnnualParty, type AnnualSection, type AnnualSheet, type PartyField, type TaxIdState } from "@/lib/annual-sheet";
import { copyText, type SheetBox, type SheetInvoiceRef } from "@/lib/presentation-sheet";
import { checkSpanishTaxId } from "@/lib/tax-id";
import { formatCents } from "@/components/app/ui/money";
import { vatRateRecognised } from "@/lib/vat-rates";
import { withholdingDate, withholdingQuarter } from "@/lib/withholdings";
import type { InvoiceRow, ProfileRow, summarize } from "./account";
import { refsOf } from "./presentation";
import { annualDeadline } from "./trimestre";

/**
 * Hojas de los modelos anuales 390, 347, 190 y 180 a partir del libro. Aquí NO se calcula ningún importe fiscal: el 390 es la suma
 * de los 303 que ya ve el cliente (`calculateModelo390FromQuarters`), el 347 lo agrupa `calculateModelo347FromInvoices` y el 190 y
 * el 180 `calculateAnnualWithholdings`, con las mismas facturas y el mismo criterio de fecha de pago que el 111 y el 115. Este módulo
 * solo elige qué facturas entran, las pasa al motor y reparte el resultado en filas con las facturas que lo explican.
 */

type Summary = ReturnType<typeof summarize>;
export interface AnnualContext {
  profile: ProfileRow;
  invoices: readonly InvoiceRow[];
  year: FiscalYear;
  /** Hoy (AAAA-MM-DD, hora de Madrid): inyectable para las pruebas. */
  today: string;
  /** `summarize` del MISMO ejercicio (trae las líneas de cada 303). */
  summary: Summary;
  /** Tope de filas por sección (la página limita; el CSV las trae todas con Number.POSITIVE_INFINITY). */
  maxParties?: number;
}

const pct = (n: number) => `${Number(n).toLocaleString("es-ES")} %`;
const taxIdState = (raw: string | null | undefined): TaxIdState => (!raw || !raw.trim() ? "missing" : checkSpanishTaxId(raw).valid ? "valid" : "invalid");
const normalizedTaxId = (raw: string | null | undefined): string | null => (raw && raw.trim() ? checkSpanishTaxId(raw).normalized : null);
const money = (cents: number) => copyText(cents / 100, "money");

function empty(model: AnnualModel, ctx: AnnualContext, notApplicable: string | null): AnnualSheet {
  return {
    model,
    title: ANNUAL_TITLE[model],
    year: ctx.year,
    provisionalYear: isProvisionalYear(ctx.year),
    parameterStatus: getParams(ctx.year).status,
    yearInProgress: ctx.today <= `${ctx.year}-12-31`,
    dueDate: null,
    result: null,
    boxes: [],
    sections: [],
    summary: [],
    reconciliation: null,
    warnings: [],
    assumptions: [],
    limitations: [],
    steps: STEPS_ANNUAL[model],
    links: [],
    notApplicable,
    engineVersion: "",
    rulesetVersion: "",
    calendarVersion: CALENDAR_VERSION,
  };
}

/** Avisos comunes: ejercicio sin cerrar y parámetros provisionales. */
function common(ctx: AnnualContext): string[] {
  return [
    ...(ctx.today <= `${ctx.year}-12-31` ? [`El ejercicio ${ctx.year} aún no ha terminado: las cifras cambiarán con las facturas que falten y no se pueden presentar todavía.`] : []),
    ...(isProvisionalYear(ctx.year) ? [`Parámetros de ${ctx.year} pendientes de publicación: el cálculo es provisional y usa los parámetros vigentes de ${ctx.year - 1}.`] : []),
  ];
}

function finish(model: AnnualModel, ctx: AnnualContext, calc: Pick<CalculationResult<unknown>, "engineVersion" | "rulesetVersion" | "parameterStatus" | "assumptions" | "limitations">, partial: Partial<AnnualSheet>): AnnualSheet {
  return { ...empty(model, ctx, null), parameterStatus: calc.parameterStatus, assumptions: calc.assumptions, limitations: calc.limitations, ...partial, engineVersion: calc.engineVersion, rulesetVersion: calc.rulesetVersion };
}

export function buildAnnualSheet(model: AnnualModel, ctx: AnnualContext): AnnualSheet {
  switch (model) {
    case "390":
      return sheet390(ctx);
    case "347":
      return sheet347(ctx);
    case "190":
      return sheetWithholdings("190", ctx);
    case "180":
      return sheetWithholdings("180", ctx);
  }
}

export interface AnnualStatus {
  /** yes: te toca; maybe: puede tocarte (no se sabe con los datos); no: no consta ninguna obligación. */
  applies: "yes" | "maybe" | "no";
  /** Plazo del calendario del motor, si hay. */
  date: string | null;
}

/**
 * ¿Le toca al titular este modelo anual? Parte del calendario del motor para su perfil y lo corrige con el libro:
 *  - 190 y 180: si ha practicado retenciones, le toca aunque el perfil diga que no (la obligación nace de retener).
 *  - 347: el perfil no puede saberlo (el motor lo deja en «puede tocarte»); le toca si alguna contraparte supera el umbral con NIF válido.
 * Lo usan la lista de «Impuestos», la hoja y «marcar como presentado» (el servidor lo recalcula; el cliente no decide).
 */
export function annualStatus(model: AnnualModel, ctx: AnnualContext, sheet: AnnualSheet): AnnualStatus {
  const base = annualDeadline(ctx.profile, ctx.year, ctx.today, model);
  const rows = (id: string) => sheet.sections.find((s) => s.id === id)?.parties.length ?? 0;
  let applies: AnnualStatus["applies"] = base?.applies ?? "no";
  if (model === "347") applies = rows("ventas") + rows("compras") > 0 ? "yes" : base ? "maybe" : "no";
  if ((model === "190" || model === "180") && rows("perceptores") > 0) applies = "yes";
  return { applies, date: base?.date ?? sheet.dueDate };
}

/* ------------------------------------------------------------------ */
/* 390                                                                  */
/* ------------------------------------------------------------------ */
function sheet390(ctx: AnnualContext): AnnualSheet {
  const vat = ctx.profile.vat_regime;
  if (vat === "recargo_equivalencia" || vat === "exento") return empty("390", ctx, vat === "exento" ? "Tus actividades están exentas de IVA: no presentas el 303 ni el 390." : "Con el recargo de equivalencia no presentas el 303 ni el 390.");
  const quarters = [...ctx.summary.m303InputByQuarter.entries()]
    .sort(([a], [b]) => a - b)
    .map(([quarter, i]) => ({ quarter: quarter as 1 | 2 | 3 | 4, sales: i.sales ?? [], purchases: i.purchases ?? [], investmentBase: i.investmentBase ?? 0, investmentVat: i.investmentVat ?? 0 }));
  const calc = calculateModelo390FromQuarters({ fiscalYear: ctx.year, quarters, compensationApplied: 0 });
  const r = calc.result;
  const inYear = ctx.invoices.filter((i) => i.status === "confirmed" && i.issue_date.startsWith(String(ctx.year)) && vatRateRecognised(i));
  const issued = inYear.filter((i) => i.direction === "issued");
  const received = inYear.filter((i) => i.direction === "received" && Number(i.vat_rate) > 0 && vatDeductiblePercent(i) > 0);
  const isInvestment = (i: InvoiceRow) => isInvestmentGood(i.category, Number(i.base_cents));
  const deductible = received.filter((i) => !isInvestment(i));
  const investment = received.filter(isInvestment);
  const dedBase = (i: InvoiceRow) => portionCents(Number(i.base_cents), vatDeductiblePercent(i));
  const dedVat = (i: InvoiceRow) => portionCents(Number(i.vat_cents), vatDeductiblePercent(i));
  const vatNote = (i: InvoiceRow) => `IVA deducible ${pct(vatDeductiblePercent(i))}`;
  const issuedAt = (rate: number) => issued.filter((i) => Number(i.vat_rate) === rate);
  const receivedAt = (rate: number) => deductible.filter((i) => Number(i.vat_rate) === rate);

  const boxes: SheetBox[] = [];
  const mk = (id: string, casilla: string, concept: string, value: number, extra: Partial<SheetBox> & { refs?: ReturnType<typeof refsOf> } = {}): void => {
    const meta = BOX_390[casilla];
    const refs = extra.refs;
    boxes.push({
      id,
      casilla: meta ? casilla : "—",
      concept: meta ? meta.concept : concept,
      kind: "money",
      value,
      copy: copyText(value, "money"),
      entry: meta?.entry ?? "escribir",
      formula: meta?.formula ?? null,
      hint: extra.hint ?? meta?.hint ?? null,
      verified: meta ? meta.verified : false,
      invoiceCount: refs?.invoiceCount ?? 0,
      invoices: refs?.invoices ?? [],
    });
  };
  // IVA devengado por tipo (régimen ordinario). El número de casilla de cada par no consta en las instrucciones leídas.
  for (const g of r.outputVatByRate.filter((x) => x.rate > 0)) {
    const list = issuedAt(g.rate);
    mk(`dev-${g.rate}-base`, "—", `IVA devengado al ${g.rate} %: base imponible`, g.base, { refs: refsOf(list, (i) => i.base_cents), hint: "Casilla del régimen ordinario para este tipo: las instrucciones no indican qué número es; búscala por el tipo." });
    mk(`dev-${g.rate}-cuota`, "—", `IVA devengado al ${g.rate} %: cuota`, g.quota, { refs: refsOf(list, (i) => i.vat_cents), hint: "Suma de las cuotas de tus facturas: si la Sede la calcula distinta en céntimos, usa esta cifra." });
  }
  mk("33", "33", "", r.boxes["33"], { refs: refsOf([4, 10, 21].flatMap(issuedAt), (i) => i.base_cents) });
  mk("34", "34", "", r.boxes["34"], { refs: refsOf([4, 10, 21].flatMap(issuedAt), (i) => i.vat_cents) });
  mk("47", "47", "", r.boxes["47"]);
  // IVA deducible por tipo
  for (const g of r.inputVatByRate.filter((x) => x.rate > 0)) {
    const list = receivedAt(g.rate);
    mk(`ded-${g.rate}-base`, "—", `IVA deducible (operaciones corrientes) al ${g.rate} %: base`, g.base, { refs: refsOf(list, dedBase, vatNote, (i) => i.base_cents), hint: "Solo la parte deducible de tus gastos. Las instrucciones no indican qué casilla es de este tipo." });
    mk(`ded-${g.rate}-cuota`, "—", `IVA deducible (operaciones corrientes) al ${g.rate} %: cuota`, g.quota, { refs: refsOf(list, dedVat, vatNote, (i) => i.vat_cents) });
  }
  mk("48", "48", "", r.boxes["48"], { refs: refsOf(deductible, dedBase, vatNote, (i) => i.base_cents) });
  mk("49", "49", "", r.boxes["49"], { refs: refsOf(deductible, dedVat, vatNote, (i) => i.vat_cents) });
  if (r.boxes["50"] !== 0 || r.boxes["51"] !== 0) {
    mk("50", "50", "", r.boxes["50"], { refs: refsOf(investment, dedBase, vatNote, (i) => i.base_cents) });
    mk("51", "51", "", r.boxes["51"], { refs: refsOf(investment, dedVat, vatNote, (i) => i.vat_cents) });
  }
  mk("64", "64", "", r.boxes["64"], { refs: refsOf([...deductible, ...investment], dedVat, vatNote, (i) => i.vat_cents) });
  mk("65", "65", "", r.boxes["65"]);
  mk("84", "84", "", r.boxes["84"]);
  mk("85", "85", "", r.boxes["85"]);
  mk("86", "86", "", r.boxes["86"]);
  mk("99", "99", "", r.boxes["99"], { refs: refsOf([4, 10, 21].flatMap(issuedAt), (i) => i.base_cents) });
  mk("108", "108", "", r.boxes["108"], { refs: r.zeroRatedBase !== 0 ? refsOf(issuedAt(0), (i) => i.base_cents, () => "Al 0 %: exenta o no sujeta") : undefined });

  const warnings = [
    ...common(ctx),
    ...ctx.summary.warnings,
    ...calc.warnings,
    ...(vat === "criterio_caja" ? ["Con el criterio de caja el 390 lleva casillas propias (643 a 648 y 653) que el panel no calcula: el IVA se devenga al cobrar y se deduce al pagar, y aquí se calcula por fecha de factura."] : []),
    ...(ctx.profile.estimation_mode === "modulos" || ctx.profile.irpf_regime === "modulos" ? ["En módulos el IVA suele ir por el régimen simplificado, que no presenta el 390 si el periodo es trimestral y solo tributas en territorio común: el panel no lo calcula."] : []),
  ];
  const final = r.finalResult;
  return finish("390", ctx, calc, {
    boxes,
    result: { label: final < 0 ? "Resultado anual: a compensar" : "Resultado anual (informativo)", amount: Math.abs(final) },
    dueDate: r.dueDate,
    summary: [
      { label: "Trimestres sumados", value: `${r.quarterly.length} de 4` },
      { label: "IVA devengado", value: formatCents(Math.round(r.boxes["47"] * 100)) },
      { label: "IVA deducible", value: formatCents(Math.round(r.boxes["64"] * 100)) },
      // Resultado del régimen general de cada 303 sumado: es lo que ve el cliente en cada trimestre (no es un cuadre contra lo presentado).
      ...r.quarterly.map((q) => ({ label: `303 del ${q.quarter}T (resultado)`, value: formatCents(Math.round(q.generalRegimeResult * 100)) })),
    ],
    // Sin «cuadre»: el 390 y los 303 salen de las mismas líneas del libro, así que compararlos entre sí no demuestra nada.
    reconciliation: null,
    links: [
      { label: "Modelo 390 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_390.url },
      { label: "Instrucciones del modelo 390 (ejercicio 2025, las últimas publicadas)", url: SOURCES.AEAT_390_INSTR.url },
    ],
    warnings,
  });
}

/* ------------------------------------------------------------------ */
/* 347                                                                  */
/* ------------------------------------------------------------------ */
function invoiceMap(invoices: readonly InvoiceRow[]) {
  return new Map(invoices.map((i) => [i.id, i]));
}

function partyRefs(ids: string[], byId: Map<string, InvoiceRow>, amount: (i: InvoiceRow) => number, note?: (i: InvoiceRow) => string | null): { invoiceCount: number; invoices: SheetInvoiceRef[] } {
  const list = ids.map((id) => byId.get(id)).filter((i): i is InvoiceRow => !!i);
  return refsOf(list, amount, note);
}


function sheet347(ctx: AnnualContext): AnnualSheet {
  const byId = invoiceMap(ctx.invoices);
  const entries = ctx.invoices
    .filter((i) => i.status === "confirmed" && i.issue_date.startsWith(String(ctx.year)))
    .map((i) => ({
      id: i.id,
      side: i.direction === "issued" ? ("sales" as const) : ("purchases" as const),
      taxId: normalizedTaxId(i.counterparty_tax_id),
      taxIdStatus: taxIdState(i.counterparty_tax_id),
      name: i.counterparty_name,
      date: i.issue_date,
      totalCents: Number(i.base_cents) + Number(i.vat_cents),
      withheld: Number(i.withholding_cents) !== 0,
      rental: i.direction === "received" && i.category === "alquiler" && Number(i.withholding_cents) === 0,
    }));
  const calc = calculateModelo347FromInvoices({ fiscalYear: ctx.year, entries });
  const r = calc.result;
  const total = (i: InvoiceRow) => Number(i.base_cents) + Number(i.vat_cents);
  const quarterNote = (i: InvoiceRow) => `${Math.floor((Number(i.issue_date.slice(5, 7)) - 1) / 3) + 1}T`;
  const toParty = (p: Modelo347Party): AnnualParty => {
    const fields: PartyField[] = [
      { label: "NIF", text: p.taxId ?? "—", copy: p.taxId },
      { label: "Nombre", text: p.name, copy: p.name },
      { label: "Clave", text: p.operationKey, copy: p.operationKey },
      { label: "Importe anual (con IVA)", cents: p.annualCents, copy: money(p.annualCents) },
    ];
    return {
      key: p.key,
      name: p.name,
      taxId: p.taxId,
      taxIdState: p.taxIdStatus,
      tag: p.operationKey === "B" ? "Clave B · ventas" : "Clave A · compras",
      included: p.declarable,
      fields,
      quarters: p.quarterCents,
      quartersLabel: "Importe por trimestre (con IVA)",
      ...partyRefs(p.invoiceIds, byId, total, quarterNote),
      issues: p.issues,
    };
  };
  const sectionOf = (id: string, title: string, description: string | null, list: Modelo347Party[]): AnnualSection => ({ id, title, description, parties: list.slice(0, ctx.maxParties ?? MAX_PARTIES).map(toParty), truncated: Math.max(0, list.length - (ctx.maxParties ?? MAX_PARTIES)) });
  const declSales = r.parties.filter((p) => p.declarable && p.side === "sales");
  const declPurchases = r.parties.filter((p) => p.declarable && p.side === "purchases");
  const blocked = r.parties.filter((p) => p.overThreshold && !p.declarable);
  const near = r.parties.filter((p) => p.nearThreshold);
  const sections: AnnualSection[] = [
    sectionOf("ventas", "Clientes (clave B, ventas)", "Clientes a los que has facturado más de 3.005,06 € en el año, IVA incluido.", declSales),
    sectionOf("compras", "Proveedores (clave A, compras)", "Proveedores que te han facturado más de 3.005,06 € en el año, IVA incluido.", declPurchases),
    ...(blocked.length > 0 ? [sectionOf("pendientes", "Superan el umbral y no se pueden declarar todavía", "Corrige el NIF para incluirlos.", blocked)] : []),
    ...(near.length > 0 ? [sectionOf("cerca", "Cerca del umbral (no se declaran)", "Entre el 90 % y el 100 % de 3.005,06 €: no entran ahora, pero una factura más o un abono lo cambiaría.", near)] : []),
  ];
  const below = r.parties.length - declSales.length - declPurchases.length - blocked.length - near.length;
  const warnings = [
    ...common(ctx),
    ...calc.warnings,
    ...(ctx.profile.estimation_mode === "modulos" || ctx.profile.irpf_regime === "modulos" ? ["Tributas en módulos: si además estás en IVA simplificado, agricultura o recargo de equivalencia, no presentas el 347 salvo por las operaciones con factura emitida (art. 32.b del RGAT)."] : []),
    ...(ctx.profile.vat_regime === "criterio_caja" ? ["Con el criterio de caja el 347 se calcula con otro criterio de devengo y lleva las operaciones en una sección propia: el panel no lo calcula."] : []),
  ];
  return finish("347", ctx, calc, {
    sections,
    dueDate: r.dueDate,
    summary: [
      { label: "Clientes a declarar", value: String(declSales.length) },
      { label: "Proveedores a declarar", value: String(declPurchases.length) },
      { label: "Pendientes de NIF", value: String(blocked.length) },
      { label: "Por debajo del umbral", value: String(Math.max(0, below)) },
    ],
    links: [
      { label: "Modelo 347 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_347.url },
      { label: "Arts. 31 a 35 del Reglamento general de gestión (BOE)", url: SOURCES.RGAT.url },
    ],
    warnings,
  });
}

/* ------------------------------------------------------------------ */
/* 190 y 180                                                            */
/* ------------------------------------------------------------------ */
function sheetWithholdings(model: "190" | "180", ctx: AnnualContext): AnnualSheet {
  const quarterly = model === "190" ? ("111" as const) : ("115" as const);
  const byId = invoiceMap(ctx.invoices);
  const entries: Parameters<typeof calculateAnnualWithholdings>[0]["entries"] = [];
  const perQuarter: { quarter: 1 | 2 | 3 | 4; boxCents: number }[] = [];
  let unpaidExcluded = 0;
  let withoutPaymentDate = 0;
  let datedElsewhere = false;
  for (const quarter of [1, 2, 3, 4] as const) {
    const w = withholdingQuarter(quarterly, ctx.invoices, ctx.year, quarter);
    unpaidExcluded = w.unpaidExcluded;
    withoutPaymentDate += w.withoutPaymentDate;
    perQuarter.push({ quarter, boxCents: Math.round((w.calc.result.boxes[model === "190" ? "09" : "03"] ?? 0) * 100) });
    for (const i of w.list) {
      if (withholdingDate(i) !== i.issue_date) datedElsewhere = true;
      entries.push({ id: i.id, taxId: normalizedTaxId(i.counterparty_tax_id), taxIdStatus: taxIdState(i.counterparty_tax_id), name: i.counterparty_name, quarter, baseCents: Number(i.base_cents), withheldCents: Number(i.withholding_cents), rate: Number(i.withholding_rate ?? 0) });
    }
  }
  const applies = model === "190" ? ctx.profile.has_employees : ctx.profile.rents_premises;
  if (!applies && entries.length === 0 && unpaidExcluded === 0) {
    return empty(model, ctx, model === "190" ? `Con los datos de tu perfil no pagas a profesionales ni a trabajadores con retención y no hay facturas con retención pagadas en ${ctx.year}: no te toca el 190.` : `Con los datos de tu perfil no alquilas un local con retención y no hay facturas de alquiler con retención pagadas en ${ctx.year}: no te toca el 180.`);
  }
  const calc = calculateAnnualWithholdings({ model, fiscalYear: ctx.year, entries });
  const r = calc.result;
  // El perfil dice que no, pero hay retenciones practicadas: la obligación nace de haber retenido, no del perfil.
  const profileMismatch = !applies && r.payees.length > 0;
  const rateNote = (i: InvoiceRow) => `Retención ${formatCents(Number(i.withholding_cents))} (${pct(Number(i.withholding_rate ?? 0))}) · ${i.payment_date ? `pagada el ${i.payment_date.split("-").reverse().join("/")}` : "sin fecha de pago: fecha de la factura"}`;
  const toParty = (p: AnnualWithholdingPayee): AnnualParty => {
    const base: PartyField[] = [
      { label: "NIF", text: p.taxId ?? "—", copy: p.taxId },
      { label: "Nombre", text: p.name, copy: p.name },
    ];
    const fields: PartyField[] =
      model === "190"
        ? [...base, { label: "Clave", text: p.clave ?? "G", copy: p.clave ?? "G" }, { label: "Subclave", text: p.subclave ? (p.subclave === "03" ? "03 (revisar)" : p.subclave) : "revisar", copy: p.subclave }, { label: "Percepciones íntegras (sin IVA)", cents: p.baseCents, copy: money(p.baseCents) }, { label: "Retenciones", cents: p.withheldCents, copy: money(p.withheldCents) }]
        : [...base, { label: "Modalidad", text: "1 · dineraria", copy: "1" }, { label: "Base de la retención (sin IVA)", cents: p.baseCents, copy: money(p.baseCents) }, { label: "Retenciones", cents: p.withheldCents, copy: money(p.withheldCents) }];
    return {
      key: p.key,
      name: p.name,
      taxId: p.taxId,
      taxIdState: p.taxIdStatus,
      tag: model === "190" ? `Clave G${p.subclave ? ` · subclave ${p.subclave}` : ""}` : "Modalidad 1",
      included: p.taxIdStatus === "valid",
      fields,
      quarters: p.quarterWithheldCents,
      quartersLabel: "Retención por trimestre",
      ...partyRefs(p.invoiceIds, byId, (i) => Number(i.base_cents), rateNote),
      issues: p.issues,
    };
  };
  const sections: AnnualSection[] = [
    {
      id: "perceptores",
      title: model === "190" ? "Perceptores (profesionales)" : "Arrendadores",
      description: model === "190" ? "Un registro por perceptor y subclave, con lo que has retenido en el año." : "Un registro por arrendador, con lo que has retenido en el año.",
      parties: r.payees.slice(0, ctx.maxParties ?? MAX_PARTIES).map(toParty),
      truncated: Math.max(0, r.payees.length - (ctx.maxParties ?? MAX_PARTIES)),
    },
  ];
  const reconciliation = perQuarter.map((q) => ({ quarter: q.quarter, quarterly: q.boxCents / 100, annual: r.totals.quarterly[q.quarter - 1].withheldCents / 100 }));
  const mismatch = reconciliation.filter((q) => Math.abs(q.quarterly - q.annual) > 0.004);
  const warnings = [
    ...common(ctx),
    ...calc.warnings,
    ...(profileMismatch ? [`Tu perfil indica que ${model === "190" ? "no pagas a trabajadores ni a profesionales con retención" : "no alquilas un local con retención"}, pero has practicado retenciones en ${ctx.year}: el modelo ${model} sí te toca. Actualiza tu perfil para que los avisos y los plazos lo reflejen.`] : []),
    ...(model === "190" && ctx.profile.has_employees ? ["Pagas nóminas: la clave A (rendimientos del trabajo) no sale de facturas, la da tu programa de nóminas. Añádela a mano."] : []),
    ...(unpaidExcluded > 0 ? [`${unpaidExcluded === 1 ? "1 factura con retención está" : `${unpaidExcluded} facturas con retención están`} marcada${unpaidExcluded === 1 ? "" : "s"} como pendiente${unpaidExcluded === 1 ? "" : "s"} de pago y sin fecha de pago: no se cuenta${unpaidExcluded === 1 ? "" : "n"} en ningún trimestre hasta que la pagues.`] : []),
    ...(withoutPaymentDate > 0 ? [`${withoutPaymentDate === 1 ? "1 factura no tiene" : `${withoutPaymentDate} facturas no tienen`} fecha de pago: se ha usado la de la factura para asignarla al trimestre, igual que en tu ${quarterly}.`] : []),
    ...(mismatch.length > 0 ? [`La retención de ${mismatch.map((m) => `${m.quarter}T`).join(", ")} no coincide con la de tu ${quarterly} de ese trimestre (los abonos que dejan la suma por debajo de cero se acotan a cero en el ${quarterly}): revisa las facturas con retención.`] : []),
    ...(r.payees.length === 0 ? [`Ninguna factura con retención ${model === "190" ? "a profesionales" : "de alquiler"} se pagó en ${ctx.year}.`] : []),
  ];
  return finish(model, ctx, calc, {
    sections,
    dueDate: r.dueDate,
    summary: [
      { label: model === "190" ? "Perceptores" : "Arrendadores", value: String(r.totals.payees) },
      { label: "Percepciones (sin IVA)", value: formatCents(r.totals.baseCents) },
      { label: "Retenciones", value: formatCents(r.totals.withheldCents) },
    ],
    reconciliation,
    assumptions: [...calc.assumptions, WITHHOLDING_PERIOD_ASSUMPTION, ...(datedElsewhere ? ["Alguna factura se ha asignado a un trimestre distinto del de su fecha por su fecha de pago."] : [])],
    links: [model === "190" ? { label: "Diseño de registro del modelo 190 (claves y subclaves)", url: SOURCES.AEAT_190_DR.url } : { label: "Diseño de registro del modelo 180", url: SOURCES.AEAT_180_DR.url }],
    warnings,
  });
}

