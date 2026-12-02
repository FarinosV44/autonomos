import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs, ContentSections } from "@/components/content/Sections";
import { JsonLd } from "@/components/seo/JsonLd";
import { blogLd, blogPostingLd, breadcrumbLd, tableDatasetLd } from "@/components/seo/structured-data";
import {
  BLOG_AUTHOR,
  BLOG_CATEGORIES,
  BLOG_DESCRIPTION,
  BLOG_NAME,
  BLOG_PATH,
  BLOG_RSS_PATH,
  BLOG_TITLE,
  type BlogPost,
  blogPage,
  blogPageCount,
  blogPagePath,
  blogPostPath,
  blogReadingMinutes,
  blogWordCount,
  relatedBlogPosts,
} from "@/content/blog";
import { SITE } from "@/content/site";
import { formatDate } from "@/lib/format";

const BLOG_CRUMB = { href: BLOG_PATH, label: `Blog` };
const RSS_ALTERNATE = { "application/rss+xml": [{ url: BLOG_RSS_PATH, title: BLOG_NAME }] };

export function blogPostMetadata(p: BlogPost): Metadata {
  const path = blogPostPath(p.slug);
  return {
    title: { absolute: p.metaTitle },
    description: p.metaDescription,
    alternates: { canonical: path, types: { "text/markdown": `${BLOG_PATH}${p.slug}.md`, ...RSS_ALTERNATE } },
    openGraph: {
      type: `article`,
      title: p.metaTitle,
      description: p.metaDescription,
      url: path,
      siteName: SITE.brand,
      locale: `es_ES`,
      publishedTime: p.publishedAt,
      modifiedTime: p.reviewedAt,
      section: BLOG_CATEGORIES[p.category].label,
      authors: [BLOG_AUTHOR],
    },
  };
}

export function blogIndexMetadata(page: number): Metadata {
  const path = blogPagePath(page);
  const title = page > 1 ? `Blog para autónomos · página ${page}` : BLOG_TITLE;
  const description = page > 1 ? `Página ${page} del blog: entradas anteriores. ${BLOG_DESCRIPTION}` : BLOG_DESCRIPTION;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path, types: { ...(page === 1 ? { "text/markdown": `/blog.md` } : {}), ...RSS_ALTERNATE } },
    openGraph: { type: `website`, title, description, url: path, siteName: SITE.brand, locale: `es_ES` },
  };
}

/** Línea de autoría, fechas y tiempo de lectura. */
function Byline({ post }: { post: BlogPost }) {
  return (
    <p className="mt-3 text-sm text-tinta-3">
      Por el {BLOG_AUTHOR.replace(/^Equipo/, `equipo`)} · Publicado el <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time> · Revisado el{" "}
      <time dateTime={post.reviewedAt}>{formatDate(post.reviewedAt)}</time> · {blogReadingMinutes(post)} min de lectura
    </p>
  );
}

function CategoryTag({ post }: { post: BlogPost }) {
  return <p className="inline-flex rounded-md bg-cuadra-claro px-2 py-1 text-sm font-semibold text-cuadra-oscuro">{BLOG_CATEGORIES[post.category].label}</p>;
}

export function BlogPostView({ post }: { post: BlogPost }) {
  const path = blogPostPath(post.slug);
  const crumbs = [{ href: `/`, label: `Inicio` }, BLOG_CRUMB, { href: path, label: post.title }];
  const related = relatedBlogPosts(post);
  const datasets = post.sections.flatMap((s) => (s.table ? [tableDatasetLd(s.table, path, post.reviewedAt)] : [])).filter((d): d is NonNullable<typeof d> => d !== null);

  return (
    <article className="mx-auto max-w-6xl px-4 pb-12 pt-6 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd(crumbs),
          blogPostingLd({
            headline: post.h1,
            description: post.metaDescription,
            path,
            datePublished: post.publishedAt,
            dateModified: post.reviewedAt,
            section: BLOG_CATEGORIES[post.category].label,
            wordCount: blogWordCount(post),
            readingMinutes: blogReadingMinutes(post),
            keywords: [post.keyword.term],
            blog: { name: BLOG_NAME, path: BLOG_PATH },
          }),
          ...datasets,
        ]}
      />
      <Breadcrumbs crumbs={crumbs} />
      <header className="mt-6 max-w-3xl">
        <CategoryTag post={post} />
        <h1 className="mt-3 text-[2rem] font-[750] sm:text-5xl">{post.h1}</h1>
        <p className="mt-4 text-lg text-tinta-2">{post.lead}</p>
        <Byline post={post} />
        <p className="mt-1 text-sm text-tinta-3">Información general, pendiente de revisión profesional. No sustituye el asesoramiento sobre tu caso.</p>
      </header>

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="prosa min-w-0">
          <ContentSections sections={post.sections} context={`blog-${post.slug}`} />
          <section>
            <h2>Fuentes oficiales</h2>
            <p>
              Consultadas el <time dateTime={post.consultedAt}>{formatDate(post.consultedAt)}</time>.
            </p>
            <ul>
              {post.sources.map((s) => (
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
        <aside className="min-w-0 space-y-6">
          <nav aria-label="Guías y herramientas relacionadas" className="rounded-lg border border-linea bg-blanco p-5">
            <p className="font-semibold">Guías y herramientas relacionadas</p>
            <ul className="mt-3 space-y-2">
              {post.relatedLinks.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-cuadra underline-offset-4 hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {related.length > 0 && (
            <nav aria-label="Más del blog" className="rounded-lg border border-linea bg-blanco p-5">
              <p className="font-semibold">Más del blog</p>
              <ul className="mt-3 space-y-2">
                {related.map((r) => (
                  <li key={r.slug}>
                    <Link href={blogPostPath(r.slug)} className="text-cuadra underline-offset-4 hover:underline">
                      {r.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </aside>
      </div>
    </article>
  );
}

/** Índice paginado del blog: de la entrada más reciente a la más antigua. */
export function BlogIndexView({ page }: { page: number }) {
  const posts = blogPage(page);
  const pages = blogPageCount();
  const path = blogPagePath(page);
  const crumbs = [{ href: `/`, label: `Inicio` }, BLOG_CRUMB, ...(page > 1 ? [{ href: path, label: `Página ${page}` }] : [])];
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <JsonLd data={[breadcrumbLd(crumbs), blogLd({ name: BLOG_NAME, description: BLOG_DESCRIPTION, path: BLOG_PATH, posts: posts.map((p) => ({ headline: p.h1, path: blogPostPath(p.slug), datePublished: p.publishedAt })) })]} />
      <Breadcrumbs crumbs={crumbs} />
      <h1 className="mt-6 max-w-3xl text-4xl font-[750] sm:text-5xl">{page > 1 ? `Blog para autónomos (página ${page})` : `Blog para autónomos`}</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">
        Artículos de temporada sobre lo que toca hacer ahora: cerrar el año, preparar las declaraciones de enero, la regularización de la cuota y los plazos de facturación. Cada uno cita la norma oficial y enlaza a la guía o la calculadora que lo desarrolla.
      </p>
      <p className="mt-3 text-sm text-tinta-3">
        <a href={BLOG_RSS_PATH} className="underline underline-offset-4 hover:text-tinta">
          Suscríbete por RSS
        </a>
        {` · `}
        <Link href="/autonomos/" className="underline underline-offset-4 hover:text-tinta">
          Guías para autónomos
        </Link>
      </p>
      <ul className="mt-10 grid gap-5">
        {posts.map((p) => (
          <li key={p.slug}>
            <article className="rounded-lg border border-linea bg-blanco p-5 sm:p-6">
              <CategoryTag post={p} />
              <h2 className="mt-3 text-xl font-[720] sm:text-2xl">
                <Link href={blogPostPath(p.slug)} className="hover:text-cuadra-oscuro hover:underline underline-offset-4">
                  {p.h1}
                </Link>
              </h2>
              <p className="mt-2 text-tinta-2">{p.metaDescription}</p>
              <p className="mt-3 text-sm text-tinta-3">
                <time dateTime={p.publishedAt}>{formatDate(p.publishedAt)}</time> · {blogReadingMinutes(p)} min de lectura
              </p>
            </article>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <nav aria-label="Páginas del blog" className="mt-10">
          <ul className="flex flex-wrap items-center gap-2">
            {page > 1 && (
              <li>
                <Link href={blogPagePath(page - 1)} rel="prev" className="btn btn-secundario">
                  Más recientes
                </Link>
              </li>
            )}
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
              <li key={n}>
                {n === page ? (
                  <span aria-current="page" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md bg-cuadra px-3 font-semibold text-white">
                    {n}
                  </span>
                ) : (
                  <Link href={blogPagePath(n)} aria-label={`Página ${n}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-linea px-3 hover:border-cuadra">
                    {n}
                  </Link>
                )}
              </li>
            ))}
            {page < pages && (
              <li>
                <Link href={blogPagePath(page + 1)} rel="next" className="btn btn-secundario">
                  Más antiguas
                </Link>
              </li>
            )}
          </ul>
        </nav>
      )}
    </div>
  );
}
