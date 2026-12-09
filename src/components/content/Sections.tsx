import Link from "next/link";
import { Fragment } from "react";
import { SisterText } from "@/components/content/SisterReferral";
import { SiteLink } from "@/components/layout/SiteLink";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import type { ContentSection, ContentTable } from "@/content/tools";
import type { Crumb } from "@/components/seo/structured-data";
import { inlineLinkRegex } from "@/lib/inline-links";

/** Nombre del despacho dentro del texto convertido en enlace a su web. */
function FirmText({ text, path }: { text: string; path: string }) {
  const name = PROFESSIONAL_PROVIDER.name;
  const at = text.lastIndexOf(name);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <a href={`${PROFESSIONAL_PROVIDER.web}${path}`}>{name}</a>
      {text.slice(at + name.length)}
    </>
  );
}

/** Convierte los enlaces internos [ancla](/ruta/) de un texto en enlaces (SiteLink: <a> si el destino es una ruta con CSP estricta; ver @/lib/inline-links). El resto del texto no se toca. */
export function RichText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(inlineLinkRegex())) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(
      <SiteLink key={`${at}-${m[2]}`} href={m[2]}>
        {m[1]}
      </SiteLink>,
    );
    last = at + m[0].length;
  }
  if (last === 0) return <>{text}</>;
  if (last < text.length) parts.push(text.slice(last));
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>{p}</Fragment>
      ))}
    </>
  );
}

/** Migas de pan visibles (las de JSON-LD salen de la misma lista). */
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Migas de pan" className="text-sm text-tinta-3">
      <ol className="flex flex-wrap gap-1">
        {crumbs.map((c, i) => (
          <li key={c.href} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden>/</span>}
            {i < crumbs.length - 1 ? (
              <Link href={c.href} className="hover:text-tinta">
                {c.label}
              </Link>
            ) : (
              <span aria-current="page">{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function ContentTableView({ table }: { table: ContentTable }) {
  return (
    <div className="my-4 overflow-x-auto" tabIndex={0} role="region" aria-label={table.caption}>
      <table className="w-full min-w-[32rem] border-collapse text-left text-[0.95rem]">
        <caption className="mb-2 text-left text-sm text-tinta-3">{table.caption}</caption>
        <thead>
          <tr className="border-b border-linea">
            {table.head.map((h) => (
              <th key={h} scope="col" className="py-2 pr-4 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.join("|")} className="border-b border-linea-suave align-top">
              {r.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="py-2 pr-4 font-normal">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className="py-2 pr-4">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Secciones editoriales: párrafos, lista, pasos numerados y tabla. Va dentro de `.prosa` o `.articulo`. */
export function ContentSections({ sections, context = "contenido", anchors }: { sections: ContentSection[]; context?: string; anchors?: string[] }) {
  return (
    <>
      {sections.map((s, i) => (
        <section key={s.heading} id={anchors?.[i]}>
          <h2>{s.heading}</h2>
          {s.body.map((p) => (
            <p key={p}><RichText text={p} /></p>
          ))}
          {s.steps && (
            <ol>
              {s.steps.map((x) => (
                <li key={x}><RichText text={x} /></li>
              ))}
            </ol>
          )}
          {s.table && <ContentTableView table={s.table} />}
          {s.firmLine && (
            <p data-testid="firm-line">
              <FirmText text={s.firmLine.text} path={s.firmLine.path} />
            </p>
          )}
          {s.firmCta && (
            <p data-testid="firm-cta">
              <a href={`${PROFESSIONAL_PROVIDER.web}${s.firmCta.path}`} className="font-semibold">
                {s.firmCta.label}
              </a>
            </p>
          )}
          {s.sisterLine && (
            <p data-testid="sister-line">
              <SisterText text={s.sisterLine} context={context} />
            </p>
          )}
          {s.bullets && (
            <ul>
              {s.bullets.map((x) => (
                <li key={x}><RichText text={x} /></li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
