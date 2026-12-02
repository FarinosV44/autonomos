import "server-only";
import { SOURCES, WITHHOLDING_PERIOD_ASSUMPTION, isInvestmentGood, ledgerQuarterOf, portionCents, type CalculationResult, type FiscalYear } from "@cuadra/tax-engine";
import { deductiblePercent, vatDeductiblePercent } from "@/lib/ledger-entry";
import { BOX_CONCEPTS, MODEL_TITLE, SHEET_STEPS, copyText, type Sheet, type SheetBox, type SheetInvoiceRef, type SheetModel } from "@/lib/presentation-sheet";
import { vatRateRecognised } from "@/lib/vat-rates";
import { withholdingDate, withholdingQuarter } from "@/lib/withholdings";
import type { InvoiceRow, ProfileRow, summarize } from "./account";

/**
 * Hoja de presentación: junta las cifras del motor fiscal (casillas de cada modelo) con las facturas que las explican.
 * Aquí NO se calcula ningún importe fiscal: las casillas vienen de `calculateModelo*` (303, 130 y los 111 y 115 a partir
 * de facturas) y de `summarizeWithholdingInvoices`; este módulo solo elige qué facturas pertenecen a cada casilla y
 * enseña el importe que cada una aporta con la MISMA función del motor que usa el libro (`portionCents`), de modo que la
 * suma del desplegable coincide con la casilla.
 */

type Summary = ReturnType<typeof summarize>;
export interface SheetContext {
  profile: Pick<ProfileRow, "irpf_regime" | "has_employees" | "rents_premises">;
  invoices: readonly InvoiceRow[];
  year: FiscalYear;
  quarter: 1 | 2 | 3 | 4;
  summary: Summary;
}

/** Facturas que se listan por casilla (el recuento total se indica aparte). */
export const MAX_REFS = 100;

const invoiceNumber = (i: InvoiceRow) => (i.number ? `${i.series ? `${i.series} · ` : ""}${i.number}` : null);

/** `amount` es el importe que la factura aporta a la casilla; `full` (opcional), el de la factura entera si es distinto. */
export function refsOf(list: readonly InvoiceRow[], amount: (i: InvoiceRow) => number, note?: (i: InvoiceRow) => string | null, full?: (i: InvoiceRow) => number) {
  const sorted = [...list].sort((a, b) => a.issue_date.localeCompare(b.issue_date) || a.id.localeCompare(b.id));
  const invoices: SheetInvoiceRef[] = sorted.slice(0, MAX_REFS).map((i) => ({
    id: i.id,
    date: i.issue_date,
    who: i.counterparty_name ?? "Sin nombre",
    number: invoiceNumber(i),
    amountCents: Number(amount(i)),
    fullAmountCents: full ? Number(full(i)) : null,
    note: note?.(i) ?? null,
  }));
  return { invoiceCount: sorted.length, invoices };
}

/** Suma las amortizaciones de bienes a las facturas que alimentan una casilla de gastos. */
function withAmortization(refs: { invoiceCount: number; invoices: SheetInvoiceRef[] }, amort: SheetInvoiceRef[]) {
  if (amort.length === 0) return refs;
  return { invoiceCount: refs.invoiceCount + amort.length, invoices: [...refs.invoices, ...amort] };
}

const pct = (n: number) => `${Number(n).toLocaleString("es-ES")} %`;
/** Matiz de un gasto: porcentaje de IRPF y, si es distinto, el de IVA. */
const sharedNote = (i: InvoiceRow) => {
  const irpf = deductiblePercent(i);
  const iva = vatDeductiblePercent(i);
  return irpf === iva ? `Deducible ${pct(irpf)}` : `IRPF ${pct(irpf)} · IVA ${pct(iva)}`;
};
const vatNote = (i: InvoiceRow) => `IVA deducible ${pct(vatDeductiblePercent(i))}`;

function box(model: SheetModel, casilla: string, value: number, extra: { invoiceCount?: number; invoices?: SheetInvoiceRef[] } = {}): SheetBox {
  const meta = BOX_CONCEPTS[model][casilla];
  const kind = meta.kind ?? "money";
  return {
    casilla,
    concept: meta.concept,
    kind,
    value,
    copy: copyText(value, kind),
    entry: meta.entry,
    formula: meta.formula ?? null,
    hint: meta.hint ?? null,
    invoiceCount: extra.invoiceCount ?? 0,
    invoices: extra.invoices ?? [],
  };
}

const emptySheet = (model: SheetModel, ctx: SheetContext, notApplicable: string | null): Sheet => ({
  model,
  title: MODEL_TITLE[model],
  year: ctx.year,
  quarter: ctx.quarter,
  result: null,
  dueDate: null,
  boxes: [],
  warnings: [],
  assumptions: [],
  steps: SHEET_STEPS[model],
  links: [],
  notApplicable,
  engineVersion: "",
  rulesetVersion: "",
});

function finish(model: SheetModel, ctx: SheetContext, calc: Pick<CalculationResult<unknown>, "engineVersion" | "rulesetVersion" | "warnings">, partial: Pick<Sheet, "boxes" | "result" | "dueDate" | "links" | "warnings"> & Partial<Pick<Sheet, "assumptions">>): Sheet {
  return { ...emptySheet(model, ctx, null), ...partial, engineVersion: calc.engineVersion, rulesetVersion: calc.rulesetVersion };
}

export function buildSheet(model: SheetModel, ctx: SheetContext): Sheet {
  switch (model) {
    case "303":
      return sheet303(ctx);
    case "130":
      return sheet130(ctx);
    case "111":
      return sheetWithholdings("111", ctx);
    case "115":
      return sheetWithholdings("115", ctx);
  }
}

/* ------------------------------------------------------------------ */
/* 303                                                                  */
/* ------------------------------------------------------------------ */
function sheet303(ctx: SheetContext): Sheet {
  const { year, quarter: q, summary } = ctx;
  const calc = summary.m303ByQuarter.get(q);
  if (!calc) return emptySheet("303", ctx, "Este trimestre todavía no ha empezado: no hay nada que presentar.");
  const inQuarter = ctx.invoices.filter((i) => i.status === "confirmed" && i.issue_date.startsWith(String(year)) && ledgerQuarterOf(i.issue_date) === q && vatRateRecognised(i));
  const issued = (rate: number) => inQuarter.filter((i) => i.direction === "issued" && Number(i.vat_rate) === rate);
  const isInvestment = (i: InvoiceRow) => isInvestmentGood(i.category, Number(i.base_cents));
  const received = inQuarter.filter((i) => i.direction === "received" && Number(i.vat_rate) > 0 && vatDeductiblePercent(i) > 0);
  const deductible = received.filter((i) => !isInvestment(i));
  const investment = received.filter(isInvestment);
  // Importe deducible de cada factura: el mismo redondeo por asiento que el libro registro.
  const dedBase = (i: InvoiceRow) => portionCents(Number(i.base_cents), vatDeductiblePercent(i));
  const dedVat = (i: InvoiceRow) => portionCents(Number(i.vat_cents), vatDeductiblePercent(i));
  const b = calc.result.boxes;
  const boxes: SheetBox[] = [];
  for (const [rate, base, tipo, quota] of [[4, "01", "02", "03"], [10, "04", "05", "06"], [21, "07", "08", "09"]] as const) {
    const list = issued(rate);
    if (list.length === 0 && b[base] === 0 && b[quota] === 0) continue;
    boxes.push(box("303", base, b[base], refsOf(list, (i) => i.base_cents)));
    boxes.push(box("303", tipo, b[tipo]));
    boxes.push(box("303", quota, b[quota], refsOf(list, (i) => i.vat_cents)));
  }
  boxes.push(box("303", "27", b["27"], refsOf([4, 10, 21].flatMap(issued), (i) => i.vat_cents)));
  boxes.push(box("303", "28", b["28"], refsOf(deductible, dedBase, vatNote, (i) => i.base_cents)));
  boxes.push(box("303", "29", b["29"], refsOf(deductible, dedVat, vatNote, (i) => i.vat_cents)));
  if (b["30"] !== 0 || b["31"] !== 0) {
    boxes.push(box("303", "30", b["30"], refsOf(investment, dedBase, vatNote, (i) => i.base_cents)));
    boxes.push(box("303", "31", b["31"], refsOf(investment, dedVat, vatNote, (i) => i.vat_cents)));
  }
  boxes.push(box("303", "45", b["45"], refsOf([...deductible, ...investment], dedVat, vatNote, (i) => i.vat_cents)));
  for (const c of ["46", "64", "65", "66"]) boxes.push(box("303", c, b[c]));
  if (b["78"] !== 0) boxes.push(box("303", "78", b["78"]));
  boxes.push(box("303", "69", b["69"]), box("303", "71", b["71"]));
  const final = calc.result.finalResult;
  return finish("303", ctx, calc, {
    boxes,
    result: { label: final < 0 ? "A compensar" : "A ingresar", amount: Math.abs(final) },
    dueDate: calc.result.dueDate,
    links: [
      { label: "Modelo 303 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_303.url },
      { label: "Instrucciones del modelo 303 (2026)", url: "https://sede.agenciatributaria.gob.es/Sede/todas-gestiones/impuestos-tasas/iva/modelo-303-iva-autoliquidacion_/instrucciones-2026.html" },
    ],
    warnings: [
      ...summary.warnings,
      ...calc.warnings,
      "Si arrastras cuotas a compensar de trimestres anteriores (casillas 110, 78 y 87), añádelas a mano: el panel no las conoce.",
      ...(q === summary.quarter ? ["El trimestre aún no ha terminado: las cifras cambiarán con las facturas que falten."] : []),
    ],
    assumptions: [
      "Los gastos «por revisar» no deducen IVA hasta que los confirmes.",
      "Un equipo de más de 3.005,06 € de base se trata como bien de inversión (casillas 30 y 31); la regularización de años posteriores no se calcula.",
    ],
  });
}

/* ------------------------------------------------------------------ */
/* 130                                                                  */
/* ------------------------------------------------------------------ */
function sheet130(ctx: SheetContext): Sheet {
  const { year, quarter: q, summary, profile } = ctx;
  const regime = profile.irpf_regime ?? "directa";
  if (regime !== "directa") return emptySheet("130", ctx, regime === "modulos" ? "Estás en módulos: el pago fraccionado es el modelo 131, no el 130." : "Tu perfil no presenta el modelo 130 (exento por retenciones).");
  const calc = summary.m130ByQuarter.get(q);
  if (!calc) return emptySheet("130", ctx, "Este trimestre todavía no ha empezado: no hay nada que presentar.");
  const ytd = ctx.invoices.filter((i) => i.status === "confirmed" && i.issue_date.startsWith(String(year)) && ledgerQuarterOf(i.issue_date) <= q);
  const issued = ytd.filter((i) => i.direction === "issued");
  // Una factura vinculada a un bien ya no es gasto corriente: su amortización la sustituye (casilla 02).
  const linked = summary.amortization.linkedInvoiceIds;
  const deductible = ytd.filter((i) => i.direction === "received" && deductiblePercent(i) > 0 && !linked.has(i.id));
  const amortRefs: SheetInvoiceRef[] = (summary.amortization.calc?.result.assets ?? [])
    .filter((a) => a.quarterCumulativeDeductibleCents[q - 1] > 0)
    .map((a) => ({ id: a.id, date: a.inServiceDate, who: a.name || "Bien amortizable", number: "Amortización", amountCents: a.quarterCumulativeDeductibleCents[q - 1], fullAmountCents: null, note: a.method === "free" ? "Libertad de amortización" : `Amortización al ${a.coefficientPercent.toLocaleString("es-ES")} %${a.businessUsePercent < 100 ? ` · afecto ${pct(a.businessUsePercent)}` : ""}`, href: "/app/informes/amortizaciones/" }));
  const b = calc.result.boxes;
  const boxes: SheetBox[] = [
    box("130", "01", b["01"], refsOf(issued, (i) => i.base_cents)),
    box("130", "02", b["02"], withAmortization(refsOf(deductible, (i) => portionCents(Number(i.base_cents), deductiblePercent(i)), (i) => `Deducible ${pct(deductiblePercent(i))}`, (i) => i.base_cents), amortRefs)),
    box("130", "03", b["03"]),
    box("130", "04", b["04"]),
    box("130", "05", b["05"]),
    box("130", "06", b["06"], refsOf(issued.filter((i) => Number(i.withholding_cents) !== 0), (i) => i.withholding_cents, (i) => `Retención ${Number(i.withholding_rate ?? 0).toLocaleString("es-ES")} %`)),
    box("130", "07", b["07"]),
    box("130", "12", b["12"]),
    ...(b["13"] !== 0 ? [box("130", "13", b["13"])] : []),
    box("130", "14", b["14"]),
    ...(b["15"] !== 0 ? [box("130", "15", b["15"])] : []),
    box("130", "17", b["17"]),
    box("130", "19", b["19"]),
  ];
  const equipos = ytd.filter((i) => i.direction === "received" && i.category === "equipos" && deductiblePercent(i) > 0 && Number(i.base_cents) > 30_000 && !linked.has(i.id)).length;
  return finish("130", ctx, calc, {
    boxes,
    result: { label: "A ingresar", amount: calc.result.amountToPay },
    dueDate: calc.result.dueDate,
    links: [{ label: "Modelo 130 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_130.url }],
    warnings: [
      ...summary.warnings,
      ...calc.warnings,
      "Las cifras son acumuladas desde el 1 de enero hasta el final del trimestre.",
      ...(equipos > 0 ? [`${equipos === 1 ? "Un equipo de más de 300 €" : `${equipos} equipos de más de 300 €`} están contados enteros como gasto: se deducen por amortización, no de golpe. Revisa su deducibilidad.`] : []),
      ...(q === summary.quarter ? ["El trimestre aún no ha terminado: las cifras cambiarán con las facturas que falten."] : []),
    ],
    assumptions: [
      "En el IRPF solo cuenta la parte deducible de cada gasto (el IVA deducible puede ser distinto: un vehículo de uso mixto no deduce IRPF pero sí el 50 % del IVA).",
      ...(amortRefs.length > 0 ? ["La casilla 02 incluye la amortización de tus bienes (Informes → Amortizaciones), acumulada hasta el cierre del trimestre; la factura de compra de cada bien no se cuenta como gasto corriente."] : []),
    ],
  });
}

/* ------------------------------------------------------------------ */
/* 111 y 115                                                            */
/* ------------------------------------------------------------------ */
function sheetWithholdings(model: "111" | "115", ctx: SheetContext): Sheet {
  const { quarter: q, profile } = ctx;
  if (q > ctx.summary.quarter) return emptySheet(model, ctx, "Este trimestre todavía no ha empezado: no hay nada que presentar.");
  const w = withholdingQuarter(model, ctx.invoices, ctx.year, q);
  const { list, calc } = w;
  const refs = (amount: (i: InvoiceRow) => number, note?: (i: InvoiceRow) => string | null) => refsOf(list, amount, note);
  const rateNote = (i: InvoiceRow) => `Retención ${Number(i.withholding_rate ?? 0).toLocaleString("es-ES")} %`;
  const dateNote = (i: InvoiceRow) => (i.payment_date ? `Pagada el ${i.payment_date.split("-").reverse().join("/")}` : "Sin fecha de pago: se usa la de la factura");
  const warnings: string[] = [];
  let boxes: SheetBox[];
  if (model === "111") {
    const b = calc.result.boxes;
    boxes = [
      ...(profile.has_employees ? [box("111", "01", b["01"]), box("111", "02", b["02"]), box("111", "03", b["03"])] : []),
      box("111", "07", b["07"], refs((i) => i.base_cents, (i) => i.counterparty_tax_id ?? null)),
      box("111", "08", b["08"], refs((i) => i.base_cents, dateNote)),
      box("111", "09", b["09"], refs((i) => i.withholding_cents, rateNote)),
      box("111", "28", b["28"]),
      box("111", "30", b["30"]),
    ];
    if (profile.has_employees) warnings.push("Pagas nóminas: las casillas 01 a 03 no salen de facturas, las da tu programa de nóminas. Aquí están a cero: añade lo que corresponda a mano.");
    if (list.length === 0) warnings.push("Ninguna factura recibida con retención a profesionales se pagó este trimestre. Si has pagado a un profesional con retención, abre la factura y marca la retención y el modelo 111, y su fecha de pago.");
  } else {
    const b = calc.result.boxes;
    boxes = [
      box("115", "01", b["01"], refs((i) => i.base_cents, (i) => i.counterparty_tax_id ?? null)),
      box("115", "02", b["02"], refs((i) => i.base_cents, dateNote)),
      box("115", "03", b["03"], refs((i) => i.withholding_cents, rateNote)),
      box("115", "05", b["05"]),
    ];
    if (list.length === 0 && profile.rents_premises) warnings.push("Has indicado que alquilas un local, pero ninguna factura recibida con retención de alquiler se pagó este trimestre. Si pagas alquiler con retención del 19 %, abre la factura y marca la retención y el modelo 115, y su fecha de pago.");
  }
  if (w.unpaidExcluded > 0) warnings.push(`${w.unpaidExcluded === 1 ? "1 factura con retención está" : `${w.unpaidExcluded} facturas con retención están`} marcada${w.unpaidExcluded === 1 ? "" : "s"} como pendiente${w.unpaidExcluded === 1 ? "" : "s"} de pago y sin fecha de pago: no se cuenta${w.unpaidExcluded === 1 ? "" : "n"} en ningún trimestre hasta que la pagues.`);
  if (w.negative) warnings.push("Hay abonos que dejan la suma por debajo de cero: se ha acotado a cero. Revisa las facturas con retención.");
  return finish(model, ctx, calc, {
    boxes,
    result: { label: "A ingresar", amount: calc.result.amountToPay },
    dueDate: calc.result.dueDate,
    links: [model === "111" ? { label: "Instrucciones del modelo 111 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_111.url } : { label: "Modelo 115 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_115.url }],
    warnings: [...calc.warnings, ...warnings, ...(q === ctx.summary.quarter ? ["El trimestre aún no ha terminado: las cifras cambiarán con las facturas que falten."] : [])],
    assumptions: [WITHHOLDING_PERIOD_ASSUMPTION, ...(list.some((i) => withholdingDate(i) !== i.issue_date) ? ["Alguna factura se ha asignado a un trimestre distinto del de su fecha por su fecha de pago."] : [])],
  });
}
