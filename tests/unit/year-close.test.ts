import { describe, expect, it } from "vitest";
import { CIERRE_DEADLINES, CIERRE_ITEMS, CIERRE_PATH, CIERRE_SOURCES } from "@/content/cierre-ano";
import { CIERRE_GUIDE, CIERRE_LIST_HEADING } from "@/content/guides-cierre";
import { catalog } from "@/content/catalog";
import { inlineLinkPaths } from "@/lib/inline-links";
import { parseMarks } from "@/lib/use-checklist-progress";
import type { FixedAssetRow } from "@/lib/fixed-assets";
import type { InvoiceRow, ProfileRow } from "@/server/account";
import { assetCandidates, buildYearClose, closingYear, countTodo } from "@/server/cierre-ano";
import type { IssuedRow } from "@/server/trimestre";

const TODAY = "2026-12-02";
const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done",
  vat_regime: "general", estimation_mode: "directa_simplificada",
};
let n = 0;
const inv = (direction: "issued" | "received", date: string, base: number, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `i${n++}`, direction, number: null, issue_date: date, counterparty_name: null, concept: null,
  base_cents: base * 100, vat_rate: 21, vat_cents: base * 21, withholding_cents: 0, total_cents: base * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});
const issuedRow = (number: string, date: string, extra: Partial<IssuedRow> = {}): IssuedRow => ({ id: `e${n++}`, series: null, number, issue_date: date, payment_status: "paid", status: "confirmed", total_cents: 121_000, counterparty_name: "Cliente", ...extra });
const run = (invoices: InvoiceRow[], issued: IssuedRow[], over: { p?: ProfileRow; assets?: FixedAssetRow[]; today?: string } = {}) =>
  buildYearClose({ profile: over.p ?? profile, invoices, assets: over.assets ?? [], issued, issuedTruncated: false, year: 2026, today: over.today ?? TODAY });
const item = (c: ReturnType<typeof run>, id: string) => c.items.find((i) => i.id === id);

describe("buildYearClose: lista generada con los datos (cifras a mano)", () => {
  const asset = (invoiceId: string): FixedAssetRow => ({ id: "a1", invoice_id: invoiceId, name: "Portátil", kind: "equipos_informaticos", in_service_date: "2026-11-05", base_cents: 120_000, non_deductible_vat_cents: 0, units: 1, is_new: true, business_use_percent: 100, free_depreciation: true, double_coefficient: false, coefficient_percent: null });
  const laptop = inv("received", "2026-11-04", 1200, { category: "equipos" });
  const data = [
    inv("issued", "2026-02-10", 8000, { number: "F-1" }),
    inv("issued", "2026-05-10", 6000, { number: "F-2" }),
    inv("issued", "2026-08-10", 4000, { number: "F-4", payment_status: "pending", due_date: "2026-09-10" }),
    inv("issued", "2026-11-20", 1500, { status: "draft" }),
    inv("received", "2026-10-02", 900, { payment_status: "pending", due_date: "2026-11-15", deductibility: "pending_review" }),
    laptop,
    inv("received", "2026-11-22", 300, { status: "draft" }),
  ];
  const issued = [issuedRow("F-1", "2026-02-10"), issuedRow("F-2", "2026-05-10"), issuedRow("F-4", "2026-08-10", { payment_status: "pending" }), issuedRow("", "2026-11-20", { status: "draft" })];
  const c = run(data, issued);

  it("quedan 29 días y los ocho puntos aplicables a un autónomo en directa salen en orden", () => {
    expect(c.daysLeft).toBe(29);
    expect(c.items.map((i) => i.id)).toEqual(["revisar", "borradores", "cobros", "pagos", "bienes", "numeracion", "cuota", "enero"]);
  });

  it("gastos por revisar: 1 (los de otro año o anulados no cuentan)", () => {
    expect(item(c, "revisar")).toMatchObject({ status: "todo", title: "1 gasto por revisar" });
    const other = run([...data, inv("received", "2025-12-01", 50, { deductibility: "pending_review" }), inv("received", "2026-06-01", 50, { deductibility: "pending_review", status: "void" })], issued);
    expect(item(other, "revisar")!.title).toBe("1 gasto por revisar");
  });

  it("borradores: un ingreso y un gasto sin confirmar", () => {
    const b = item(c, "borradores")!;
    expect(b.status).toBe("todo");
    expect(b.title).toBe("2 borradores sin confirmar");
    expect(b.text).toContain("1 ingreso sin emitir");
    expect(b.text).toContain("1 gasto sin confirmar");
  });

  it("cobros y pagos pendientes: 4.840 € vencidos hace más de dos meses; 1.089 € por pagar", () => {
    const co = item(c, "cobros")!;
    expect(co.status).toBe("info");
    expect(co.title).toMatch(/^1 factura pendiente de cobro \(4\.?840,00/);
    expect(co.text).toContain("1 está vencida");
    expect(co.details?.[0]).toMatch(/F-4 .* vencida hace 83 días/); // 10-sep → 2-dic = 83 días
    const pa = item(c, "pagos")!;
    expect(pa.title).toMatch(/^1 factura pendiente de pago \(1\.?089,00/);
  });

  it("bienes: la compra de 1.200 € de equipos se sugiere; con el bien vinculado, desaparece", () => {
    expect(item(c, "bienes")).toMatchObject({ status: "todo", title: "1 compra que parece un bien por dar de alta" });
    expect(item(c, "bienes")!.action!.href).toContain(`factura=${laptop.id}#alta`);
    const linked = run(data, issued, { assets: [asset(laptop.id)] });
    expect(item(linked, "bienes")!.status).toBe("ok");
  });

  it("bienes: no se sugiere en módulos, ni una compra de 300 € justos, ni una de otra categoría", () => {
    const modulos = run(data, issued, { p: { ...profile, estimation_mode: "modulos", irpf_regime: "modulos" } });
    expect(item(modulos, "bienes")).toBeUndefined();
    expect(assetCandidates([inv("received", "2026-11-04", 300, { category: "equipos" })], [], 2026)).toEqual([]);
    expect(assetCandidates([inv("received", "2026-11-04", 301, { category: "equipos" })], [], 2026)).toHaveLength(1);
    expect(assetCandidates([inv("received", "2026-11-04", 5000, { category: "suministros" })], [], 2026)).toEqual([]);
    expect(assetCandidates([inv("received", "2026-11-04", 5000, { category: "equipos", status: "draft" })], [], 2026)).toEqual([]);
    expect(assetCandidates([inv("received", "2025-11-04", 5000, { category: "equipos" })], [], 2026)).toEqual([]);
    // «vehiculo» es combustible, renting y taller: nunca se sugiere como bien.
    expect(assetCandidates([inv("received", "2026-11-04", 900, { category: "vehiculo" })], [], 2026)).toEqual([]);
  });

  it("numeración: falta F-3 entre F-2 y F-4; los borradores no cuentan", () => {
    const g = item(c, "numeracion")!;
    expect(g).toMatchObject({ status: "todo", title: "1 salto en la numeración" });
    expect(g.details!.join(" ")).toMatch(/F-.*3/);
    const sinSalto = run(data, [issuedRow("F-1", "2026-02-10"), issuedRow("F-2", "2026-05-10"), issuedRow("F-3", "2026-08-10"), issuedRow("F-9", "2026-11-20", { status: "draft" })]);
    expect(item(sinSalto, "numeracion")!.status).toBe("ok");
    expect(item(run(data, [issuedRow("F-1", "2026-02-10")]), "numeracion")!.status).toBe("info");
  });

  it("cuota: sin base elegida pide indicarla; con base, compara con el motor (estado ok o por hacer, nunca silencio)", () => {
    expect(item(c, "cuota")).toMatchObject({ status: "info", title: expect.stringContaining("falta tu base") });
    const withBase = run(data, issued, { p: { ...profile, reta_base_monthly: 960.78 } });
    const q = item(withBase, "cuota")!;
    expect(q.title).not.toContain("falta tu base");
    expect(q.text).toMatch(/tramo/); // el motor compara con un tramo, no se limita a avisar
    expect(["ok", "todo"]).toContain(q.status);
  });

  it("cuota: tarifa plana, base fuera de rango y perfil que no es autónomo no quedan mal dirigidos", () => {
    const plana = run(data, issued, { p: { ...profile, reta_base_monthly: 960.78, flat_rate_until: "2027-03-01" } });
    expect(item(plana, "cuota")!.title).toContain("tarifa plana");
    const fuera = run(data, issued, { p: { ...profile, reta_base_monthly: 50 } });
    expect(item(fuera, "cuota")).toMatchObject({ status: "info", title: expect.stringContaining("no hemos podido compararla") });
    expect(item(run(data, issued, { p: { ...profile, entity_type: "particular" } }), "cuota")).toBeUndefined();
  });

  it("en enero el punto de la cuota no promete efectos del 1 de enero", () => {
    const ene = run(data, issued, { today: "2027-01-15" });
    expect(item(ene, "cuota")!.text).not.toMatch(/1 de enero/);
    expect(item(c, "cuota")!.text).toMatch(/1 de enero/);
  });

  it("una sociedad no recibe el punto de la cuota de autónomos", () => {
    expect(item(run(data, issued, { p: { ...profile, entity_type: "sociedad" } }), "cuota")).toBeUndefined();
  });

  it("módulos: el punto solo existe en estimación objetiva y cita el plazo y que la convalidación no consta", () => {
    const m = run(data, issued, { p: { ...profile, estimation_mode: "modulos", irpf_regime: "modulos" } });
    const mod = item(m, "modulos")!;
    expect(mod.status).toBe("todo");
    expect(mod.title).toContain("31 de diciembre de 2026");
    expect(mod.text).toContain("te quedan 29 días");
    expect(mod.text).toMatch(/no podemos confirmar que el Congreso haya convalidado/);
    expect(item(c, "modulos")).toBeUndefined();
    const last = run(data, issued, { p: { ...profile, estimation_mode: "modulos", irpf_regime: "modulos" }, today: "2026-12-31" });
    expect(item(last, "modulos")!.text).toContain("hoy es el último día");
    const late = run(data, issued, { p: { ...profile, estimation_mode: "modulos", irpf_regime: "modulos" }, today: "2027-01-05" });
    expect(item(late, "modulos")).toMatchObject({ status: "info", title: expect.stringContaining("ha terminado") });
  });

  it("plazos de enero: salen del calendario del motor (303 y 130 del 4T, trasladados)", () => {
    const e = item(c, "enero")!;
    const txt = e.details!.join("\n");
    expect(txt).toContain("Modelo 303 · IVA trimestral (4T 2026): hasta el 1 de febrero de 2027");
    expect(txt).toContain("Modelo 390 · Resumen anual del IVA (2026): hasta el 1 de febrero de 2027");
    expect(txt).toContain("Modelo 347 · Operaciones con terceros (2026): hasta el 1 de marzo de 2027 · según tu caso");
    expect(txt).toMatch(/Modelo 130/);
    expect(e.status).toBe("info");
  });

  it("recuento de pendientes: revisar, borradores, bienes, numeración (la cuota queda informativa sin base)", () => {
    expect(countTodo(c.items)).toBe(4);
  });

  it("una cuenta sin nada pendiente tiene los puntos accionables en ok", () => {
    const clean = run([inv("issued", "2026-03-10", 6000, { number: "F-1", payment_status: "paid" }), inv("issued", "2026-09-10", 5000, { number: "F-2", payment_status: "paid" })], [issuedRow("F-1", "2026-03-10"), issuedRow("F-2", "2026-09-10")]);
    for (const id of ["revisar", "borradores", "cobros", "pagos", "bienes", "numeracion"]) expect(item(clean, id)!.status, id).toBe("ok");
    expect(countTodo(clean.items)).toBe(0);
  });

  it("los detalles se recortan a diez y avisan del resto", () => {
    const many = Array.from({ length: 12 }, (_, k) => inv("received", "2026-03-01", 10 + k, { deductibility: "pending_review" }));
    const d = item(run(many, []), "revisar")!;
    expect(d.title).toBe("12 gastos por revisar");
    expect(d.details).toHaveLength(11);
    expect(d.details!.at(-1)).toBe("y 2 más");
  });
});

describe("closingYear: qué año se cierra y cuándo avisar", () => {
  it("diciembre: año en curso, con aviso y días hasta el 31", () => {
    expect(closingYear("2026-12-02")).toEqual({ year: 2026, show: true, daysLeft: 29 });
    expect(closingYear("2026-12-31")).toEqual({ year: 2026, show: true, daysLeft: 0 });
  });
  it("enero: se sigue cerrando el año anterior (4T por presentar), sin cuenta atrás", () => {
    expect(closingYear("2027-01-15")).toEqual({ year: 2026, show: true, daysLeft: null });
  });
  it("resto del año: sin aviso en el resumen", () => {
    expect(closingYear("2026-06-10").show).toBe(false);
    expect(closingYear("2026-11-30").show).toBe(false);
  });
});

describe("marcas guardadas en el navegador", () => {
  const valid = new Set(["a", "b"]);
  it("solo conserva ids válidos con valores booleanos", () => {
    expect(parseMarks(JSON.stringify({ a: true, b: false, c: true, x: "si" }), valid)).toEqual({ a: true, b: false });
  });
  it("tolera basura, nulos y tipos inesperados", () => {
    for (const raw of [null, "", "{no json", "[1,2]", "7", "null", '"texto"']) expect(parseMarks(raw, valid), String(raw)).toEqual({});
  });
});

describe("lista pública genérica", () => {
  const paths = new Set(catalog().map((e) => e.path));
  it("está en el catálogo como guía y con título y descripción dentro de los límites", () => {
    const e = catalog().find((x) => x.path === CIERRE_PATH)!;
    expect(e).toBeTruthy();
    expect(e.title.length).toBeLessThanOrEqual(60);
    expect(e.description.length).toBeGreaterThanOrEqual(80);
    expect(e.description.length).toBeLessThanOrEqual(155);
  });
  it("tiene once pasos con id único, plazo, lugar y fuente oficial (BOE o AEAT)", () => {
    expect(CIERRE_ITEMS).toHaveLength(11);
    expect(new Set(CIERRE_ITEMS.map((i) => i.id)).size).toBe(11);
    for (const i of CIERRE_ITEMS) {
      expect(i.when && i.where, i.id).toBeTruthy();
      expect(i.source.url, i.id).toMatch(/^https:\/\/(www\.boe\.es|sede\.agenciatributaria\.gob\.es)\//);
    }
    for (const s of CIERRE_SOURCES) expect(s.url).toMatch(/^https:\/\/(www\.boe\.es|sede\.agenciatributaria\.gob\.es)\//);
  });
  it("enlaza al catálogo, a la entrada del cierre y a la de gastos; nunca a /precios/", () => {
    const links = [
      ...CIERRE_ITEMS.flatMap((i) => [...inlineLinkPaths(i.detail), ...(i.link ? [i.link.href] : [])]),
      ...CIERRE_GUIDE.sections.flatMap((s) => [...s.body, ...(s.bullets ?? []), ...(s.steps ?? [])]).flatMap(inlineLinkPaths),
      ...CIERRE_GUIDE.faq.map((f) => f.a).flatMap(inlineLinkPaths),
      ...CIERRE_GUIDE.links!.map((l) => l.href),
    ];
    for (const l of links) expect(paths.has(l), l).toBe(true);
    expect(links.some((l) => l.startsWith("/precios"))).toBe(false);
    expect(links).toContain("/blog/cierre-ano-fiscal-autonomos/");
    expect(links).toContain("/blog/gastos-antes-fin-de-ano-autonomos/");
    expect(links).toContain("/calculadora-amortizacion/");
  });
  it("la sección de pasos que la pantalla sustituye por la lista existe y los plazos salen del motor", () => {
    expect(CIERRE_GUIDE.sections.some((s) => s.heading === CIERRE_LIST_HEADING)).toBe(true);
    expect(CIERRE_DEADLINES.length).toBeGreaterThan(0);
    expect(CIERRE_DEADLINES.every((d) => d.date >= "2027-01-01" && d.date < "2027-03-02")).toBe(true);
  });
  it("el estado de la convalidación del Real Decreto-ley 43/2026 se dice como no confirmado", () => {
    const t = JSON.stringify([CIERRE_ITEMS, CIERRE_GUIDE.faq]);
    expect(t).toMatch(/no consta/);
    expect(t).toMatch(/convalidaci/);
  });
  it("sin contenido de la otra marca", () => {
    const t = JSON.stringify([CIERRE_ITEMS, CIERRE_GUIDE]).toLowerCase();
    for (const banned of ["amazon", "marketplace", "ioss", "gpsr", "oss "]) expect(t, banned).not.toContain(banned);
  });
});
