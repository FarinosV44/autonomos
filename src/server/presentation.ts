import "server-only";
import {
  SOURCES,
  calculateModelo111FromInvoices,
  calculateModelo115FromInvoices,
  ledgerQuarterOf,
  summarizeWithholdingInvoices,
  type CalculationResult,
} from "@cuadra/tax-engine";
import { deductiblePercent } from "@/lib/ledger-entry";
import { BOX_CONCEPTS, MODEL_TITLE, SHEET_STEPS, copyText, type Sheet, type SheetBox, type SheetInvoiceRef, type SheetModel } from "@/lib/presentation-sheet";
import { vatRateRecognised } from "@/lib/vat-rates";
import type { InvoiceRow, ProfileRow, summarize } from "./account";

/**
 * Hoja de presentación: junta las cifras del motor fiscal (casillas de cada modelo) con las facturas que las explican.
 * Aquí NO se calcula ningún importe fiscal: las casillas vienen de `calculateModelo*` (303, 130 y los 111 y 115 a partir
 * de facturas) y de `summarizeWithholdingInvoices`; este módulo solo elige qué facturas pertenecen a cada casilla.
 */

type Summary = ReturnType<typeof summarize>;
export interface SheetContext {
  profile: Pick<ProfileRow, "irpf_regime" | "has_employees" | "rents_premises">;
  invoices: readonly InvoiceRow[];
  year: 2025 | 2026;
  quarter: 1 | 2 | 3 | 4;
  summary: Summary;
}

/** Facturas que se listan por casilla (el recuento total se indica aparte). */
export const MAX_REFS = 100;

const invoiceNumber = (i: InvoiceRow) => (i.number ? `${i.series ? `${i.series} · ` : ""}${i.number}` : null);

function refsOf(list: readonly InvoiceRow[], amount: (i: InvoiceRow) => number, note?: (i: InvoiceRow) => string | null) {
  const sorted = [...list].sort((a, b) => a.issue_date.localeCompare(b.issue_date) || a.id.localeCompare(b.id));
  const invoices: SheetInvoiceRef[] = sorted.slice(0, MAX_REFS).map((i) => ({
    id: i.id,
    date: i.issue_date,
    who: i.counterparty_name ?? "Sin nombre",
    number: invoiceNumber(i),
    amountCents: Number(amount(i)),
    note: note?.(i) ?? null,
  }));
  return { invoiceCount: sorted.length, invoices };
}

const sharedNote = (i: InvoiceRow) => (i.direction === "received" ? `Deducible ${Number(deductiblePercent(i)).toLocaleString("es-ES")} %` : null);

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
  steps: SHEET_STEPS[model],
  links: [],
  notApplicable,
  engineVersion: "",
  rulesetVersion: "",
});

function finish(model: SheetModel, ctx: SheetContext, calc: Pick<CalculationResult<unknown>, "engineVersion" | "rulesetVersion" | "warnings">, partial: Pick<Sheet, "boxes" | "result" | "dueDate" | "links" | "warnings">): Sheet {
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
  const deductible = inQuarter.filter((i) => i.direction === "received" && Number(i.vat_rate) > 0 && deductiblePercent(i) > 0);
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
  boxes.push(box("303", "28", b["28"], refsOf(deductible, (i) => i.base_cents, sharedNote)));
  boxes.push(box("303", "29", b["29"], refsOf(deductible, (i) => i.vat_cents, sharedNote)));
  if (b["31"] !== 0) boxes.push(box("303", "31", b["31"]));
  boxes.push(box("303", "45", b["45"], refsOf(deductible, (i) => i.vat_cents, sharedNote)));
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
      "Si arrastras cuotas a compensar de trimestres anteriores (casillas 110 y 78), añádelas a mano: el panel no las conoce.",
      ...(q === summary.quarter ? ["El trimestre aún no ha terminado: las cifras cambiarán con las facturas que falten."] : []),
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
  const deductible = ytd.filter((i) => i.direction === "received" && deductiblePercent(i) > 0);
  const b = calc.result.boxes;
  const boxes: SheetBox[] = [
    box("130", "01", b["01"], refsOf(issued, (i) => i.base_cents)),
    box("130", "02", b["02"], refsOf(deductible, (i) => i.base_cents, sharedNote)),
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
  return finish("130", ctx, calc, {
    boxes,
    result: { label: "A ingresar", amount: calc.result.amountToPay },
    dueDate: calc.result.dueDate,
    links: [{ label: "Modelo 130 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_130.url }],
    warnings: [
      ...summary.warnings,
      ...calc.warnings,
      "Las cifras son acumuladas desde el 1 de enero hasta el final del trimestre.",
      ...(q === summary.quarter ? ["El trimestre aún no ha terminado: las cifras cambiarán con las facturas que falten."] : []),
    ],
  });
}

/* ------------------------------------------------------------------ */
/* 111 y 115                                                            */
/* ------------------------------------------------------------------ */
function sheetWithholdings(model: "111" | "115", ctx: SheetContext): Sheet {
  const { year, quarter: q, profile } = ctx;
  if (q > ctx.summary.quarter) return emptySheet(model, ctx, "Este trimestre todavía no ha empezado: no hay nada que presentar.");
  const kind = model === "111" ? "profesional" : "alquiler";
  const list = ctx.invoices.filter(
    (i) => i.status === "confirmed" && i.direction === "received" && i.withholding_kind === kind && Number(i.withholding_cents) !== 0 && i.issue_date.startsWith(String(year)) && ledgerQuarterOf(i.issue_date) === q,
  );
  const totals = summarizeWithholdingInvoices(
    list.map((i) => ({ id: i.id, taxId: i.counterparty_tax_id ?? null, name: i.counterparty_name ?? null, baseCents: Number(i.base_cents), withheldCents: Number(i.withholding_cents), rate: Number(i.withholding_rate ?? 0) })),
  );
  // Un abono puede dejar la suma por debajo de cero: el modelo no admite importes negativos, así que se acota (y se avisa).
  const base = Math.max(0, totals.baseEur);
  const withheld = Math.min(base, Math.max(0, totals.withheldEur));
  const negative = totals.baseCents < 0 || totals.withheldCents < 0;
  const refs = (amount: (i: InvoiceRow) => number, note?: (i: InvoiceRow) => string | null) => refsOf(list, amount, note);
  const rateNote = (i: InvoiceRow) => `Retención ${Number(i.withholding_rate ?? 0).toLocaleString("es-ES")} %`;
  const warnings: string[] = [];
  let boxes: SheetBox[];
  let calc: CalculationResult<{ amountToPay: number; dueDate: string }>;
  if (model === "111") {
    const r = calculateModelo111FromInvoices({ fiscalYear: year, quarter: q, professionalsCount: totals.payees, professionalsPaid: base, professionalsWithheld: withheld, ratesSeen: totals.ratesSeen });
    calc = r;
    const b = r.result.boxes;
    boxes = [
      ...(profile.has_employees ? [box("111", "01", b["01"]), box("111", "02", b["02"]), box("111", "03", b["03"])] : []),
      box("111", "07", b["07"], refs((i) => i.base_cents, (i) => i.counterparty_tax_id ?? null)),
      box("111", "08", b["08"], refs((i) => i.base_cents)),
      box("111", "09", b["09"], refs((i) => i.withholding_cents, rateNote)),
      box("111", "28", b["28"]),
      box("111", "30", b["30"]),
    ];
    if (profile.has_employees) warnings.push("Pagas nóminas: las casillas 01 a 03 no salen de facturas, las da tu programa de nóminas. Aquí están a cero: añade lo que corresponda a mano.");
    if (list.length === 0) warnings.push("Ninguna factura recibida de este trimestre lleva retención a profesionales. Si has pagado a un profesional con retención, abre la factura y marca la retención y el modelo 111.");
  } else {
    const r = calculateModelo115FromInvoices({ fiscalYear: year, quarter: q, landlords: totals.payees, rentBase: base, withheld, ratesSeen: totals.ratesSeen });
    calc = r;
    const b = r.result.boxes;
    boxes = [
      box("115", "01", b["01"], refs((i) => i.base_cents, (i) => i.counterparty_tax_id ?? null)),
      box("115", "02", b["02"], refs((i) => i.base_cents)),
      box("115", "03", b["03"], refs((i) => i.withholding_cents, rateNote)),
      box("115", "05", b["05"]),
    ];
    if (list.length === 0 && profile.rents_premises) warnings.push("Has indicado que alquilas un local, pero ninguna factura recibida de este trimestre lleva retención de alquiler. Si pagas alquiler con retención del 19 %, abre la factura y marca la retención y el modelo 115.");
  }
  if (negative) warnings.push("Hay abonos que dejan la suma por debajo de cero: se ha acotado a cero. Revisa las facturas con retención.");
  return finish(model, ctx, calc, {
    boxes,
    result: { label: "A ingresar", amount: calc.result.amountToPay },
    dueDate: calc.result.dueDate,
    links: [model === "111" ? { label: "Instrucciones del modelo 111 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_111.url } : { label: "Modelo 115 en la Sede electrónica de la AEAT", url: SOURCES.AEAT_115.url }],
    warnings: [...calc.warnings, ...warnings, ...(q === ctx.summary.quarter ? ["El trimestre aún no ha terminado: las cifras cambiarán con las facturas que falten."] : [])],
  });
}

