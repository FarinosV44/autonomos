import { describe, expect, it } from "vitest";
import { getCalculator } from "@cuadra/tax-engine";
import { catalog } from "@/content/catalog";
import { GUIDES } from "@/content/guides";
import { SERVICES } from "@/content/services";
import { MODEL_TOOLS, TOOLS, defaultValues, getTool, toolPath } from "@/content/tools";
import { upcomingDeadlines } from "@/lib/deadlines";

describe("Catálogo de herramientas", () => {
  it("cada herramienta calcula con sus valores por defecto", () => {
    for (const t of TOOLS) {
      const calc = getCalculator(t.calculatorId);
      expect(calc, t.slug).toBeTruthy();
      expect(() => calc!.run(defaultValues(t)), t.slug).not.toThrow();
    }
  });
  it("las herramientas relacionadas existen", () => {
    for (const t of TOOLS) for (const r of t.related) expect(getTool(r), `${t.slug} → ${r}`).toBeTruthy();
  });
  it("la calculadora de IVA es la simple y el simulador del 303 vive en /modelos/", () => {
    expect(getTool("calculadora-iva")!.calculatorId).toBe("vat");
    expect(toolPath("calculadora-iva")).toBe("/calculadora-iva/");
    expect(getTool("modelo-303")!.calculatorId).toBe("modelo-303");
    expect(toolPath("modelo-303")).toBe("/modelos/modelo-303/");
    expect(MODEL_TOOLS().map((t) => t.model)).toEqual(["111", "115", "130", "131", "303", "347", "390"]);
    expect(toolPath("calculadora-factura")).toBe("/calculadora-factura/");
  });
});

describe("SEO: títulos y descripciones (SEO-STRATEGY §2.1)", () => {
  const entries = catalog();
  it("rutas únicas y con barra final", () => {
    const paths = entries.map((e) => e.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(p).toMatch(/^\/([a-z0-9-]+\/)*$/);
  });
  it("títulos de herramientas, modelos y guías de 60 caracteres o menos", () => {
    for (const e of entries.filter((x) => ["herramienta", "modelo", "guia", "glosario", "seccion"].includes(x.kind))) {
      expect(e.title.length, `${e.path}: ${e.title}`).toBeLessThanOrEqual(60);
    }
  });
  it("meta descriptions de 155 caracteres o menos", () => {
    for (const e of entries) expect(e.description.length, `${e.path}: ${e.description}`).toBeLessThanOrEqual(155);
  });
  it("incluye las páginas nuevas", () => {
    const paths = entries.map((e) => e.path);
    for (const p of ["/modelos/", "/modelos/modelo-303/", "/modelos/modelo-390/", "/modelos/modelo-347/", "/modelos/modelo-111/", "/modelos/modelo-115/", "/tarifa-plana-autonomos/", "/calculadora-factura/", "/alta-autonomo/", "/baja-autonomo/"]) expect(paths).toContain(p);
  });
});

describe("Correcciones de la revisión", () => {
  const text = (slug: string) => JSON.stringify(getTool(slug));
  it("347: módulos y simplificado declaran las compras del libro de facturas recibidas", () => {
    expect(text("modelo-347")).not.toContain("por las que emitan factura");
    expect(text("modelo-347")).toContain("libro registro de facturas recibidas");
  });
  it("390: exoneración con «y/o» y «solo en territorio común»", () => {
    expect(text("modelo-390")).toContain("y/o");
    expect(text("modelo-390")).toContain("territorio común");
  });
  it("el alta ya no menciona el modelo 037 como vigente", () => {
    expect(SERVICES.find((s) => s.id === "alta-autonomo")!.summary).not.toContain("037");
  });
  it("baja en el RETA: seis días naturales (art. 32.3.2.º RD 84/1996) y sin los 60 días de antelación", () => {
    const baja = JSON.stringify(GUIDES.find((g) => g.slug === "baja-autonomo"));
    expect(baja).toContain("seis días naturales");
    expect(baja).toContain("32.3");
    expect(baja).not.toContain("60 días");
  });
  it("derivación a ECC en IVA y 303: una línea contextual, no la caja completa", () => {
    for (const slug of ["calculadora-iva", "modelo-303"]) expect(getTool(slug)).not.toHaveProperty("sisterReferral");
    expect(getTool("calculadora-iva")!.explanation.some((s) => s.table && s.sisterLine)).toBe(true);
    expect(getTool("modelo-303")!.faq.some((f) => f.sister)).toBe(true);
  });
});

describe("Modelos 111 y 115 y tarifa plana", () => {
  const text = (slug: string) => JSON.stringify(getTool(slug));
  it("las páginas existen en las rutas previstas y con el motor", () => {
    expect(toolPath("modelo-111")).toBe("/modelos/modelo-111/");
    expect(toolPath("modelo-115")).toBe("/modelos/modelo-115/");
    expect(toolPath("tarifa-plana-autonomos")).toBe("/tarifa-plana-autonomos/");
    expect(getTool("modelo-111")!.calculatorId).toBe("modelo-111");
    expect(getTool("modelo-115")!.calculatorId).toBe("modelo-115");
    expect(getTool("tarifa-plana-autonomos")!.calculatorId).toBe("flat-rate");
  });
  it("111: tipos del 15 % y 7 % del art. 95.1 RIRPF y casillas oficiales", () => {
    expect(text("modelo-111")).toContain("95.1");
    expect(text("modelo-111")).toContain("15 %");
    expect(text("modelo-111")).toContain("7 %");
    expect(text("modelo-111")).toContain("190");
  });
  it("111: el 7 % no es solo de inicio de actividad (art. 95.1) y los tipos se reducen en Ceuta y Melilla", () => {
    const t = text("modelo-111");
    expect(t).toContain("recaudadores municipales");
    expect(t).toContain("Loterías");
    expect(t).toContain("68.4");
    expect(getTool("modelo-111")!.fields.some((f) => f.name === "ceutaMelilla")).toBe(true);
  });
  it("tarifa plana: los años sin alta se cuentan desde la baja y el MEI no se incluye en el ahorro", () => {
    const t = text("tarifa-plana-autonomos");
    expect(t).toContain("última baja");
    expect(t).toContain("no está bonificado");
    expect(t).not.toContain("art. 38 ter.5) por el tipo");
    expect(t).not.toContain("Cuota ordinaria con la base mínima");
    expect(getTool("tarifa-plana-autonomos")!.fields.map((f) => f.name)).toContain("timeWithoutAlta");
    expect(getTool("tarifa-plana-autonomos")!.fields.map((f) => f.name)).not.toContain("previousAlta");
  });
  it("115: 19 % sin IVA y supuestos sin retención del art. 75.3.g", () => {
    expect(text("modelo-115")).toContain("19 %");
    expect(text("modelo-115")).toContain("75.3.g");
    expect(text("modelo-115")).toContain("900");
    expect(text("modelo-115")).toContain("180");
  });
  it("tarifa plana: cita el art. 38 ter y declara que la cuantía de 2026 no está confirmada", () => {
    const t = text("tarifa-plana-autonomos");
    expect(t).toContain("38 ter");
    expect(t).toContain("disposición transitoria quinta");
    expect(t).toContain("no hemos podido confirmar");
  });
  it("no tratan temas de European Commerce Compliance", () => {
    const all = (text("modelo-111") + text("modelo-115") + text("tarifa-plana-autonomos")).toLowerCase();
    for (const banned of ["amazon", "marketplace", "ioss", "gpsr", "epr ", "oss "]) expect(all).not.toContain(banned);
  });
  it("111 y 115 tienen plazos desde el calendario del motor", () => {
    expect(upcomingDeadlines("111", "2026-11-30")[0]).toMatchObject({ period: "4T 2026", date: "2027-01-20" });
    expect(upcomingDeadlines("115", "2026-11-30")[0]).toMatchObject({ period: "4T 2026", date: "2027-01-20" });
    expect(upcomingDeadlines("190", "2026-11-30")[0]).toMatchObject({ date: "2027-02-01" });
  });
});

describe("Guías", () => {
  it("citan fuentes oficiales (BOE, AEAT o Seguridad Social)", () => {
    for (const g of GUIDES) {
      expect(g.sources.length).toBeGreaterThan(3);
      for (const s of g.sources) expect(s.url).toMatch(/^https:\/\/(www\.boe\.es|sede\.agenciatributaria\.gob\.es|portal\.seg-social\.gob\.es|www\.seg-social\.es)\//);
    }
  });
  // Cambio de requisito (2026-12-03): el titular abre los servicios; se contratan con hoja de encargo.
  it("los servicios de alta y baja existen, están abiertos y van con hoja de encargo", () => {
    for (const g of GUIDES) {
      const s = SERVICES.find((x) => x.id === g.serviceId);
      expect(s, g.slug).toBeTruthy();
      expect(s!.active).toBe(true);
      expect(s!.requiresEngagementLetter).toBe(true);
    }
  });
  it("no tratan temas de European Commerce Compliance", () => {
    const text = JSON.stringify(GUIDES).toLowerCase();
    for (const banned of ["amazon", "marketplace", "oss", "ioss", "gpsr", "epr "]) expect(text).not.toContain(banned);
  });
});

describe("Plazos de los modelos", () => {
  it("salen del calendario del motor", () => {
    expect(upcomingDeadlines("390", "2026-11-30")[0]).toMatchObject({ date: "2027-02-01", period: "2026" });
    expect(upcomingDeadlines("347", "2026-11-30")[0]).toMatchObject({ date: "2027-03-01" });
    expect(upcomingDeadlines("303", "2026-11-30")[0]).toMatchObject({ period: "4T 2026", date: "2027-02-01" });
    expect(upcomingDeadlines("303", "2026-11-30", 2)).toHaveLength(2);
  });
  it("fuera del rango del calendario no inventa fechas", () => {
    expect(upcomingDeadlines("303", "2031-01-01")).toEqual([]);
  });
});
