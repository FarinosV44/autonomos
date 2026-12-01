import { describe, expect, it } from "vitest";
import { dayAfter, findNumberingGaps, parseFiledOn, parseFilingReference, parseQuarterParams, quarterRange, quarterToClose, sniffReceipt } from "@/lib/quarter-close";
import { profileToObligations } from "@/lib/year-plan";
import { buildQuarterClose, type FilingRow, type IssuedRow } from "@/server/trimestre";
import type { InvoiceRow, ProfileRow } from "@/server/account";

describe("quarterToClose: qué trimestre toca cerrar", () => {
  it("antes del plazo del trimestre anterior, ese; después, el en curso", () => {
    expect(quarterToClose("2026-04-15")).toEqual({ year: 2026, quarter: 1 }); // plazo del 1T: lunes 20-abr-2026
    expect(quarterToClose("2026-04-20")).toEqual({ year: 2026, quarter: 1 });
    expect(quarterToClose("2026-04-21")).toEqual({ year: 2026, quarter: 2 });
    expect(quarterToClose("2026-07-20")).toEqual({ year: 2026, quarter: 2 });
    expect(quarterToClose("2026-12-01")).toEqual({ year: 2026, quarter: 4 }); // el 3T venció el 20-oct
  });
  it("el 4T se cierra en enero del año siguiente (plazo 30-ene, trasladado a lunes 1-feb-2027)", () => {
    expect(quarterToClose("2027-01-15")).toEqual({ year: 2026, quarter: 4 });
    expect(quarterToClose("2027-02-01")).toEqual({ year: 2026, quarter: 4 });
    expect(quarterToClose("2027-02-02")).toEqual({ year: 2027, quarter: 1 });
    expect(quarterToClose("2026-01-10")).toEqual({ year: 2025, quarter: 4 });
  });
});

describe("quarterRange y parámetros", () => {
  it("dayAfter pasa de mes y de año", () => {
    expect([dayAfter("2026-03-31"), dayAfter("2026-12-31"), dayAfter("2028-02-28")]).toEqual(["2026-04-01", "2027-01-01", "2028-02-29"]);
  });
  it("fechas de los trimestres naturales", () => {
    expect(quarterRange(2026, 1)).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(quarterRange(2026, 2)).toEqual({ from: "2026-04-01", to: "2026-06-30" });
    expect(quarterRange(2026, 4)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
  });
  it("parámetros de la URL: solo año de 4 cifras y trimestre 1-4", () => {
    expect(parseQuarterParams("2026", "3")).toEqual({ year: 2026, quarter: 3 });
    expect(parseQuarterParams(["2026"], ["1"])).toEqual({ year: 2026, quarter: 1 });
    for (const [y, t] of [["26", "1"], ["2026", "5"], ["2026", "0"], ["abcd", "1"], ["1999", "1"], [undefined, "1"], ["2026", undefined]] as const) expect(parseQuarterParams(y, t)).toBeNull();
  });
});

describe("findNumberingGaps", () => {
  const range = { from: "2026-01-01", to: "2026-03-31" };
  const inv = (number: string | null, date: string, series: string | null = null) => ({ series, number, issue_date: date });
  it("detecta un hueco conservando el ancho del número", () => {
    const g = findNumberingGaps([inv("A-001", "2026-01-05"), inv("A-002", "2026-01-20"), inv("A-004", "2026-02-10")], range);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ label: "A-", missing: ["003"], missingCount: 1, after: "2026-01-20", before: "2026-02-10" });
  });
  it("sin huecos: lista vacía; con un solo número no se comprueba", () => {
    expect(findNumberingGaps([inv("1", "2026-01-05"), inv("2", "2026-01-06"), inv("3", "2026-01-07")], range)).toEqual([]);
    expect(findNumberingGaps([inv("7", "2026-01-05")], range)).toEqual([]);
  });
  it("las series y los prefijos van por separado", () => {
    const g = findNumberingGaps([inv("1", "2026-01-05", "A"), inv("2", "2026-01-06", "A"), inv("1", "2026-01-05", "B"), inv("3", "2026-01-07", "B")], range);
    expect(g.map((x) => [x.label, x.missing])).toEqual([["B", ["2"]]]);
  });
  it("un hueco fuera del trimestre no cuenta", () => {
    expect(findNumberingGaps([inv("1", "2025-11-05"), inv("3", "2025-11-06")], range)).toEqual([]);
    expect(findNumberingGaps([inv("1", "2026-03-30"), inv("3", "2026-04-02")], range)).toHaveLength(1); // una de las dos orillas cae dentro
  });
  it("ignora números vacíos o sin dígitos finales y repetidos", () => {
    expect(findNumberingGaps([inv(null, "2026-01-05"), inv("sin-numero", "2026-01-06"), inv("5", "2026-01-07"), inv("5", "2026-01-08")], range)).toEqual([]);
  });
  it("un salto grande se resume sin enumerarlo entero", () => {
    const [g] = findNumberingGaps([inv("1", "2026-01-05"), inv("100", "2026-01-06")], range);
    expect(g.missingCount).toBe(98);
    expect(g.missing).toHaveLength(20);
    expect(g.missing[0]).toBe("2");
  });
});

describe("validación del cierre", () => {
  it("referencia: 8-40 letras, números o guiones; se normaliza a mayúsculas", () => {
    expect(parseFilingReference(" abcd1234efgh5678 ")).toEqual({ ok: true, value: "ABCD1234EFGH5678" });
    expect(parseFilingReference("1234567890123")).toEqual({ ok: true, value: "1234567890123" });
    for (const bad of ["", "corto", "con espacios 123456", "x".repeat(41), "abc;drop table", null, 5]) expect(parseFilingReference(bad).ok).toBe(false);
  });
  it("fecha de presentación: no futura, no anterior al fin del trimestre (día siguiente); sin fecha, hoy", () => {
    expect(parseFiledOn("", "2026-04-10", "2026-04-01")).toEqual({ ok: true, value: "2026-04-10" });
    expect(parseFiledOn("2026-04-08", "2026-04-10", "2026-04-01")).toEqual({ ok: true, value: "2026-04-08" });
    expect(parseFiledOn("2026-04-11", "2026-04-10", "2026-04-01").ok).toBe(false);
    expect(parseFiledOn("2026-03-31", "2026-04-10", "2026-04-01").ok).toBe(false);
    expect(parseFiledOn("2026-02-30", "2026-04-10", "2026-04-01").ok).toBe(false);
    expect(parseFiledOn("ayer", "2026-04-10", "2026-04-01").ok).toBe(false);
  });
  it("el justificante se reconoce por su contenido, no por su nombre", () => {
    expect(sniffReceipt(new TextEncoder().encode("%PDF-1.7\n"))).toMatchObject({ mime: "application/pdf", ext: "pdf" });
    expect(sniffReceipt(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toMatchObject({ ext: "png" });
    expect(sniffReceipt(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toMatchObject({ ext: "jpg" });
    expect(sniffReceipt(new TextEncoder().encode("<script>alert(1)</script>"))).toBeNull();
    expect(sniffReceipt(new TextEncoder().encode("MZ\u0090\u0000 ejecutable"))).toBeNull();
  });
});

describe("profileToObligations", () => {
  const base = { region: "madrid" as const, entity_type: "autonomo", irpf_regime: "directa", has_employees: false, rents_premises: false, intra_eu: false };
  it("traduce las columnas del perfil", () => {
    const o = profileToObligations({ ...base, irpf_regime: "exento_130", iae_code: "2-763", bills_companies: true, vat_regime: "criterio_caja", estimation_mode: "directa_normal", activity_start_date: "2025-03-01", flat_rate_until: "2026-12-31", expected_net_monthly: "1500.50", has_employees: true }, 2026, "2026-12-01");
    expect(o).toMatchObject({ fiscalYear: 2026, region: "madrid", entity: "autonomo", activityKind: "profesional", invoicesToCompanies: true, withholdingOver70: true, vatRegime: "criterio_caja", estimation: "directa_normal", activityStartDate: "2025-03-01", flatRate: true, expectedNetMonthly: 1500.5, hasEmployees: true });
  });
  it("valores ausentes o raros caen en lo más habitual y nunca lanzan", () => {
    const o = profileToObligations({ ...base, region: null, vat_regime: "otra-cosa", estimation_mode: "x", iae_code: "9-999", activity_start_date: "ayer", expected_net_monthly: "abc", flat_rate_until: "2026-01-01" }, 2026, "2026-12-01");
    expect(o).toMatchObject({ region: "otra", vatRegime: "general", estimation: "directa_simplificada", flatRate: false });
    expect(o.activityKind).toBeUndefined(); // epígrafe desconocido: el motor redacta en condicional
    expect(o.activityStartDate).toBeUndefined();
    expect(o.expectedNetMonthly).toBeUndefined();
  });
  it("módulos antiguos (solo irpf_regime) siguen siendo módulos; una sociedad es sociedad; un epígrafe de la sección 1.ª es empresarial", () => {
    expect(profileToObligations({ ...base, irpf_regime: "modulos" }, 2026, "2026-12-01").estimation).toBe("modulos");
    expect(profileToObligations({ ...base, entity_type: "sociedad" }, 2026, "2026-12-01").entity).toBe("sociedad");
    expect(profileToObligations({ ...base, iae_code: "1-504.2" }, 2026, "2026-12-01").activityKind).toBe("empresarial");
  });
});

describe("buildQuarterClose (cifras hechas a mano)", () => {
  const profile: ProfileRow = {
    id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
    has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done",
  };
  let n = 0;
  const inv = (date: string, direction: "issued" | "received", base: number, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
    id: `i${n++}`, direction, number: null, issue_date: date, counterparty_name: null, concept: null,
    base_cents: base * 100, vat_rate: 21, vat_cents: base * 21, withholding_cents: 0, total_cents: base * 121,
    category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
  });
  const issuedRow = (number: string, date: string, extra: Partial<IssuedRow> = {}): IssuedRow => ({ id: `e${n++}`, series: null, number, issue_date: date, payment_status: "paid", status: "confirmed", total_cents: 121_000, counterparty_name: "Cliente", ...extra });
  const run = (invoices: InvoiceRow[], issued: IssuedRow[], filings: FilingRow[] = [], p = profile) =>
    buildQuarterClose({ profile: p, invoices, issued, issuedTruncated: false, filings, year: 2026, quarter: 1, today: "2026-04-10" });

  it("cuadra: 1T con 1.000 € de ingresos y 200 € de gastos → 303 = 210 − 42 = 168 € y 130 = 20 % × 800 = 160 €", () => {
    const c = run([inv("2026-02-10", "issued", 1000), inv("2026-03-02", "received", 200)], [issuedRow("1", "2026-02-10")]);
    expect(c.provisional).toBe(false);
    expect(c.models.map((m) => m.model)).toEqual(["130", "303"]); // mismo plazo: orden por modelo
    expect(c.models[1]).toMatchObject({ model: "303", due: "2026-04-20", amount: { euros: 168, outcome: "a_ingresar" } });
    expect(c.models[0]).toMatchObject({ model: "130", due: "2026-04-20", amount: { euros: 160, outcome: "a_ingresar" } });
    expect(c.items.find((i) => i.id === "libros")?.status).toBe("ok");
    expect(c.items.find((i) => i.id === "revisar")?.status).toBe("ok");
  });

  it("gastos por revisar, borradores y cobros pendientes del trimestre (y solo de ese trimestre)", () => {
    const c = run(
      [inv("2026-02-10", "issued", 1000), inv("2026-02-11", "received", 100, { deductibility: "pending_review" }), inv("2026-03-05", "issued", 50, { status: "draft" }), inv("2026-05-05", "received", 100, { deductibility: "pending_review" })],
      [issuedRow("1", "2026-02-10", { payment_status: "pending", total_cents: 121_000 })],
    );
    expect(c.items.find((i) => i.id === "revisar")).toMatchObject({ status: "todo", title: "1 gasto por revisar" });
    expect(c.items.find((i) => i.id === "borradores")).toMatchObject({ status: "todo", title: "1 factura en borrador" });
    const cobros = c.items.find((i) => i.id === "cobros")!;
    expect(cobros.status).toBe("info");
    expect(cobros.title).toBe("1 factura emitida sin cobrar");
    expect(cobros.details?.[0]).toMatch(/1210,00|1\.210,00/);
  });

  it("huecos de numeración; sin números se omite con elegancia", () => {
    const gap = run([], [issuedRow("F-1", "2026-01-10"), issuedRow("F-2", "2026-01-11"), issuedRow("F-4", "2026-02-01")]);
    expect(gap.items.find((i) => i.id === "numeracion")).toMatchObject({ status: "todo", title: "1 hueco en la numeración" });
    expect(gap.items.find((i) => i.id === "numeracion")?.details?.[0]).toBe("F-: falta 3");
    const none = run([], [issuedRow("", "2026-01-10", { number: null })]);
    expect(none.items.find((i) => i.id === "numeracion")?.status).toBe("info");
  });

  it("una factura con un tipo de IVA no reconocido descuadra los libros y se avisa", () => {
    const c = run([inv("2026-02-10", "issued", 1000, { vat_rate: 5, vat_cents: 50 * 100 })], []);
    expect(c.items.find((i) => i.id === "libros")?.status).toBe("todo");
  });

  it("los modelos presentados aparecen con su constancia; con empleados y local salen el 111 y el 115", () => {
    const filed: FilingRow = { model: "303", status: "filed", filed_at: "2026-04-15T12:00:00Z", receipt_csv: "ABCD1234EFGH5678", receipt_document_id: null };
    const c = run([], [], [filed], { ...profile, has_employees: true, rents_premises: true });
    expect(c.models.map((m) => m.model)).toEqual(["111", "115", "130", "303"].sort((a, b) => a.localeCompare(b)));
    expect(c.models.find((m) => m.model === "303")?.filing?.receipt_csv).toBe("ABCD1234EFGH5678");
    expect(c.models.find((m) => m.model === "111")?.filing).toBeNull();
  });

  it("criterio de caja o módulos: no se estima el importe del 303 y se explica por qué", () => {
    const invs = [inv("2026-02-10", "issued", 1000)];
    const caja = run(invs, [], [], { ...profile, vat_regime: "criterio_caja" }).models.find((m) => m.model === "303")!;
    expect(caja.amount).toBeNull();
    expect(caja.amountNote).toMatch(/criterio de caja/);
    const mod = run(invs, [], [], { ...profile, irpf_regime: "modulos", estimation_mode: "modulos" }).models.find((m) => m.model === "303")!;
    expect(mod.amount).toBeNull();
    expect(mod.amountNote).toMatch(/módulos/);
    expect(run(invs, []).models.find((m) => m.model === "303")?.amount).not.toBeNull();
  });

  it("recargo de equivalencia o exento: no sale el 303 en el trimestre", () => {
    for (const vat_regime of ["recargo_equivalencia", "exento"] as const) expect(run([], [], [], { ...profile, vat_regime }).models.map((m) => m.model)).not.toContain("303");
  });

  it("en módulos sale el 131 y no el 130", () => {
    const c = run([], [], [], { ...profile, irpf_regime: "modulos" });
    expect(c.models.map((m) => m.model)).toContain("131");
    expect(c.models.map((m) => m.model)).not.toContain("130");
  });

  it("el 4T añade los resúmenes anuales que vencen después", () => {
    const c = buildQuarterClose({ profile: { ...profile, has_employees: true }, invoices: [], issued: [], issuedTruncated: false, filings: [], year: 2026, quarter: 4, today: "2027-01-15" });
    expect(c.annual.map((a) => a.model)).toEqual(["190", "390", "347"]); // 190 y 390: lunes 1-feb-2027; 347: lunes 1-mar-2027
  });
});
