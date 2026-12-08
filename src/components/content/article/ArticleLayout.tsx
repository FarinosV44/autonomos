import Link from "next/link";
import { Isotipo } from "@/components/brand/Logo";
import { Breadcrumbs, ContentSections, RichText } from "@/components/content/Sections";
import { ArticleCard, type ArticleCardData } from "@/components/content/article/ArticleCard";
import { SiteLink } from "@/components/layout/SiteLink";
import { JsonLd } from "@/components/seo/JsonLd";
import type { Crumb } from "@/components/seo/structured-data";
import { Icon } from "@/components/ui/Icon";
import { BLOG_AUTHOR } from "@/content/blog";
import type { ContentSection } from "@/content/tools";
import { RESERVED_ANCHORS, sectionAnchors } from "@/lib/article";
import { formatDate } from "@/lib/format";

export type ArticleLink = { href: string; label: string };
export type TocItem = { id: string; label: string };
export interface ArticleCta {
  href: string;
  /** Texto del botón. */
  label: string;
  /** Frase corta que acompaña al botón. */
  text: string;
}

/** Con menos de este número de apartados (o de palabras) la pieza es corta y no lleva índice. */
const TOC_MIN_ITEMS = 4;
const TOC_MIN_WORDS = 550;

/**
 * Índice de apartados: enlaces de ancla, sin JavaScript. Plegable en móvil y pegajoso en escritorio.
 * Guías (`rail` apagado): «En esta página», tarjeta a la derecha con los apartados numerados.
 * Blog (`rail`): «En este artículo», lista vertical simple con borde izquierdo, a la izquierda del texto.
 */
export function ArticleToc({ items, variant, title = "En esta página", rail = false }: { items: TocItem[]; variant: "mobile" | "desktop"; title?: string; rail?: boolean }) {
  const list = rail ? (
    <ol className="border-l border-linea">
      {items.map((t) => (
        <li key={t.id}>
          <a href={`#${t.id}`} className="-ml-px block border-l-2 border-transparent py-1.5 pl-4 pr-2 text-[0.9375rem] leading-snug text-tinta-2 underline-offset-4 hover:border-cuadra hover:text-cuadra-oscuro hover:underline">
            {t.label}
          </a>
        </li>
      ))}
    </ol>
  ) : (
    <ol className="space-y-0.5 text-[0.9375rem]">
      {items.map((t, i) => (
        <li key={t.id}>
          <a href={`#${t.id}`} className="flex gap-2.5 rounded-md px-2 py-1.5 text-tinta-2 underline-offset-4 hover:bg-cuadra-claro hover:text-cuadra-oscuro hover:underline">
            <span aria-hidden className="w-5 shrink-0 text-right text-tinta-3 tabular-nums">
              {i + 1}
            </span>
            <span>{t.label}</span>
          </a>
        </li>
      ))}
    </ol>
  );
  if (variant === "mobile") {
    return (
      <nav aria-label={title} className="mb-8 lg:hidden no-print">
        <details className="group rounded-xl border border-linea bg-blanco">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 font-semibold [&::-webkit-details-marker]:hidden">
            <span>{title}</span>
            <Icon name="chevronDown" className="size-5 shrink-0 text-tinta-3 transition-transform group-open:rotate-180" />
          </summary>
          <div className={`border-t border-linea-suave ${rail ? "p-3" : "p-2"}`}>{list}</div>
        </details>
      </nav>
    );
  }
  if (rail) {
    return (
      <nav aria-label={title} className="hidden lg:col-start-1 lg:row-start-1 lg:block no-print">
        <div className="sticky top-24 max-h-[calc(100dvh-8rem)] overflow-y-auto pr-2">
          <p className="pb-3 text-xs font-bold uppercase tracking-wider text-tinta-3">{title}</p>
          {list}
        </div>
      </nav>
    );
  }
  return (
    <nav aria-label={title} className="hidden lg:col-start-2 lg:row-start-1 lg:block no-print">
      <div className="sticky top-24 max-h-[calc(100dvh-8rem)] overflow-y-auto rounded-xl border border-linea bg-blanco p-3 shadow-[var(--shadow-card)]">
        <p className="px-2 pb-2 pt-1 text-xs font-bold uppercase tracking-wider text-tinta-3">{title}</p>
        {list}
      </div>
    </nav>
  );
}

/** Tarjeta de llamada a la acción del final (fondo marino de la marca). Los botones van como hijos. */
export function CtaCard({ title, children, actions, testId }: { title: string; children: React.ReactNode; actions: React.ReactNode; testId?: string }) {
  return (
    <aside aria-labelledby="cta-final" className="mt-14 overflow-hidden rounded-2xl bg-marino p-6 text-white shadow-[var(--shadow-pop)] sm:p-8" data-testid={testId}>
      <div className="flex items-start gap-4">
        <Isotipo size={40} quarter={4} className="mt-1 hidden shrink-0 sm:block" />
        <div className="min-w-0">
          <p id="cta-final" className="text-2xl font-[750] leading-tight text-white">
            {title}
          </p>
          <div className="mt-3 space-y-3 text-[1.0625rem] leading-relaxed text-white/85">{children}</div>
          <div className="mt-6 flex flex-wrap gap-3">{actions}</div>
        </div>
      </div>
    </aside>
  );
}

export const ctaPrimary = "btn btn-claro focus-visible:outline-white";
export const ctaSecondary = "btn btn-contorno-claro focus-visible:outline-white";

export interface ArticleLayoutProps {
  /**
   * `guide` (por defecto): titular sobre fondo claro, franja editorial e índice a la derecha.
   * `blog`: banda de marca de ancho completo (categoría, titular y firma), índice «En este artículo» a la izquierda y
   * caja de autoría con la entradilla.
   */
  variant?: "guide" | "blog";
  /** Solo `blog`: destino de la insignia de categoría de la banda (su página de categoría). */
  categoryHref?: string;
  crumbs: Crumb[];
  jsonLd: object[];
  h1: string;
  lead: string;
  /** Categoría o tipo de pieza (franja editorial). */
  category: string;
  publishedAt: string;
  reviewedAt: string;
  reviewedLabel?: string;
  readingMinutes: number;
  wordCount: number;
  cta: ArticleCta;
  /** Contenido propio de la página antes de las secciones (lista interactiva, aviso…) y su entrada en el índice. */
  intro?: React.ReactNode;
  introToc?: TocItem[];
  sections: ContentSection[];
  sectionContext: string;
  faq?: Array<{ q: string; a: string }>;
  sources: Array<{ title: string; url: string }>;
  consultedAt?: string;
  ctaCard: React.ReactNode;
  /** Bloque «¿Prefieres que lo revise un asesor?» (AdvisorCta), tras la tarjeta final. */
  advisor?: React.ReactNode;
  moreReading: ArticleCardData[];
  /** Grupos de enlaces a guías, modelos y calculadoras (anclas descriptivas). */
  relatedGroups: Array<{ title: string; items: ArticleLink[] }>;
}

/** Bloque «Sigue leyendo» y guías relacionadas, común a las dos variantes. */
function ArticleMore({ moreReading, relatedGroups }: Pick<ArticleLayoutProps, "moreReading" | "relatedGroups">) {
  if (moreReading.length === 0 && relatedGroups.length === 0) return null;
  return (
    <div className="mt-16 border-t border-linea pt-10 no-print">
      {moreReading.length > 0 && (
        <section aria-labelledby="sigue-leyendo">
          <h2 id="sigue-leyendo" className="text-2xl font-[750]">
            Sigue leyendo
          </h2>
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {moreReading.map((c) => (
              <li key={c.href}>
                <ArticleCard {...c} headingLevel={3} as="div" />
              </li>
            ))}
          </ul>
        </section>
      )}
      {relatedGroups.length > 0 && (
        <nav aria-label="Guías y herramientas relacionadas" className={moreReading.length > 0 ? "mt-12" : ""}>
          <h2 className="text-2xl font-[750]">Guías y herramientas relacionadas</h2>
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            {relatedGroups.map((g) => (
              <section key={g.title} className="rounded-xl border border-linea bg-blanco p-5">
                <h3 className="text-base font-bold">{g.title}</h3>
                <ul className="mt-3 space-y-1">
                  {g.items.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="group flex items-start gap-2 rounded-md py-1.5 text-cuadra-oscuro underline-offset-4 hover:text-cuadra hover:underline">
                        <Icon name="arrowRight" className="mt-1 size-4 shrink-0 text-tinta-3 transition-transform group-hover:translate-x-0.5" />
                        <span>{l.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

/**
 * Plantilla común de artículo para las entradas del blog y las guías. Solo CSS y anclas: ningún JavaScript de cliente.
 * - Guías (`variant="guide"`, por defecto): migas, titular con entradilla, franja editorial (autoría, revisión, categoría y
 *   lectura), índice a la derecha en las piezas largas, CTA arriba y al final, fuentes, «Sigue leyendo» y guías relacionadas.
 * - Blog (`variant="blog"`): migas, banda de marca de ancho completo (categoría, titular, firma, fecha y lectura) y dos
 *   columnas: índice «En este artículo» a la izquierda y, a la derecha, caja de autoría, entradilla, CTA y apartados.
 */
export function ArticleLayout(p: ArticleLayoutProps) {
  const blog = p.variant === "blog";
  const anchors = sectionAnchors(p.sections, [...(p.introToc?.map((t) => t.id) ?? []), ...RESERVED_ANCHORS]);
  const toc: TocItem[] = [
    ...(p.introToc ?? []),
    ...p.sections.map((s, i) => ({ id: anchors[i]!, label: s.heading })),
    ...(p.faq && p.faq.length > 0 ? [{ id: "preguntas-frecuentes", label: "Preguntas frecuentes" }] : []),
    { id: "fuentes-oficiales", label: "Fuentes oficiales" },
  ];
  const showToc = toc.length >= TOC_MIN_ITEMS && (p.wordCount >= TOC_MIN_WORDS || (p.introToc?.length ?? 0) > 0);
  const tocTitle = blog ? "En este artículo" : "En esta página";

  const body = (
    <div className="articulo">
      <ContentSections sections={p.sections} context={p.sectionContext} anchors={anchors} />
      {p.faq && p.faq.length > 0 && (
        <section id="preguntas-frecuentes" className="faq">
          <h2>Preguntas frecuentes</h2>
          {p.faq.map((f) => (
            <div key={f.q}>
              <h3>{f.q}</h3>
              <p>
                <RichText text={f.a} />
              </p>
            </div>
          ))}
        </section>
      )}
      <section id="fuentes-oficiales" className="fuentes">
        <h2>Fuentes oficiales</h2>
        {p.consultedAt && (
          <p>
            Consultadas el <time dateTime={p.consultedAt}>{formatDate(p.consultedAt)}</time>.
          </p>
        )}
        <ul>
          {p.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} rel="noopener" target="_blank">
                {s.title}
                <span className="sr-only"> (se abre en una pestaña nueva)</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );

  if (blog) {
    return (
      <article>
        <JsonLd data={p.jsonLd} />
        <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
          <Breadcrumbs crumbs={p.crumbs} />
        </div>

        <header className="trama-marino imprimible mt-5 text-white">
          <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            {p.categoryHref ? (
              <Link href={p.categoryHref} className="inline-flex min-h-8 items-center rounded-full bg-cuadra px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-white hover:bg-cuadra-oscuro focus-visible:outline-white">
                {p.category}
              </Link>
            ) : (
              <span className="inline-flex rounded-full bg-cuadra px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-white">{p.category}</span>
            )}
            <h1 className="mt-5 max-w-4xl text-[2.1rem] font-[780] leading-[1.08] text-white sm:text-5xl sm:leading-[1.05] lg:text-[3.25rem]">{p.h1}</h1>
            <div className="mt-8 flex flex-col gap-1.5 border-t border-white/20 pt-5 text-sm text-white/85 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <p className="font-semibold">{BLOG_AUTHOR}</p>
              <p>
                Publicado el <time dateTime={p.publishedAt}>{formatDate(p.publishedAt)}</time> · {p.readingMinutes} min de lectura
              </p>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
          <div className={`mt-10 ${showToc ? "lg:grid lg:grid-cols-[14.5rem_minmax(0,44rem)] lg:justify-center lg:gap-14" : ""}`}>
            {showToc && <ArticleToc items={toc} variant="desktop" title={tocTitle} rail />}
            <div className={`min-w-0 ${showToc ? "lg:col-start-2 lg:row-start-1" : "mx-auto max-w-[44rem]"}`}>
              {showToc && <ArticleToc items={toc} variant="mobile" title={tocTitle} rail />}
              <div className="rounded-xl border border-linea bg-blanco">
                <div className="flex items-center gap-4 p-4 sm:p-5">
                  <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-marino text-sm font-bold tracking-wide text-white">
                    AF
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold leading-snug">Por el {BLOG_AUTHOR.replace(/^Equipo/, "equipo")}</p>
                    <p className="text-sm text-tinta-3">
                      Última revisión: <time dateTime={p.reviewedAt}>{formatDate(p.reviewedAt)}</time> · con fuentes oficiales
                    </p>
                  </div>
                </div>
                <p className="flex items-start gap-2.5 border-t border-linea-suave px-4 py-3 text-sm text-tinta-2 sm:px-5">
                  <Icon name="shield" className="mt-0.5 size-4 shrink-0 text-tinta-3" />
                  <span>Información general, pendiente de revisión profesional. No sustituye el asesoramiento sobre tu caso.</span>
                </p>
              </div>
              <p className="mt-8 text-xl leading-relaxed text-tinta-2">{p.lead}</p>
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 no-print">
                <SiteLink href={p.cta.href} className="btn btn-primario">
                  {p.cta.label}
                  <Icon name="arrowRight" className="size-5" />
                </SiteLink>
                <p className="max-w-md text-sm text-tinta-2">{p.cta.text}</p>
              </div>
              {p.intro && <div className="prosa mt-10">{p.intro}</div>}
              <div className="mt-12">{body}</div>
              {p.ctaCard}
              {p.advisor && <div className="mt-6">{p.advisor}</div>}
            </div>
          </div>
          <ArticleMore moreReading={p.moreReading} relatedGroups={p.relatedGroups} />
        </div>
      </article>
    );
  }

  return (
    <article className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <JsonLd data={p.jsonLd} />
      <Breadcrumbs crumbs={p.crumbs} />

      <header className="mt-6 max-w-4xl">
        <h1 className="text-[2.1rem] font-[780] leading-[1.08] sm:text-5xl sm:leading-[1.05]">{p.h1}</h1>
        <p className="mt-5 max-w-3xl text-lg leading-relaxed text-tinta-2 sm:text-xl sm:leading-relaxed">{p.lead}</p>
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 no-print">
          <SiteLink href={p.cta.href} className="btn btn-primario">
            {p.cta.label}
            <Icon name="arrowRight" className="size-5" />
          </SiteLink>
          <p className="max-w-md text-sm text-tinta-2">{p.cta.text}</p>
        </div>
      </header>

      <div className="mt-8 rounded-xl border border-linea bg-blanco">
        <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-cuadra-claro">
              <Isotipo size={26} quarter={2} />
            </span>
            <div className="min-w-0">
              <p className="font-semibold leading-snug">Por el {BLOG_AUTHOR.replace(/^Equipo/, "equipo")}</p>
              <p className="text-sm text-tinta-3">
                Publicado el <time dateTime={p.publishedAt}>{formatDate(p.publishedAt)}</time> · con fuentes oficiales
              </p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:flex sm:gap-x-8">
            <div>
              <dt className="text-xs font-bold uppercase tracking-wider text-tinta-3">{p.reviewedLabel ?? "Última revisión"}</dt>
              <dd className="mt-0.5 font-semibold">
                <time dateTime={p.reviewedAt}>{formatDate(p.reviewedAt)}</time>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-wider text-tinta-3">Categoría</dt>
              <dd className="mt-0.5 font-semibold">{p.category}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-wider text-tinta-3">Lectura</dt>
              <dd className="mt-0.5 font-semibold">{p.readingMinutes} min de lectura</dd>
            </div>
          </dl>
        </div>
        <p className="flex items-start gap-2.5 border-t border-linea-suave px-4 py-3 text-sm text-tinta-2 sm:px-5">
          <Icon name="shield" className="mt-0.5 size-4 shrink-0 text-tinta-3" />
          <span>Información general, pendiente de revisión profesional. No sustituye el asesoramiento sobre tu caso.</span>
        </p>
      </div>

      <div className={`mt-10 ${showToc ? "lg:grid lg:grid-cols-[minmax(0,44rem)_17.5rem] lg:justify-center lg:gap-14" : ""}`}>
        {showToc && <ArticleToc items={toc} variant="desktop" />}
        <div className={`min-w-0 ${showToc ? "lg:col-start-1 lg:row-start-1" : "mx-auto max-w-[44rem]"}`}>
          {showToc && <ArticleToc items={toc} variant="mobile" />}
          {p.intro && <div className="prosa mb-12">{p.intro}</div>}
          {body}
          {p.ctaCard}
          {p.advisor && <div className="mt-6">{p.advisor}</div>}
        </div>
      </div>

      <ArticleMore moreReading={p.moreReading} relatedGroups={p.relatedGroups} />
    </article>
  );
}
