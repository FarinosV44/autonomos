/**
 * Prestador del servicio profesional (src/content/provider.ts) y REGLA DE PRIVACIDAD del titular (2026-12-03): la persona
 * colegiada se identifica solo como «Praetoria Abogados» y «abogado colegiado n.º 13.981 del ICAV». Su nombre y apellidos
 * no pueden aparecer en el código, los textos, la documentación, las migraciones ni las pruebas.
 *
 * Para no escribir los apellidos ni siquiera aquí, se comparan HUELLAS SHA-256 del texto normalizado (minúsculas, sin
 * tildes, palabras separadas por cualquier carácter que no sea letra o número): cada palabra y cada par de palabras
 * consecutivas de cada archivo se resumen y se buscan entre las huellas prohibidas.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ENGAGEMENT_LETTER_VERSION, insuranceValidUntil, PROFESSIONAL_PROVIDER, providerFacts, providerLine } from "@/content/provider";
import { SITE } from "@/content/site";

const root = path.resolve(import.meta.dirname, "../..");

/** Huellas de los apellidos (cada uno y los dos seguidos). No se pueden revertir a texto desde aquí. */
const FORBIDDEN_WORDS = new Set([
  "32292f76eda8ff965ac4a4a9d85ea208be518a5b4e271954541393a234f0aed3",
  "6ca879b0e26d002e180037ec58c256eb4c8a9e01024299a79779259d4445fd8a",
]);
/** Pares prohibidos, indexados por la huella de su primera palabra (así solo se resume el par cuando hace falta). */
const FORBIDDEN_PAIRS = new Map([["32292f76eda8ff965ac4a4a9d85ea208be518a5b4e271954541393a234f0aed3", new Set(["0c699c38a9130299357ebaf58c34fd4c47c6d7cfbbffcfab08583184e310e31c"])]]);

const memo = new Map<string, string>();
const sha = (s: string) => {
  let h = memo.get(s);
  if (!h) memo.set(s, (h = createHash("sha256").update(s).digest("hex")));
  return h;
};
const words = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** ¿Contiene el texto alguna palabra o par de palabras cuya huella esté en las listas? */
function containsForbidden(text: string, single: Set<string>, pairs: Map<string, Set<string>>): boolean {
  const w = words(text);
  for (let i = 0; i < w.length; i++) {
    const h = sha(w[i]);
    if (single.has(h)) return true;
    const next = pairs.get(h);
    if (next && i + 1 < w.length && next.has(createHash("sha256").update(`${w[i]} ${w[i + 1]}`).digest("hex"))) return true;
  }
  return false;
}

const TEXT = /\.(ts|tsx|js|mjs|cjs|json|md|mdx|sql|txt|html|css|yml|yaml|toml|xml|svg|webmanifest)$/i;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "test-results", "playwright-report", "coverage", "worktrees"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (TEXT.test(name) && st.size < 3_000_000) out.push(full);
  }
  return out;
}

describe("privacidad: el nombre de la persona colegiada no aparece en el repositorio", () => {
  it("el detector funciona (control con una huella de prueba, con tildes y mayúsculas)", () => {
    const single = new Set([sha("perez")]);
    const pairs = new Map([[sha("garcia"), new Set([sha("garcia lopez")])]]);
    expect(containsForbidden("Firmado: Ana PÉREZ", single, pairs)).toBe(true);
    expect(containsForbidden("de García-López, abogada", new Set(), pairs)).toBe(true);
    expect(containsForbidden("García Martínez", new Set(), pairs)).toBe(false);
    expect(containsForbidden("Perezoso y garcía", single, pairs)).toBe(false);
  });

  it("ningún archivo de texto de src/, docs/, supabase/, tests/, packages/, scripts/, public/ ni las instrucciones lo contiene", () => {
    const files = [
      ...["src", "docs", "supabase", "tests", "packages", "scripts", "public"].flatMap((d) => walk(path.join(root, d))),
      ...["CLAUDE.md", "package.json"].map((f) => path.join(root, f)),
    ];
    expect(files.length).toBeGreaterThan(200);
    const hits = files.filter((f) => containsForbidden(readFileSync(f, "utf8"), FORBIDDEN_WORDS, FORBIDDEN_PAIRS)).map((f) => path.relative(root, f));
    expect(hits, "Quita el nombre o los apellidos: identifica al profesional como «abogado colegiado n.º 13.981 del ICAV»").toEqual([]);
  }, 120_000);

  it("los datos del prestador no llevan DNI/NIF personal ni número de póliza", () => {
    const text = JSON.stringify(PROFESSIONAL_PROVIDER);
    expect(text).not.toMatch(/\b[0-9]{8}[A-Z]\b/); // DNI
    expect(text).not.toMatch(/\b[XYZ][0-9]{7}[A-Z]\b/); // NIE
    expect(text.toLowerCase()).not.toMatch(/p[oó]liza\s*(n\.?º|n[uú]m)/);
  });
});

describe("prestador del servicio profesional (LSSI art. 10.1.e y Ley 17/2009 art. 22)", () => {
  const facts = Object.fromEntries(providerFacts().map((f) => [f.label, f.value]));

  it("identifica al despacho y la colegiación sin nombre propio", () => {
    expect(PROFESSIONAL_PROVIDER.name).toBe("Praetoria Abogados");
    expect(PROFESSIONAL_PROVIDER.professional).toBe("abogado colegiado n.º 13.981 del Ilustre Colegio de Abogados de Valencia (ICAV)");
    expect(providerLine()).toContain("Praetoria Abogados");
    expect(facts["Colegio profesional"]).toBe("Ilustre Colegio de Abogados de Valencia (ICAV)");
    expect(facts["Profesional"]).toBe("Abogado colegiado n.º 13.981");
  });

  it("título académico, Estado que lo expidió y normas profesionales con enlace oficial", () => {
    expect(facts["Título académico"]).toBe("Licenciado en Derecho, expedido en España");
    const urls = PROFESSIONAL_PROVIDER.rules.map((r) => r.url);
    expect(urls).toContain("https://www.boe.es/buscar/act.php?id=BOE-A-2021-4568");
    expect(urls.some((u) => u.startsWith("https://www.abogacia.es/"))).toBe(true);
    expect(PROFESSIONAL_PROVIDER.rules.map((r) => r.name).join(" ")).toMatch(/Estatuto General de la Abogacía Española.*Código Deontológico/);
  });

  it("seguro de responsabilidad civil: aseguradora, cobertura y vigencia", () => {
    const s = facts["Seguro de responsabilidad civil profesional"];
    expect(s).toContain("XL Insurance Company SE, Sucursal en España (AXA XL)");
    expect(s).toContain("500.000 € por siniestro y en el agregado anual");
    expect(insuranceValidUntil()).toBe("01/07/2027");
    expect(s).toContain("Ley 17/2009");
  });

  it("domicilio profesional y versión de la hoja de encargo", () => {
    expect(facts["Domicilio profesional"]).toBe("Calle Pintor Francisco Ribalta, 4A, 46540 El Puig de Santa María, Valencia");
    expect(ENGAGEMENT_LETTER_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("no cambia quién opera la plataforma: los datos del titular del sitio siguen en SITE.provider", () => {
    expect(SITE.provider.email).toBe("comercial@asesoriafiscaldigital.es");
    expect(JSON.stringify(SITE.provider)).not.toContain("Praetoria Abogados");
  });
});
