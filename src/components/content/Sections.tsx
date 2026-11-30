import Link from "next/link";
import { SisterText } from "@/components/content/SisterReferral";
import type { ContentSection, ContentTable } from "@/content/tools";
import type { Crumb } from "@/components/seo/structured-data";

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

/** Secciones editoriales: párrafos, lista, pasos numerados y tabla. Va dentro de `.prosa`. */
export function ContentSections({ sections, context = "contenido" }: { sections: ContentSection[]; context?: string }) {
  return (
    <>
      {sections.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          {s.body.map((p) => (
            <p key={p}>{p}</p>
          ))}
          {s.steps && (
            <ol>
              {s.steps.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          )}
          {s.table && <ContentTableView table={s.table} />}
          {s.sisterLine && (
            <p data-testid="sister-line">
              <SisterText text={s.sisterLine} context={context} />
            </p>
          )}
          {s.bullets && (
            <ul>
              {s.bullets.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
