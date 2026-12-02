import { describe, expect, it } from "vitest";
import { SUPPORTED_YEARS } from "@cuadra/tax-engine";
import { annualSheetCsv } from "@/lib/annual-csv";
import { annualYears, defaultAnnualYear, isAnnualModel, parseAnnualYear } from "@/lib/annual-sheet";
import { resolveFiscalYear, resolveViewPeriod, summarize, type InvoiceRow, type ProfileRow } from "@/server/account";
import { annualStatus, buildAnnualSheet, type AnnualContext } from "@/server/annual";

/** Las cifras esperadas se han calculado a mano (comentarios junto a cada aserción). */
const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done",
};
let n = 0;
const inv = (date: string, direction: "issued" | "received", baseEuros: number, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `i${n++}`, direction, number: null, issue_date: date, counterparty_name: null, concept: null,
  base_cents: baseEuros * 100, vat_rate: 21, vat_cents: baseEuros * 21, withholding_cents: 0, total_cents: baseEuros * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});

const NOW_2027 = new Date("2027-01-15T12:00:00Z");
const ctx = (year: 2025 | 2026 | 2027, invoices: InvoiceRow[], now = NOW_2027, p: ProfileRow = profile): AnnualContext => ({
  profile: p,
  invoices,
  year,
  today: now.toISOString().slice(0, 10),
  summary: summarize(p, invoices, year, now),
});

describe("hoja anual del 390", () => {
  const issued = ["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"].map((d) => inv(d, "issued", 10_000));
  const rec = inv("2026-03-02", "received", 1000);

  it("suma los cuatro 303: 4 × 2.100 € devengado − 210 € deducible = 8.190 €", () => {
    const s = buildAnnualSheet("390", ctx(2026, [...issued, rec]));
    const box = (id: string) => s.boxes.find((b) => b.id === id)!;
    expect(box("33").value).toBe(40_000);
    expect(box("34").value).toBe(8400);
    expect(box("49").value).toBe(210);
    expect(box("65").value).toBe(8190);
    expect(box("86").value).toBe(8190);
    expect(box("99").value).toBe(40_000);
    expect(s.result).toEqual({ label: "Resultado anual (informativo)", amount: 8190 });
    expect(s.dueDate).toBe("2027-02-01");
    expect(s.yearInProgress).toBe(false);
    expect(s.engineVersion).toBe("0.14.0");
  });

  it("cada cifra lleva las facturas de las que sale y cuadra con el 303 de cada trimestre", () => {
    const s = buildAnnualSheet("390", ctx(2026, [...issued, rec]));
    expect(s.boxes.find((b) => b.id === "33")!.invoiceCount).toBe(4);
    expect(s.boxes.find((b) => b.id === "49")!.invoices.map((i) => i.amountCents)).toEqual([21_000]);
    // 303: 2.100 − 210 = 1.890 en el 1T y 2.100 en el resto; no hay «cuadre» (sería comparar el cálculo consigo mismo).
    expect(s.summary.filter((x) => x.label.startsWith("303 del")).map((x) => x.value.replace(/\s/g, " "))).toEqual(["1.890,00 €", "2.100,00 €", "2.100,00 €", "2.100,00 €"]);
    expect(s.reconciliation).toBeNull();
  });

  it("no inventa números de casilla: las líneas por tipo van marcadas como no contrastadas", () => {
    const s = buildAnnualSheet("390", ctx(2026, [...issued, rec]));
    const perRate = s.boxes.find((b) => b.id === "dev-21-base")!;
    expect(perRate.verified).toBe(false);
    expect(perRate.casilla).toBe("—");
    expect(s.boxes.find((b) => b.id === "64")!.verified).toBe(false);
    expect(s.boxes.find((b) => b.id === "33")!.verified).toBe(true);
    // Los ids son únicos (la tabla los usa como clave).
    expect(new Set(s.boxes.map((b) => b.id)).size).toBe(s.boxes.length);
  });

  it("recargo de equivalencia o exento: no hay 390", () => {
    expect(buildAnnualSheet("390", ctx(2026, issued, NOW_2027, { ...profile, vat_regime: "exento" })).notApplicable).toContain("exentas");
  });

  it("un año de parámetros provisionales (2027) lo avisa", () => {
    const now = new Date("2027-03-15T12:00:00Z");
    const s = buildAnnualSheet("390", ctx(2027, [inv("2027-02-10", "issued", 1000)], now));
    expect(s.provisionalYear).toBe(true);
    expect(s.yearInProgress).toBe(true);
    expect(s.warnings.join(" ")).toContain("Parámetros de 2027 pendientes de publicación");
    expect(s.warnings.join(" ")).toContain("aún no ha terminado");
  });
});

describe("hoja anual del 347", () => {
  const DNI_A = "12345678Z";
  const DNI_B = "00000000T";
  // Importe con IVA = base + cuota de la fila.
  const sale = (date: string, taxId: string | null, name: string, base: number, vat: number) => inv(date, "issued", 0, { counterparty_tax_id: taxId, counterparty_name: name, base_cents: base, vat_cents: vat, total_cents: base + vat });

  it("justo en 3.005,06 € no se declara y con un céntimo más sí", () => {
    const invoices = [
      sale("2026-02-10", DNI_A, "Cliente justo", 248_352, 52_154), // 2.483,52 + 521,54 = 3.005,06 €
      sale("2026-02-11", DNI_B, "Cliente un céntimo más", 248_352, 52_155), // 3.005,07 €
    ];
    const s = buildAnnualSheet("347", ctx(2026, invoices));
    const ventas = s.sections.find((x) => x.id === "ventas")!;
    expect(ventas.parties.map((p) => p.name)).toEqual(["Cliente un céntimo más"]);
    expect(ventas.parties[0].fields.find((f) => f.label === "Importe anual (con IVA)")!.cents).toBe(300_507);
    expect(ventas.parties[0].quarters).toEqual([300_507, 0, 0, 0]);
    expect(s.dueDate).toBe("2027-03-01");
  });

  it("sin NIF o con NIF inválido no se declara y se avisa en su fila", () => {
    const s = buildAnnualSheet("347", ctx(2026, [sale("2026-03-01", null, "Sin NIF SL", 400_000, 84_000), sale("2026-03-02", "NO-VALE", "NIF raro SL", 400_000, 84_000)]));
    expect(s.sections.find((x) => x.id === "ventas")!.parties).toHaveLength(0);
    const pend = s.sections.find((x) => x.id === "pendientes")!;
    expect(pend.parties.map((p) => p.taxIdState).sort()).toEqual(["invalid", "missing"]);
    expect(pend.parties.every((p) => !p.included && p.issues.length > 0)).toBe(true);
  });

  it("ventas y compras con el mismo NIF son filas distintas y las facturas con retención quedan fuera", () => {
    const purchase = inv("2026-04-01", "received", 0, { counterparty_tax_id: DNI_A, counterparty_name: "Proveedor", base_cents: 400_000, vat_cents: 84_000, total_cents: 484_000 });
    const withheld = inv("2026-04-02", "received", 0, { counterparty_tax_id: DNI_B, counterparty_name: "Profesional", base_cents: 900_000, vat_cents: 189_000, withholding_cents: 135_000, withholding_kind: "profesional" });
    const s = buildAnnualSheet("347", ctx(2026, [sale("2026-04-01", DNI_A, "Cliente", 400_000, 84_000), purchase, withheld]));
    expect(s.sections.find((x) => x.id === "ventas")!.parties).toHaveLength(1);
    const compras = s.sections.find((x) => x.id === "compras")!;
    expect(compras.parties.map((p) => p.name)).toEqual(["Proveedor"]);
    expect(compras.parties[0].tag).toBe("Clave A · compras");
    expect(s.warnings.join(" ")).toContain("con retención");
  });

  it("la fila trae las facturas de las que sale", () => {
    const s = buildAnnualSheet("347", ctx(2026, [sale("2026-02-10", DNI_A, "Cliente", 200_000, 42_000), sale("2026-08-10", DNI_A, "Cliente", 200_000, 42_000)]));
    const p = s.sections.find((x) => x.id === "ventas")!.parties[0];
    expect(p.invoiceCount).toBe(2);
    expect(p.quarters).toEqual([242_000, 0, 242_000, 0]);
  });
});

describe("hojas anuales del 190 y del 180: la retención va al trimestre de la fecha de pago", () => {
  const pro = (issue: string, paid: string | null, taxId: string, name: string, base: number, rate: number, extra: Partial<InvoiceRow> = {}) =>
    inv(issue, "received", 0, { counterparty_tax_id: taxId, counterparty_name: name, base_cents: base, vat_cents: Math.round(base * 0.21), withholding_cents: Math.round(base * (rate / 100)), withholding_rate: rate, withholding_kind: "profesional", payment_date: paid, category: "gestoria", ...extra });

  it("190: la factura de marzo pagada en abril cuenta en el 2T y la suma anual cuadra con los cuatro 111", () => {
    const invoices = [
      pro("2026-03-20", "2026-04-10", "12345678Z", "Ana Gestora", 100_000, 15), // 1.000 € / 150 € → 2T por pago
      pro("2026-08-05", "2026-08-20", "12345678Z", "Ana Gestora", 200_000, 15), // 2.000 € / 300 € → 3T
      pro("2026-10-05", "2026-10-06", "00000000T", "Luis Diseño", 100_000, 7), // 1.000 € / 70 € → 4T
    ];
    const s = buildAnnualSheet("190", ctx(2026, invoices));
    const parties = s.sections[0].parties;
    const ana = parties.find((p) => p.name === "Ana Gestora")!;
    expect(ana.quarters).toEqual([0, 15_000, 30_000, 0]);
    expect(ana.fields.find((f) => f.label === "Retenciones")!.cents).toBe(45_000);
    expect(ana.fields.find((f) => f.label === "Clave")!.text).toBe("G");
    expect(ana.fields.find((f) => f.label === "Subclave")!.text).toBe("01");
    const luis = parties.find((p) => p.name === "Luis Diseño")!;
    expect(luis.fields.find((f) => f.label === "Subclave")!.text).toBe("03 (revisar)");
    expect(luis.quarters).toEqual([0, 0, 0, 7000]);
    // Cuadre: 111 del 2T = 150, del 3T = 300, del 4T = 70; la hoja anual suma lo mismo.
    expect(s.reconciliation!.map((r) => [r.quarterly, r.annual])).toEqual([[0, 0], [150, 150], [300, 300], [70, 70]]);
    expect(s.dueDate).toBe("2027-02-01");
    expect(s.warnings.join(" ")).not.toContain("no coincide");
  });

  it("190: una factura pendiente de pago no cuenta en ningún trimestre y se avisa", () => {
    const s = buildAnnualSheet("190", ctx(2026, [pro("2026-03-20", null, "12345678Z", "Ana Gestora", 100_000, 15, { payment_status: "pending" })]));
    expect(s.sections[0].parties).toHaveLength(0);
    expect(s.warnings.join(" ")).toContain("pendiente de pago");
  });

  it("180: arrendador con cuatro rentas trimestrales, modalidad dineraria y aviso del inmueble", () => {
    const rent = (q: string) => inv(q, "received", 0, { counterparty_tax_id: "00000000T", counterparty_name: "Casa SL", base_cents: 80_000, vat_cents: 16_800, withholding_cents: 15_200, withholding_rate: 19, withholding_kind: "alquiler", payment_date: q, category: "alquiler" });
    const s = buildAnnualSheet("180", ctx(2026, ["2026-01-05", "2026-04-05", "2026-07-05", "2026-10-05"].map(rent)));
    const l = s.sections[0].parties[0];
    expect(l.fields.find((f) => f.label === "Base de la retención (sin IVA)")!.cents).toBe(320_000);
    expect(l.fields.find((f) => f.label === "Retenciones")!.cents).toBe(60_800);
    expect(l.quarters).toEqual([15_200, 15_200, 15_200, 15_200]);
    expect(l.issues.join(" ")).toContain("referencia catastral");
    expect(s.reconciliation!.map((r) => r.quarterly)).toEqual([152, 152, 152, 152]);
  });

  it("sin obligación en el perfil ni facturas con retención no hay hoja", () => {
    expect(buildAnnualSheet("190", ctx(2026, [])).notApplicable).toContain("no te toca el 190");
    expect(buildAnnualSheet("180", ctx(2026, [])).notApplicable).toContain("no te toca el 180");
  });
});

describe("CSV de las hojas anuales", () => {
  it("lleva BOM, separador «;», coma decimal y protege las fórmulas del nombre", () => {
    const hostile = inv("2026-02-10", "issued", 0, { counterparty_tax_id: "12345678Z", counterparty_name: "=HYPERLINK(\"http://x\")", base_cents: 400_000, vat_cents: 84_000, total_cents: 484_000 });
    const csv = annualSheetCsv(buildAnnualSheet("347", ctx(2026, [hostile])));
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toContain("NIF;Nombre;Clave;Importe anual (con IVA)");
    expect(lines[1]).toContain(";12345678Z;");
    expect(lines[1]).toContain("'=HYPERLINK");
    expect(lines[1]).toContain(";B;4840,00;4840,00;0,00;0,00;0,00;");
    expect(lines[1]).toContain("0.14.0");
  });

  it("390: una fila por casilla con el importe en euros con coma y el estado de contraste", () => {
    const csv = annualSheetCsv(buildAnnualSheet("390", ctx(2026, ["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"].map((d) => inv(d, "issued", 10_000)))));
    const rows = csv.trim().split("\r\n");
    expect(rows[0]).toContain("Casilla;Concepto;Importe");
    const r33 = rows.find((r) => r.includes(";33;"))!;
    expect(r33).toContain(";40000,00;sí;");
    expect(rows.some((r) => r.includes("sin número contrastado") && r.includes("no verificado"))).toBe(true);
  });

  it("190: la clave y la subclave van como texto y las retenciones en euros", () => {
    const i = inv("2026-03-20", "received", 0, { counterparty_tax_id: "12345678Z", counterparty_name: "Ana", base_cents: 100_000, vat_cents: 21_000, withholding_cents: 15_000, withholding_rate: 15, withholding_kind: "profesional", payment_date: "2026-04-10", category: "gestoria" });
    const rows = annualSheetCsv(buildAnnualSheet("190", ctx(2026, [i]))).trim().split("\r\n");
    expect(rows[1]).toContain(";12345678Z;Ana;G;01;1000,00;150,00;0,00;150,00;0,00;0,00;");
  });
});

describe("ejercicios de la hoja anual", () => {
  it("se ofrecen los ya empezados y por defecto el que acaba de cerrarse hasta el 31 de marzo", () => {
    const offered = annualYears(2027, SUPPORTED_YEARS);
    expect(offered).toEqual([2025, 2026, 2027]);
    expect(annualYears(2026, SUPPORTED_YEARS)).toEqual([2025, 2026]);
    expect(defaultAnnualYear("2027-01-15", offered)).toBe(2026);
    expect(defaultAnnualYear("2027-03-31", offered)).toBe(2026);
    expect(defaultAnnualYear("2027-04-01", offered)).toBe(2027);
    expect(defaultAnnualYear("2026-12-02", annualYears(2026, SUPPORTED_YEARS))).toBe(2026);
    // Antes del primer ejercicio del motor se queda en el primero.
    expect(defaultAnnualYear("2025-02-01", annualYears(2025, SUPPORTED_YEARS))).toBe(2025);
  });

  it("el ejercicio de la URL se valida contra los ofrecidos", () => {
    const offered = [2025, 2026, 2027];
    expect(parseAnnualYear("2026", offered)).toBe(2026);
    expect(parseAnnualYear("2028", offered)).toBeNull();
    expect(parseAnnualYear("20x6", offered)).toBeNull();
    expect(parseAnnualYear("2026; drop", offered)).toBeNull();
    expect(parseAnnualYear(undefined, offered)).toBeNull();
    expect(isAnnualModel("390")).toBe(true);
    expect(isAnnualModel("303")).toBe(false);
    expect(isAnnualModel("../390")).toBe(false);
  });
});

describe("cambio de año: la app el 1 de enero de 2027 y en el 1T de 2027", () => {
  const q4 = [inv("2026-11-10", "issued", 10_000)];

  it("el 1 de enero de 2027 (hora de Madrid) el ejercicio en curso es 2027, provisional, y no se rompe nada", () => {
    // 31/12/2026 23:30 UTC ya es 01/01/2027 en Madrid.
    const fy = resolveFiscalYear(new Date("2026-12-31T23:30:00Z"));
    expect(fy).toEqual({ year: 2027, currentYear: 2027, unsupported: false, provisional: true });
    expect(() => summarize(profile, q4, fy.year, new Date("2026-12-31T23:30:00Z"))).not.toThrow();
  });

  it("en enero de 2027 lo que toca presentar es el 4T de 2026, con los parámetros definitivos de 2026", () => {
    for (const day of ["2027-01-01", "2027-01-15", "2027-01-20", "2027-02-01"]) {
      const view = resolveViewPeriod(new Date(`${day}T12:00:00Z`));
      expect(view).toMatchObject({ quarter: 4, fy: { year: 2026, currentYear: 2027, provisional: false } });
    }
    const s = summarize(profile, q4, 2026, NOW_2027);
    expect(s.quarter).toBe(4);
    expect(s.modelo303.result.dueDate).toBe("2027-02-01");
    expect(s.modelo303.rulesetVersion.startsWith("2026@")).toBe(true);
    expect(s.modelo303.parameterStatus).not.toBe("provisional");
    // Pasado el plazo (2 de febrero), se vuelve al trimestre en curso del año nuevo.
    expect(resolveViewPeriod(new Date("2027-02-02T12:00:00Z"))).toMatchObject({ quarter: null, fy: { year: 2027, provisional: true } });
  });

  it("el resto del año el trimestre en curso no cambia respecto a lo de siempre", () => {
    expect(resolveViewPeriod(new Date("2026-11-30T12:00:00Z"))).toMatchObject({ quarter: null, fy: { year: 2026, provisional: false } });
    expect(resolveViewPeriod(new Date("2026-04-05T12:00:00Z")).quarter).toBeNull();
  });

  it("el 1T de 2027 funciona con parámetros provisionales y lo dice", () => {
    const now = new Date("2027-03-15T12:00:00Z");
    const s = summarize(profile, [inv("2027-02-10", "issued", 10_000), inv("2027-03-02", "received", 1000)], 2027, now);
    expect(s.quarter).toBe(1);
    expect(s.modelo303.result.finalResult).toBe(1890); // 2.100 − 210
    expect(s.modelo303.parameterStatus).toBe("provisional");
    expect(s.modelo303.rulesetVersion).toBe("2027@2027.0.0-provisional");
    expect(s.modelo303.warnings.join(" ")).toContain("Parámetros de 2027 pendientes de publicación");
    expect(s.modelo130!.result.amountToPay).toBeGreaterThan(0);
    expect(s.modelo130!.parameterStatus).toBe("provisional");
  });

  it("2028 aún no tiene parámetros: se sigue enseñando 2027 y se avisa", () => {
    expect(resolveFiscalYear(new Date("2028-02-10T12:00:00Z"))).toEqual({ year: 2027, currentYear: 2028, unsupported: true, provisional: true });
  });
});

describe("revisión: a quién le toca cada modelo, pendientes de otro año y estado real de los parámetros", () => {
  const sale = (date: string, taxId: string | null, name: string, base: number, vat: number) => inv(date, "issued", 0, { counterparty_tax_id: taxId, counterparty_name: name, base_cents: base, vat_cents: vat, total_cents: base + vat });
  const pro = (issue: string, extra: Partial<InvoiceRow> = {}) =>
    inv(issue, "received", 0, { counterparty_tax_id: "12345678Z", counterparty_name: "Ana Gestora", base_cents: 100_000, vat_cents: 21_000, withholding_cents: 15_000, withholding_rate: 15, withholding_kind: "profesional", payment_date: issue, category: "gestoria", ...extra });
  const status = (model: "390" | "347" | "190" | "180", c: AnnualContext) => annualStatus(model, c, buildAnnualSheet(model, c));

  it("347: sin contrapartes sobre el umbral solo «puede tocarte»; con una, «te toca»", () => {
    expect(status("347", ctx(2026, [sale("2026-02-10", "12345678Z", "Cliente pequeño", 100_000, 21_000)])).applies).toBe("maybe");
    expect(status("347", ctx(2026, [sale("2026-02-10", "12345678Z", "Cliente grande", 400_000, 84_000)])).applies).toBe("yes");
    expect(status("347", ctx(2026, [])).date).toBe("2027-03-01");
  });

  it("190: con retenciones practicadas sí toca aunque el perfil diga que no tiene empleados, y la hoja lo avisa", () => {
    const c = ctx(2026, [pro("2026-04-10")], NOW_2027, { ...profile, has_employees: false });
    const s = buildAnnualSheet("190", c);
    expect(s.notApplicable).toBeNull();
    expect(s.sections[0].parties).toHaveLength(1);
    expect(s.warnings.join(" ")).toContain("el modelo 190 sí te toca");
    expect(annualStatus("190", c, s).applies).toBe("yes");
    // Sin retenciones y sin empleados no consta ninguna obligación.
    const none = ctx(2026, [], NOW_2027, { ...profile, has_employees: false });
    expect(annualStatus("190", none, buildAnnualSheet("190", none)).applies).toBe("no");
  });

  it("las pendientes de pago de otro ejercicio no se cuentan en el aviso de la hoja", () => {
    const old = pro("2025-11-05", { payment_date: null, payment_status: "pending" });
    const sOld = buildAnnualSheet("190", ctx(2026, [old, pro("2026-04-10")]));
    expect(sOld.warnings.join(" ")).not.toContain("pendiente de pago");
    const sNow = buildAnnualSheet("190", ctx(2026, [pro("2026-05-05", { payment_date: null, payment_status: "pending" }), pro("2026-04-10")]));
    expect(sNow.warnings.join(" ")).toContain("pendiente de pago");
  });

  it("el estado de los parámetros es el real: 2026 pendiente de verificación, 2027 provisional", () => {
    expect(buildAnnualSheet("347", ctx(2026, [])).parameterStatus).toBe("pending_verification");
    const csv26 = annualSheetCsv(buildAnnualSheet("347", ctx(2026, [sale("2026-02-10", "12345678Z", "Cliente", 400_000, 84_000)])));
    expect(csv26).toContain("Pendientes de verificación final");
    expect(csv26).not.toContain("Definitivo");
    const now = new Date("2027-03-15T12:00:00Z");
    const csv27 = annualSheetCsv(buildAnnualSheet("347", ctx(2027, [sale("2027-02-10", "12345678Z", "Cliente", 400_000, 84_000)], now)));
    expect(csv27).toContain("Provisionales (pendientes de publicación)");
  });
});
