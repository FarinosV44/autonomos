import { describe, expect, it } from "vitest";
import { KNOWLEDGE } from "@cuadra/fiscal-knowledge";
import { buildCalendar, calculateAmortization, calculateModelo130 } from "./engine-under-test";
import { BLOG_POSTS } from "@/content/blog-posts";
import { DECISIONES_FAQ } from "@/content/decisiones-2027";
import { GUIDES, getGuide } from "@/content/guides";
import { SITUATIONS } from "@/content/situations";
import { TOOLS } from "@/content/tools";
import { AMORT_SECTIONS } from "@/content/amortizacion";

/**
 * Correcciones normativas del contenido público (revisión de 2026-12-03). Cada bloque fija una regla contrastada en el BOE
 * (texto consolidado) o en la Sede de la AEAT para que no vuelva el error.
 */
const text = (v: unknown) => JSON.stringify(v);
const ALL_PUBLIC = text([GUIDES, BLOG_POSTS, TOOLS, SITUATIONS, DECISIONES_FAQ, AMORT_SECTIONS]);

describe("obligación de declarar la renta de un autónomo (art. 96.2 LIRPF, último párrafo)", () => {
  it("la guía de la renta dice que el alta en el RETA obliga a declarar siempre y no cita un art. 96.3 inexistente para el umbral de 1.000 €", () => {
    const renta = text(getGuide("renta-autonomo"));
    expect(renta).toMatch(/alta en el RETA[^"]*en cualquier caso/);
    expect(renta).toContain("art. 96.2 de la Ley del IRPF");
    expect(renta).not.toContain("art. 96.3");
    // El umbral de 1.000 € se presenta solo como excepción para quien no ha estado de alta en el RETA.
    expect(renta).toMatch(/1\.000 €[^"]*sin haber estado de alta en el RETA/);
  });

  it("ninguna página presenta el umbral de 1.000 € como límite general para un autónomo", () => {
    expect(ALL_PUBLIC).not.toMatch(/obligado a declarar si tus rendimientos[^"]*superan conjuntamente 1\.000 €/);
  });
});

describe("libertad de amortización de 300 € en estimación directa simplificada (art. 12.3.e LIS; manual de Renta de la AEAT)", () => {
  it("el motor aplica la libertad de amortización también en la simplificada, igual que en la normal", () => {
    const silla = { id: "s", name: "Silla", kind: "mobiliario" as const, inServiceDate: "2026-05-02", baseCents: 28_000 };
    const simp = calculateAmortization({ fiscalYear: 2026, mode: "simplificada", assets: [silla] }).result.assets[0]!;
    const norm = calculateAmortization({ fiscalYear: 2026, mode: "normal", assets: [silla] }).result.assets[0]!;
    expect(simp.method).toBe("free");
    expect(simp.yearDeductibleCents).toBe(28_000);
    expect(norm.method).toBe("free");
  });

  it("la calculadora explica que vale en las dos modalidades", () => {
    expect(text(AMORT_SECTIONS)).toContain("Vale en las dos modalidades de estimación directa, normal y simplificada");
  });
});

describe("colaborador social: art. 92 LGT (el art. 46 regula la representación)", () => {
  it("ninguna página atribuye la colaboración social solo al art. 46 de la LGT", () => {
    expect(ALL_PUBLIC).not.toMatch(/colaborador social[^"`]{0,40}\(art\. 46 de la Ley General Tributaria\)/);
    expect(ALL_PUBLIC).not.toMatch(/colaborador social y actúe en tu representación \(art\. 46/);
  });

  it("la guía de la gestoría cita el art. 92 para el colaborador social", () => {
    const g = text(getGuide("gestoria-autonomos"));
    expect(g).toContain("colaborador social (art. 92");
  });
});

describe("excepción del 70 % del modelo 130: solo actividades profesionales (art. 109.2 RIRPF)", () => {
  /** Todas las cadenas de texto del contenido público. */
  const leaves = (v: unknown, out: string[] = []): string[] => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => leaves(x, out));
    else if (v && typeof v === "object") Object.values(v).forEach((x) => leaves(x, out));
    return out;
  };

  it("cada texto que menciona la excepción del 70 % con retención la limita a profesionales (o a agrícolas y forestales, art. 109.3 y 109.4)", () => {
    const engineTexts = calculateModelo130({ fiscalYear: 2026, quarter: 4, cumulativeIncome: 40_000, cumulativeExpenses: 4_000, previousPayments: 6_000 }).limitations;
    const mentions = leaves([GUIDES, BLOG_POSTS, TOOLS, SITUATIONS, DECISIONES_FAQ, KNOWLEDGE, engineTexts]).filter((s) => /70 %/.test(s) && /retenci/.test(s) && !/cotizaci|contingencias/.test(s));
    expect(mentions.length).toBeGreaterThan(5);
    for (const s of mentions) {
      expect(s, s).toMatch(/profesional|agrícol/);
      expect(s, s).not.toMatch(/típico de profesionales/);
    }
  });
});

describe("plazos trimestrales y de domiciliación", () => {
  it("la guía trimestral no dice que el plazo de domiciliación termine «normalmente el día 15»", () => {
    const g = text(getGuide("autonomos/declaracion-trimestral"));
    expect(g).not.toContain("normalmente el día 15");
    expect(g).toContain("el 27 para el 303 y el 130");
  });

  it("el calendario del motor tampoco lo dice", () => {
    expect(text(buildCalendar({ year: 2027, vat: true }).limitations)).not.toContain("normalmente el día 15");
  });
});

describe("renuncia a módulos: no se aconseja esperar a la convalidación más allá del 31/12", () => {
  it("ni el cierre de año ni las decisiones de 2027 recomiendan esperar a la convalidación", () => {
    const cierre = text(getGuide("cierre-de-ano-autonomos"));
    for (const t of [cierre, text(DECISIONES_FAQ)]) {
      expect(t).not.toMatch(/[Cc]onviene esperar/);
      expect(t).toContain("31 de diciembre de 2026");
      // La renuncia tácita con el primer pago fraccionado de 2027 sigue abierta (art. 33.1.b RIRPF); la revocación vence el 31/12.
      expect(t).toContain("art. 33.1.b del Reglamento del IRPF");
    }
  });
});

describe("exonerados del modelo 390 (Orden EHA/3111/2009, art. 1; art. 71.1 RIVA; arts. 129 y 154 LIVA)", () => {
  it("el post de enero incluye a quien no presenta el 303 (exentas, REAGP y recargo de equivalencia) y el SII", () => {
    const enero = text(BLOG_POSTS.find((p) => p.slug === "declaraciones-enero-cuarto-trimestre"));
    for (const s of ["operaciones exentas", "agricultura, ganadería y pesca", "recargo de equivalencia", "SII"]) expect(enero).toContain(s);
  });
});
