import { beforeEach, describe, expect, it, vi } from "vitest";
import { amortizationForAccount, amortizationModeOf, assetValuesToRow, normaliseAssetRow, parseAssetForm, toEngineAsset, type FixedAssetRow } from "@/lib/fixed-assets";
import { AMORTIZATION_HEADERS, CATEGORY_HEADERS, CLIENT_HEADERS, amortizationCsv, buildCategoryReport, buildClientReport, categoryReportCsv, clientReportCsv } from "@/lib/report-groups";
import { loadFixedAssets, summarize, type InvoiceRow, type ProfileRow } from "@/server/account";

/**
 * Bienes amortizables (#28), capa del servidor: entrada de la amortización en el 130 y en la renta sin contarla dos veces,
 * carga de bienes, formulario e informes por cliente y por categoría. El cálculo de cada bien está en
 * tests/unit/tax-engine-amortizacion.test.ts (importes calculados a mano); aquí se reutilizan sus cifras:
 * portátil de 1.500 € puesto en marcha el 15/03/2026 → acumulado por trimestre 18,16 / 115,40 / 213,70 / 312,00 €.
 */
const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done",
};
const NOW = new Date("2026-11-30T10:00:00Z");
let n = 0;
const inv = (direction: "issued" | "received", date: string, base: number, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `i${++n}`, direction, number: `N-${n}`, issue_date: date, counterparty_name: `Contraparte ${n}`, concept: null,
  base_cents: base * 100, vat_rate: 21, vat_cents: base * 21, withholding_cents: 0, total_cents: base * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});
const issued = ["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"].map((d) => inv("issued", d, 10_000));
const laptopInvoice = inv("received", "2026-03-10", 1_500, { category: "equipos", counterparty_name: "Tienda de informática" });
const asset = (o: Partial<FixedAssetRow> = {}): FixedAssetRow => ({
  id: "a1", invoice_id: laptopInvoice.id, name: "Portátil", kind: "equipos_informaticos", in_service_date: "2026-03-15", base_cents: 150_000, non_deductible_vat_cents: 0,
  units: 1, is_new: true, business_use_percent: 100, free_depreciation: true, double_coefficient: false, coefficient_percent: null, ...o,
});
const book = [...issued, laptopInvoice];

describe("la amortización entra en el 130 y en la renta sin contarse dos veces", () => {
  it("sin bienes, la factura del equipo cuenta entera como gasto (comportamiento anterior)", () => {
    const s = summarize(profile, book, 2026, NOW);
    expect(s.expensesYtd).toBe(1_500);
    expect(s.amortization.calc).toBeNull();
  });

  it("con el bien vinculado, el gasto del año es la amortización (312 €) y no los 1.500 € de la factura", () => {
    const s = summarize(profile, book, 2026, NOW, [asset()]);
    expect(s.expensesYtd).toBe(312);
    expect(s.profitYtd).toBe(40_000 - 312);
    expect(s.amortization.ytdCents).toBe(31_200);
    expect([...s.amortization.linkedInvoiceIds]).toEqual([laptopInvoice.id]);
  });

  it("el 130 acumulado de cada trimestre lleva la amortización por días: 18,16 / 115,40 / 213,70 / 312,00 €", () => {
    const s = summarize(profile, book, 2026, NOW, [asset()]);
    const boxes02 = [1, 2, 3, 4].map((q) => s.m130ByQuarter.get(q)!.result.boxes["02"]);
    expect(boxes02).toEqual([18.16, 115.4, 213.7, 312]);
    expect(s.modelo130!.result.boxes["02"]).toBe(312);
    // Ingresos acumulados 10.000 € por trimestre; casilla 03 = ingresos − gastos.
    expect(s.m130ByQuarter.get(4)!.result.boxes["03"]).toBe(40_000 - 312);
  });

  it("el IVA de la factura no cambia: el 303 es idéntico con y sin el bien", () => {
    const without = summarize(profile, book, 2026, NOW);
    const withAsset = summarize(profile, book, 2026, NOW, [asset()]);
    for (const q of [1, 2, 3, 4]) expect(withAsset.m303ByQuarter.get(q)!.result.finalResult).toBe(without.m303ByQuarter.get(q)!.result.finalResult);
    expect(withAsset.quarterly[0].vatInCents).toBe(without.quarterly[0].vatInCents);
    expect(withAsset.quarterly[0].vatInCents).toBe(31_500);
  });

  it("por trimestre (informes): 18,16 / 97,24 / 98,30 / 98,30 €, y la serie mensual lo suma en el último mes de cada trimestre", () => {
    const s = summarize(profile, book, 2026, NOW, [asset()]);
    expect(s.quarterly.map((q) => q.expenseCents)).toEqual([1_816, 9_724, 9_830, 9_830]);
    expect(s.months.map((m) => Math.round(m.expenses * 100))).toEqual([0, 0, 1_816, 0, 0, 9_724, 0, 0, 9_830, 0, 0, 9_830]);
  });

  it("a mitad de año solo cuenta la amortización hasta el cierre del trimestre en curso", () => {
    const s = summarize(profile, book, 2026, new Date("2026-06-15T10:00:00Z"), [asset()]);
    expect(s.quarter).toBe(2);
    expect(s.expensesYtd).toBe(115.4);
  });

  it("un bien sin factura vinculada suma su amortización y no toca ninguna factura", () => {
    const s = summarize(profile, book, 2026, NOW, [asset({ id: "a2", invoice_id: null })]);
    // La factura (deducible) sigue contando entera: 1.500 + 312.
    expect(s.expensesYtd).toBe(1_812);
    expect(s.amortization.linkedInvoiceIds.size).toBe(0);
  });

  it("estimación directa normal: el portátil amortiza al 25 % (300 €)", () => {
    const s = summarize({ ...profile, estimation_mode: "directa_normal" }, book, 2026, NOW, [asset()]);
    expect(s.amortization.mode).toBe("normal");
    expect(s.expensesYtd).toBe(300);
  });

  it("uso parcial del 50 %: la mitad de la amortización", () => {
    expect(summarize(profile, book, 2026, NOW, [asset({ business_use_percent: 50 })]).expensesYtd).toBe(156);
  });

  it("si la factura del bien está anulada o sin confirmar, el bien no se cuenta y se avisa; la factura sigue su suerte", () => {
    const voided = { ...laptopInvoice, status: "void" };
    const s = summarize(profile, [...issued, voided], 2026, NOW, [asset()]);
    expect(s.expensesYtd).toBe(0);
    expect(s.warnings.join(" ")).toContain("anulada o sin confirmar");
    const draft = { ...laptopInvoice, status: "draft" };
    expect(summarize(profile, [...issued, draft], 2026, NOW, [asset()]).warnings.join(" ")).toContain("anulada o sin confirmar");
  });

  it("en módulos no se aplica el cuadro: el gasto no cambia", () => {
    const s = summarize({ ...profile, irpf_regime: "modulos" }, book, 2026, NOW, [asset()]);
    expect(s.amortization.calc).toBeNull();
    expect(s.expensesYtd).toBe(1_500);
  });

  it("un bien con datos fuera de rango se omite con aviso y no rompe el resumen", () => {
    const s = summarize(profile, book, 2026, NOW, [asset({ base_cents: 0 })]);
    expect(s.warnings.join(" ")).toContain("datos fuera de rango");
    expect(s.expensesYtd).toBe(1_500);
  });

  it("el año anterior al de la puesta en funcionamiento no amortiza", () => {
    const s = summarize(profile, [...issued.map((i) => ({ ...i, issue_date: i.issue_date.replace("2026", "2025") })), laptopInvoice], 2025, NOW, [asset()]);
    expect(s.amortization.calc!.result.totalDeductibleCents).toBe(0);
  });
});

describe("amortizationForAccount y conversión al motor", () => {
  it("un coeficiente guardado que ya no es válido se ignora (se usa el máximo) en lugar de romper", () => {
    expect(toEngineAsset(asset({ coefficient_percent: 80 }), "simplificada").coefficientPercent).toBeUndefined();
    expect(toEngineAsset(asset({ coefficient_percent: 20 }), "simplificada").coefficientPercent).toBe(20);
    // El ×2 solo vale para bienes nuevos: usado, el tope sigue siendo 26.
    expect(toEngineAsset(asset({ coefficient_percent: 40, double_coefficient: true, is_new: false }), "simplificada").coefficientPercent).toBeUndefined();
    expect(toEngineAsset(asset({ coefficient_percent: 40, double_coefficient: true }), "simplificada").coefficientPercent).toBe(40);
  });

  it("la modalidad sale del perfil: normal solo si lo indica", () => {
    expect(amortizationModeOf({ estimation_mode: "directa_normal" })).toBe("normal");
    expect(amortizationModeOf({ estimation_mode: null })).toBe("simplificada");
    expect(amortizationModeOf({})).toBe("simplificada");
    // Una sociedad tributa por el IS: tabla del art. 12.1.a LIS (modo normal) aunque el perfil no indique modalidad de IRPF.
    expect(amortizationModeOf({ entity_type: "sociedad" })).toBe("normal");
    expect(amortizationModeOf({ entity_type: "sociedad", estimation_mode: "directa_simplificada" })).toBe("normal");
    expect(amortizationModeOf({ entity_type: "autonomo" })).toBe("simplificada");
  });

  it("sin bienes no calcula nada", () => {
    const a = amortizationForAccount(profile, [], [], 2026);
    expect(a.calc).toBeNull();
    expect(a.linkedInvoiceIds.size).toBe(0);
  });
});

describe("bienes que no se cuentan y coeficientes que dejan de valer", () => {
  it("un coeficiente guardado que deja de ser válido al cambiar de modalidad se avisa, no se sustituye en silencio", () => {
    // 26 % es el máximo de un portátil en la tabla simplificada; en la normal (art. 12.1.a LIS) el máximo es 25 %.
    const a = asset({ coefficient_percent: 26 });
    const normal = amortizationForAccount({ ...profile, estimation_mode: "directa_normal" }, [laptopInvoice], [a], 2026);
    expect(normal.calc!.result.assets[0].coefficientPercent).toBe(25);
    expect(normal.warnings.join(" ")).toContain("Portátil");
    expect(normal.warnings.join(" ")).toContain("26 %");
    expect(normal.warnings.join(" ")).toContain("25 %");
    expect(normal.calc!.warnings.join(" ")).toContain("26 %");
    // Con un coeficiente válido no hay aviso.
    expect(amortizationForAccount(profile, [laptopInvoice], [asset({ coefficient_percent: 20 })], 2026).warnings).toEqual([]);
  });

  it("los bienes excluidos (factura anulada, datos fuera de rango) se listan con su motivo para poder editarlos o borrarlos", () => {
    const voided = { ...laptopInvoice, status: "void" };
    const a = amortizationForAccount(profile, [voided], [asset(), asset({ id: "a2", invoice_id: null, name: "Fuera de rango", base_cents: 0 })], 2026);
    expect(a.calc).toBeNull();
    expect(a.excluded.map((e) => [e.id, e.reason])).toEqual([
      ["a1", expect.stringContaining("anulada o sin confirmar")],
      ["a2", expect.stringContaining("fuera de rango")],
    ]);
    expect(a.excluded[0]).toMatchObject({ name: "Portátil", costCents: 150_000, inServiceDate: "2026-03-15" });
  });

  it("en módulos (sin cálculo) se lista lo guardado, con su motivo", () => {
    const a = amortizationForAccount({ ...profile, irpf_regime: "modulos" }, [laptopInvoice], [asset()], 2026);
    expect(a.calc).toBeNull();
    expect(a.excluded).toHaveLength(1);
    expect(a.excluded[0].reason).toContain("módulos");
  });
});

describe("carga de bienes", () => {
  const client = (result: { data: unknown; error: { code?: string; message: string } | null }) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) b[m] = () => (m === "limit" ? Promise.resolve(result) : b);
    return { from: () => b } as never;
  };

  it("normaliza las filas (bigint y numeric pueden llegar como texto)", async () => {
    const r = await loadFixedAssets(client({ data: [{ id: "x", invoice_id: null, name: "Silla", kind: "mobiliario", in_service_date: "2026-05-02", base_cents: "24000", non_deductible_vat_cents: "0", units: 1, is_new: true, business_use_percent: "100.00", free_depreciation: true, double_coefficient: false, coefficient_percent: null }], error: null }), "u1");
    expect(r.warnings).toEqual([]);
    expect(r.assets[0]).toMatchObject({ base_cents: 24_000, business_use_percent: 100, coefficient_percent: null });
    expect(normaliseAssetRow({ id: "y", base_cents: "5", coefficient_percent: "15.50" }).coefficient_percent).toBe(15.5);
  });

  it("antes de aplicar la migración (tabla inexistente) no hay bienes y no es un error", async () => {
    for (const code of ["42P01", "PGRST205"]) expect(await loadFixedAssets(client({ data: null, error: { code, message: "no existe" } }), "u1")).toEqual({ assets: [], warnings: [] });
  });

  it("cualquier otro error se avisa: el 130 no llevaría la amortización y no se calla", async () => {
    const r = await loadFixedAssets(client({ data: null, error: { code: "XX000", message: "boom" } }), "u1");
    expect(r.assets).toEqual([]);
    expect(r.warnings.join(" ")).toContain("No se han podido cargar tus bienes amortizables");
  });
});

describe("formulario de un bien", () => {
  const form = (o: Record<string, string> = {}) => ({ name: "Portátil", kind: "equipos_informaticos", in_service_date: "2026-03-15", base: "1.500,00", non_deductible_vat: "0,00", units: "1", business_use_percent: "100", is_new: "on", free_depreciation: "on", ...o });

  it("convierte euros y porcentajes en céntimos y números, y las casillas sin marcar en falso", () => {
    const p = parseAssetForm(form({ business_use_percent: "62,5", non_deductible_vat: "31,50" }), "simplificada");
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(assetValuesToRow(p.values)).toMatchObject({ base_cents: 150_000, non_deductible_vat_cents: 3_150, business_use_percent: 62.5, is_new: true, free_depreciation: true, double_coefficient: false, coefficient_percent: null, invoice_id: null });
    const sinMarcar = parseAssetForm({ ...form(), is_new: "", free_depreciation: "" } as never, "simplificada");
    expect(sinMarcar.ok && sinMarcar.values.is_new).toBe(false);
  });

  it("rechaza lo que no es válido, campo por campo", () => {
    const bad = parseAssetForm(form({ name: " ", kind: "terreno", base: "0", in_service_date: "1999-01-01", units: "0", business_use_percent: "120" }), "simplificada");
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(Object.keys(bad.errors).sort()).toEqual(["base", "business_use_percent", "in_service_date", "kind", "name", "units"]);
    expect(parseAssetForm(form({ base: "12,345" }), "simplificada").ok).toBe(false);
    expect(parseAssetForm(form({ invoice_id: "no-es-un-uuid" }), "simplificada").ok).toBe(false);
  });

  it("el coeficiente elegido no puede pasar del máximo de la tabla (26 %; 52 % con el ×2 de un bien nuevo)", () => {
    expect(parseAssetForm(form({ coefficient_percent: "30" }), "simplificada").ok).toBe(false);
    expect(parseAssetForm(form({ coefficient_percent: "26" }), "simplificada").ok).toBe(true);
    expect(parseAssetForm(form({ coefficient_percent: "40", double_coefficient: "on" }), "simplificada").ok).toBe(true);
    expect(parseAssetForm(form({ coefficient_percent: "40", double_coefficient: "on", is_new: "" }), "simplificada").ok).toBe(false);
    // En la tabla normal el máximo del equipo informático es 25 %.
    expect(parseAssetForm(form({ coefficient_percent: "26" }), "normal").ok).toBe(false);
    // Un 9 % tardaría más de 10 años: fuera del período máximo.
    expect(parseAssetForm(form({ coefficient_percent: "9" }), "simplificada").ok).toBe(false);
  });

  it("no acepta un propietario del formulario: la fila no tiene owner_id (lo pone la sesión)", () => {
    const p = parseAssetForm({ ...form(), owner_id: "otro-usuario" } as never, "simplificada");
    expect(p.ok && "owner_id" in assetValuesToRow(p.values)).toBe(false);
  });
});

describe("informes por cliente y por categoría", () => {
  const rows = [
    inv("issued", "2026-02-10", 1_000, { counterparty_name: "Acme S.L.", counterparty_tax_id: "b12345678", payment_status: "pending", withholding_cents: 15_000 }),
    inv("issued", "2026-05-10", 500, { counterparty_name: "ACME SL", counterparty_tax_id: "B12345678" }),
    inv("issued", "2026-05-11", 200, { counterparty_name: "=HYPERLINK(\"http://x\")", counterparty_tax_id: null }),
    inv("issued", "2026-08-11", 300, { counterparty_name: "Anulada", status: "void" }),
    inv("issued", "2025-08-11", 300, { counterparty_name: "Otro año" }),
    laptopInvoice,
    inv("received", "2026-04-02", 100, { category: "material", deductibility: "partial", deductible_share: 50 }),
    inv("received", "2026-04-03", 40, { category: "material", deductibility: "pending_review" }),
    inv("received", "2026-08-03", 200, { category: "software" }),
  ];

  it("clientes: junta por NIF (sin distinguir mayúsculas), suma céntimos y deja fuera anuladas y otros años", () => {
    const r = buildClientReport(rows, 2026, null);
    expect(r.rows.map((x) => x.name)).toEqual(["Acme S.L.", "=HYPERLINK(\"http://x\")"]);
    const acme = r.rows[0];
    expect(acme).toMatchObject({ taxId: "B12345678", invoiceCount: 2, baseCents: 150_000, vatCents: 31_500, withholdingCents: 15_000 });
    expect(acme.totalCents).toBe(150_000 * 1.21);
    expect(acme.pendingCents).toBe(100_000 * 1.21);
    expect(r.total.baseCents).toBe(150_000 + 20_000);
  });

  it("clientes por trimestre", () => {
    const q2 = buildClientReport(rows, 2026, 2);
    expect(q2.total.invoiceCount).toBe(2);
    expect(q2.rows.map((x) => x.baseCents)).toEqual([50_000, 20_000]);
  });

  it("categorías: parte deducible por factura, la vinculada a un bien en 0 y la amortización en su fila", () => {
    const s = summarize(profile, rows, 2026, NOW, [asset()]);
    const r = buildCategoryReport(rows, 2026, null, s.amortization);
    const by = Object.fromEntries(r.rows.map((x) => [x.key, x]));
    // Material: 100 € al 50 % = 50 € (el de 40 € por revisar no deduce); IVA: 21 × 50 % = 10,50 € y 0.
    expect(by.material).toMatchObject({ invoiceCount: 2, baseCents: 14_000, deductibleBaseCents: 5_000, deductibleVatCents: 1_050 });
    expect(by.software).toMatchObject({ deductibleBaseCents: 20_000, deductibleVatCents: 4_200 });
    // Equipos: la factura de 1.500 € no es gasto corriente (IRPF 0) pero su IVA (315 €) se deduce.
    expect(by.equipos).toMatchObject({ baseCents: 150_000, deductibleBaseCents: 0, deductibleVatCents: 31_500 });
    expect(by.amortizacion).toMatchObject({ label: "Amortización de bienes", deductibleBaseCents: 31_200 });
    // El total de gasto deducible del informe coincide con el del resumen del panel (sin la parte de «sin categoría»).
    expect(r.total.deductibleBaseCents).toBe(Math.round(s.expensesYtd * 100));
  });

  it("categorías por trimestre: la amortización del trimestre es la diferencia de acumulados (97,24 € en el 2T)", () => {
    const s = summarize(profile, rows, 2026, NOW, [asset()]);
    expect(buildCategoryReport(rows, 2026, 1, s.amortization).rows.find((x) => x.key === "amortizacion")!.deductibleBaseCents).toBe(1_816);
    expect(buildCategoryReport(rows, 2026, 2, s.amortization).rows.find((x) => x.key === "amortizacion")!.deductibleBaseCents).toBe(9_724);
  });

  it("en el ejercicio en curso, todas las vistas dan la misma amortización: solo hasta el trimestre en curso (hoy 10/05/2026 → 115,40 €)", () => {
    // Libro con solo la factura del portátil (vinculada: IRPF 0), para que todo el gasto sea amortización.
    const today = new Date("2026-05-10T10:00:00Z");
    const only = [...issued, laptopInvoice];
    const s = summarize(profile, only, 2026, today, [asset()]);
    expect(s.quarter).toBe(2);
    // 39.000 × 108/365 = 11.539,73 → 115,40 € acumulados al cierre del 2T (los 312 € son los del año entero).
    expect(s.expensesYtd).toBe(115.4);
    expect(s.amortization.ytdCents).toBe(11_540);
    // Serie mensual: sin amortización en el 3T ni el 4T.
    expect(s.months.slice(6).reduce((a, m) => a + m.expenses, 0)).toBe(0);
    expect(s.months.reduce((a, m) => a + m.expenses, 0)).toBeCloseTo(115.4, 2);
    // Por trimestre natural (informes y CSV): 18,16 + 97,24 y nada en el 3T ni el 4T.
    expect(s.quarterly.map((q) => q.expenseCents)).toEqual([1_816, 9_724, 0, 0]);
    // Informe de categorías del ejercicio: su total coincide con el gasto del panel.
    const cat = buildCategoryReport(only, 2026, null, s.amortization);
    expect(cat.rows.find((x) => x.key === "amortizacion")!.deductibleBaseCents).toBe(11_540);
    expect(cat.total.deductibleBaseCents).toBe(Math.round(s.expensesYtd * 100));
  });

  it("CSV: BOM, «;», coma decimal, cabecera fija y protección frente a fórmulas", () => {
    const csv = clientReportCsv(2026, null, buildClientReport(rows, 2026, null), "0.11.0");
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.trim().split("\r\n");
    expect(lines[0].replace("﻿", "")).toBe(CLIENT_HEADERS.join(";"));
    expect(lines[1]).toBe("2026;Ejercicio;Acme S.L.;B12345678;2;1500,00;315,00;150,00;1815,00;1210,00;0.11.0");
    // La celda que empieza por «=» se antepone con una comilla: nunca se evalúa en la hoja de cálculo.
    expect(lines[2]).toContain("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(lines.at(-1)).toContain("Total");
    const s = summarize(profile, rows, 2026, NOW, [asset()]);
    const cat = categoryReportCsv(2026, 2, buildCategoryReport(rows, 2026, 2, s.amortization), "0.11.0").trim().split("\r\n");
    expect(cat[0].replace("﻿", "")).toBe(CATEGORY_HEADERS.join(";"));
    expect(cat.some((l) => l.startsWith("2026;2T;Amortización de bienes;0;0,00;0,00;97,24;0,00"))).toBe(true);
  });

  it("CSV del cuadro: una fila por bien y año del calendario, con céntimos exactos", () => {
    const s = summarize(profile, rows, 2026, NOW, [asset()]);
    const csv = amortizationCsv(s.amortization.calc!.result.assets, "0.11.0").trim().split("\r\n");
    expect(csv[0].replace("﻿", "")).toBe(AMORTIZATION_HEADERS.join(";"));
    expect(csv).toHaveLength(1 + 5); // 2026-2030
    expect(csv[1]).toBe("Portátil;Ordenadores y equipos informáticos;Grupo 5: equipos para tratamiento de la información y sistemas y programas informáticos;15/03/2026;1500,00;Lineal por días;26,00;100,00;2026;292/365;312,00;312,00;312,00;1188,00;0.11.0");
    expect(csv[5]).toContain(";2030;");
    expect(csv[5]).toContain(";18,00;18,00;1500,00;0,00;");
  });
});

describe("saveAsset y deleteAsset (servidor)", () => {
  type Call = { table: string; method: string; args: unknown[] };
  let log: Call[];
  let results: { profile: unknown; invoice: unknown; taken: unknown[]; write: { data?: unknown[]; error: { code?: string; message?: string } | null } };
  let plan: "pro" | "free";

  const fake = () => ({
    from: (table: string) => {
      const calls: Call[] = [];
      const b: unknown = new Proxy({}, {
        get(_t, prop) {
          if (prop === "then") {
            return (res: (v: unknown) => void) => {
              const ops = calls.map((c) => c.method);
              if (table === "profiles") return res({ data: results.profile, error: null });
              if (table === "invoices") return res({ data: results.invoice, error: null });
              if (ops.includes("insert") || ops.includes("update") || ops.includes("delete")) return res(results.write);
              return res({ data: results.taken, error: null });
            };
          }
          return (...args: unknown[]) => {
            const c = { table, method: String(prop), args };
            calls.push(c);
            log.push(c);
            return b;
          };
        },
      });
      return b;
    },
  });

  beforeEach(() => {
    log = [];
    plan = "pro";
    results = { profile: { irpf_regime: "directa", estimation_mode: "directa_simplificada" }, invoice: { id: "11111111-1111-4111-8111-111111111111", direction: "received", status: "confirmed" }, taken: [], write: { data: [{ id: "x" }], error: null } };
    vi.resetModules();
    vi.doMock("@/server/session", () => ({ requireSessionUser: async () => ({ supabase: fake(), user: { id: "owner-1" } }) }));
    vi.doMock("@/server/billing/features", () => ({ FEATURE_NAME: { amortizaciones: "El cuadro de amortizaciones" }, featureAccess: async () => ({ allowed: plan === "pro", requiredPlan: "Pro" }) }));
    vi.doMock("next/cache", () => ({ revalidatePath: () => undefined }));
  });

  const fd = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ name: "Portátil", kind: "equipos_informaticos", in_service_date: "2026-03-15", base: "1.500,00", non_deductible_vat: "0,00", units: "1", business_use_percent: "100", is_new: "on", free_depreciation: "on", ...o })) f.set(k, v);
    return f;
  };
  const load = async () => (await import("@/app/app/informes/amortizaciones/actions")).saveAsset;

  it("guarda el bien con el titular de la SESIÓN aunque el formulario traiga otro", async () => {
    const saveAsset = await load();
    const r = await saveAsset({ ok: false }, fd({ owner_id: "otro" }));
    expect(r.ok).toBe(true);
    const insert = log.find((c) => c.table === "fixed_assets" && c.method === "insert")!;
    expect(insert.args[0]).toMatchObject({ owner_id: "owner-1", base_cents: 150_000, kind: "equipos_informaticos" });
    expect(insert.args[0]).not.toMatchObject({ owner_id: "otro" });
  });

  it("sin el plan que incluye la función no guarda nada", async () => {
    plan = "free";
    const r = await (await load())({ ok: false }, fd({}));
    expect(r.ok).toBe(false);
    expect(r.message).toContain("plan Pro");
    expect(log.some((c) => c.method === "insert")).toBe(false);
  });

  it("valida el formulario antes de tocar la base de datos", async () => {
    const r = await (await load())({ ok: false }, fd({ base: "0", name: "" }));
    expect(r.ok).toBe(false);
    expect(r.errors).toMatchObject({ base: expect.any(String), name: expect.any(String) });
    expect(log.some((c) => c.table === "fixed_assets")).toBe(false);
  });

  it("la factura vinculada debe ser un gasto confirmado del titular y no estar ya vinculada", async () => {
    const saveAsset = await load();
    const invoice_id = "11111111-1111-4111-8111-111111111111";
    results.invoice = null;
    expect((await saveAsset({ ok: false }, fd({ invoice_id }))).errors?.invoice_id).toContain("factura de gasto tuya");
    results.invoice = { id: invoice_id, direction: "issued", status: "confirmed" };
    expect((await saveAsset({ ok: false }, fd({ invoice_id }))).errors?.invoice_id).toContain("factura de gasto tuya");
    results.invoice = { id: invoice_id, direction: "received", status: "draft" };
    expect((await saveAsset({ ok: false }, fd({ invoice_id }))).errors?.invoice_id).toContain("confirmada");
    results.invoice = { id: invoice_id, direction: "received", status: "confirmed" };
    results.taken = [{ id: "otro-bien" }];
    expect((await saveAsset({ ok: false }, fd({ invoice_id }))).errors?.invoice_id).toContain("ya está vinculada");
    expect(log.some((c) => c.method === "insert")).toBe(false);
    // La consulta de la factura se filtra por el titular de la sesión.
    expect(log.find((c) => c.table === "invoices" && c.method === "eq" && c.args[0] === "owner_id")!.args[1]).toBe("owner-1");
  });

  it("editar filtra por id Y por titular, y no cuenta el propio bien como «ya vinculado»", async () => {
    const saveAsset = await load();
    const id = "22222222-2222-4222-8222-222222222222";
    const r = await saveAsset({ ok: false }, fd({ id, invoice_id: "11111111-1111-4111-8111-111111111111" }));
    expect(r.ok).toBe(true);
    const eqs = log.filter((c) => c.table === "fixed_assets" && c.method === "eq").map((c) => c.args);
    expect(eqs).toEqual(expect.arrayContaining([["id", id], ["owner_id", "owner-1"]]));
    expect(log.some((c) => c.table === "fixed_assets" && c.method === "neq" && c.args[1] === id)).toBe(true);
    expect((await saveAsset({ ok: false }, fd({ id: "no-uuid" }))).ok).toBe(false);
  });

  it("editar un bien inexistente o ajeno (0 filas afectadas) devuelve un error, no «Bien actualizado»", async () => {
    const saveAsset = await load();
    const id = "22222222-2222-4222-8222-222222222222";
    results.write = { data: [], error: null };
    const r = await saveAsset({ ok: false }, fd({ id }));
    expect(r.ok).toBe(false);
    expect(r.message).toContain("No se ha encontrado ese bien");
    // Con una fila afectada sí se confirma.
    results.write = { data: [{ id }], error: null };
    expect((await saveAsset({ ok: false }, fd({ id }))).ok).toBe(true);
  });

  it("en módulos no dice que el bien «ya cuenta en el 130»", async () => {
    const saveAsset = await load();
    results.profile = { irpf_regime: "modulos", estimation_mode: null };
    const r = await saveAsset({ ok: false }, fd({}));
    expect(r.ok).toBe(true);
    expect(r.message).not.toContain("130");
    expect(r.message).toContain("módulos");
    results.profile = { irpf_regime: "directa", estimation_mode: "directa_simplificada" };
    expect((await saveAsset({ ok: false }, fd({}))).message).toContain("130");
  });

  it("traduce los errores de la base de datos a mensajes claros", async () => {
    const saveAsset = await load();
    results.write = { error: { code: "23514", message: "fixed_assets_limit" } };
    expect((await saveAsset({ ok: false }, fd({}))).message).toContain("500 bienes");
    results.write = { error: { code: "42501", message: "mfa_required" } };
    expect((await saveAsset({ ok: false }, fd({}))).message).toContain("segundo factor");
    results.write = { error: { code: "XX000", message: "secreto interno" } };
    const r = await saveAsset({ ok: false }, fd({}));
    expect(r.message).not.toContain("secreto");
  });

  it("borrar solo acepta un uuid y filtra por el titular de la sesión", async () => {
    const { deleteAsset } = await import("@/app/app/informes/amortizaciones/actions");
    const bad = new FormData();
    bad.set("id", "1 or 1=1");
    await deleteAsset(bad);
    expect(log.some((c) => c.method === "delete")).toBe(false);
    const ok = new FormData();
    ok.set("id", "33333333-3333-4333-8333-333333333333");
    await deleteAsset(ok);
    expect(log.some((c) => c.method === "delete")).toBe(true);
    expect(log.filter((c) => c.method === "eq").map((c) => c.args)).toEqual(expect.arrayContaining([["owner_id", "owner-1"]]));
  });
});
