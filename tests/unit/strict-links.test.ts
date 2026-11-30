import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GLOSSARY } from "@/content/glossary";
import { GUIDES } from "@/content/guides";
import { PLANS } from "@/content/pricing";
import { SERVICES } from "@/content/services";
import { TOOLS } from "@/content/tools";
import { MIXED_USE_VAT, MIXED_USE_VAT_SHORT } from "@/content/vat-mixed-use";
import { inlineLinkPaths } from "@/lib/inline-links";
import { isStrictCspPath } from "@/lib/security/csp";

/**
 * Un <Link> de next/link desde una página pública (CSP laxa) a una ruta con política estricta hace una
 * navegación del lado del cliente: el documento sigue con la CSP laxa y la ruta estricta queda sin
 * proteger. Esos enlaces deben ser SiteLink (que usa <a>). Dentro de las propias rutas estrictas el
 * documento ya es estricto, así que allí no hace falta.
 */
const SRC = path.resolve(import.meta.dirname, "../../src");
const STRICT = "(?:app|admin|acceso|registro|recuperar|precios)";
// Carpetas cuyo documento ya lleva la política estricta (y SiteLink, que es quien decide).
const EXEMPT = [
  /[\\/]src[\\/]app[\\/]app[\\/]/,
  /[\\/]src[\\/]app[\\/]admin[\\/]/,
  /[\\/]src[\\/]app[\\/]\(public\)[\\/](acceso|registro|recuperar|precios)[\\/]/,
  /[\\/]src[\\/]components[\\/]app[\\/]/,
  /[\\/]src[\\/]components[\\/]auth[\\/]/,
  /[\\/]src[\\/]components[\\/]layout[\\/]SiteLink\.tsx$/,
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(name) ? [p] : [];
  });
}

/** <Link ... href="/ruta" | href={"/ruta"} | href={`/ruta`} ...> hacia una ruta estricta. */
export function findStrictLinks(source: string): string[] {
  const re = new RegExp(`<Link\\b[^>]*?\\bhref=(?:\\{\\s*)?["'\`]\\s*(?:https?://[^/"'\`]+)?/${STRICT}(?:[/?#"'\`]|$)[^>]*>`, "gs");
  return [...source.matchAll(re)].map((m) => m[0].slice(0, 100));
}

describe("enlaces a rutas estrictas", () => {
  it("el detector encuentra los casos que importan", () => {
    expect(findStrictLinks(`<Link href="/registro/" className="x">a</Link>`)).toHaveLength(1);
    expect(findStrictLinks(`<Link className="x" href={"/acceso/"}>a</Link>`)).toHaveLength(1);
    expect(findStrictLinks("<Link\n  href={`/app/suscripcion/?plan=${p}`}\n>a</Link>")).toHaveLength(1);
    expect(findStrictLinks(`<Link href="https://x.es/precios/">a</Link>`)).toHaveLength(1);
    expect(findStrictLinks(`<Link href="/herramientas/">a</Link>`)).toHaveLength(0);
    expect(findStrictLinks(`<Link href="/applet/">a</Link>`)).toHaveLength(0);
    expect(findStrictLinks(`<SiteLink href="/registro/">a</SiteLink>`)).toHaveLength(0);
  });

  it("ninguna página o componente público usa next/link hacia una ruta estricta", () => {
    const offenders = walk(SRC)
      .filter((f) => !EXEMPT.some((e) => e.test(f)))
      .flatMap((f) => findStrictLinks(readFileSync(f, "utf8")).map((hit) => `${path.relative(SRC, f)}: ${hit}`));
    expect(offenders, "usa SiteLink (src/components/layout/SiteLink.tsx) en lugar de <Link>").toEqual([]);
  });
});

describe("enlaces internos dentro de los textos de contenido", () => {
  // RichText los pinta con SiteLink, que usa <a> hacia rutas estrictas; aun así, el contenido editorial
  // (calculadoras, guías, pilares, glosario, servicios) no debe empujar a rutas con sesión desde un texto
  // corrido: para eso están los CTA. Si algún día hace falta, se decide a propósito.
  const sources: Record<string, unknown> = { TOOLS, GUIDES, GLOSSARY, SERVICES, PLANS, MIXED_USE_VAT, MIXED_USE_VAT_SHORT };
  it("el extractor ve enlaces reales en el contenido (control)", () => {
    const all = Object.values(sources).flatMap((v) => inlineLinkPaths(JSON.stringify(v)));
    expect(all.length).toBeGreaterThan(20);
  });
  it("ningún enlace [ancla](/ruta/) del contenido apunta a una ruta estricta", () => {
    const hits = Object.entries(sources).flatMap(([name, v]) =>
      inlineLinkPaths(JSON.stringify(v)).filter(isStrictCspPath).map((p) => `${name}: ${p}`),
    );
    expect(hits).toEqual([]);
  });
});
