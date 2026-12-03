/**
 * Prestador del servicio profesional (src/content/provider.ts) y REGLA DE PRIVACIDAD del titular (2026-12-03): la persona
 * colegiada se identifica solo como «Praetoria Abogados» y «abogado colegiado n.º 13.981 del ICAV». Su nombre y apellidos
 * no pueden aparecer en el código, los textos, la documentación, las migraciones ni las pruebas.
 *
 * Para no escribir los apellidos ni siquiera aquí, se comparan HUELLAS SHA-256 del texto normalizado (minúsculas, sin
 * tildes, tokens alfanuméricos). Se buscan también como SUBCADENA dentro de cada token (p. ej. pegados a cifras o a otras
 * letras): para cada longitud prohibida se recorre el token con una suma de códigos de carácter (filtro barato) y solo
 * cuando coincide se calcula la huella. Se excluye, por su huella, el identificador público del repositorio en GitHub
 * (la cuenta del titular), que contiene uno de los apellidos y no identifica a la persona en el servicio.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ENGAGEMENT_LETTER_VERSION, insuranceValidUntil, PROFESSIONAL_PROVIDER, providerFacts, providerLine } from "@/content/provider";
import { SITE } from "@/content/site";

const root = path.resolve(import.meta.dirname, "../..");

interface Forbidden {
  len: number;
  /** Suma de los códigos de carácter (filtro previo; no permite reconstruir la palabra). */
  sum: number;
  hash: string;
}
/** Los dos apellidos, normalizados. */
const FORBIDDEN: Forbidden[] = [
  { len: 7, sum: 754, hash: "32292f76eda8ff965ac4a4a9d85ea208be518a5b4e271954541393a234f0aed3" },
  { len: 6, sum: 633, hash: "6ca879b0e26d002e180037ec58c256eb4c8a9e01024299a79779259d4445fd8a" },
];
/** Tokens permitidos aunque contengan un apellido: el identificador del repositorio (usuario de GitHub del titular). */
const ALLOWED_TOKENS = new Set(["183c71e075713ecaa4d059a50f1d2f0f59778912ff766486705970c00479c429"]);

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const tokens = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4);

function forbiddenFingerprint(word: string): Forbidden {
  return { len: word.length, sum: [...word].reduce((a, c) => a + c.charCodeAt(0), 0), hash: sha(word) };
}

/** ¿Contiene el texto, como token o dentro de un token, alguna palabra prohibida? */
function containsForbidden(text: string, forbidden: Forbidden[], allowed: Set<string> = new Set()): boolean {
  for (const t of tokens(text)) {
    for (const f of forbidden) {
      if (t.length < f.len) continue;
      let sum = 0;
      for (let i = 0; i < t.length; i++) {
        sum += t.charCodeAt(i);
        if (i >= f.len) sum -= t.charCodeAt(i - f.len);
        if (i >= f.len - 1 && sum === f.sum && sha(t.slice(i - f.len + 1, i + 1)) === f.hash && !allowed.has(sha(t))) return true;
      }
    }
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
  it("el detector funciona (control con una palabra de prueba: tildes, mayúsculas, subcadenas y excepciones)", () => {
    const f = [forbiddenFingerprint("perez")];
    expect(containsForbidden("Firmado: Ana PÉREZ", f)).toBe(true);
    expect(containsForbidden("usuario anaperez2026 en la web", f)).toBe(true);
    expect(containsForbidden("Ana_Pérez99", f)).toBe(true);
    expect(containsForbidden("Pere y Zaragoza", f)).toBe(false);
    expect(containsForbidden("cuenta perezv44/repo", f, new Set([sha("perezv44")]))).toBe(false);
    expect(containsForbidden("cuenta perezv44/repo y Ana Pérez", f, new Set([sha("perezv44")]))).toBe(true);
  });

  it("ningún archivo de texto de src/, docs/, supabase/, tests/, packages/, scripts/, public/ ni las instrucciones lo contiene", () => {
    const files = [
      ...["src", "docs", "supabase", "tests", "packages", "scripts", "public"].flatMap((d) => walk(path.join(root, d))),
      ...["CLAUDE.md", "package.json"].map((f) => path.join(root, f)),
    ];
    expect(files.length).toBeGreaterThan(200);
    const hits = files.filter((f) => containsForbidden(readFileSync(f, "utf8"), FORBIDDEN, ALLOWED_TOKENS)).map((f) => path.relative(root, f));
    expect(hits, "Quita el nombre o los apellidos: identifica al profesional como «abogado colegiado n.º 13.981 del ICAV»").toEqual([]);
  }, 120_000);

  it("los datos del prestador no llevan DNI/NIF personal ni número de póliza", () => {
    const text = JSON.stringify(PROFESSIONAL_PROVIDER);
    expect(text).not.toMatch(/\b[0-9]{8}[A-Z]\b/); // DNI
    expect(text).not.toMatch(/\b[XYZ][0-9]{7}[A-Z]\b/); // NIE
    expect(text.toLowerCase()).not.toMatch(/p[oó]liza\s*(n\.?º|n[uú]m)/);
  });
});

describe("prestador del servicio profesional (LSSI art. 10.1 y Ley 17/2009 art. 22)", () => {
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

  it("sociedad prestadora: denominación social y NIF de la empresa (LSSI art. 10.1.a y e)", () => {
    expect(facts["Denominación social y NIF"]).toBe("PRAETORIA SL, NIF B21810452");
    expect(PROFESSIONAL_PROVIDER.name).toBe("Praetoria Abogados");
  });

  it("seguro: póliza individual del letrado, ámbito y contacto oficial de la aseguradora", () => {
    expect(facts["Seguro de responsabilidad civil profesional"]).toContain("póliza individual del abogado colegiado n.º 13.981");
    expect(facts["Ámbito territorial del seguro"]).toBe("según póliza; a disposición del cliente");
    expect(facts["Contacto de la aseguradora"]).toBe("https://axaxl.com/es");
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
