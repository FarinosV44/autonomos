import type { Metadata } from "next";
import Link from "next/link";
import { AdvisorCta } from "@/components/advisory/AdvisorCta";
import { ArticleCard, FeaturedArticleCard, type ArticleCardData } from "@/components/content/article/ArticleCard";
import { ArticleCover } from "@/components/content/article/ArticleCover";
import { ArticleLayout, CtaCard, ctaPrimary, ctaSecondary } from "@/components/content/article/ArticleLayout";
import { Breadcrumbs } from "@/components/content/Sections";
import { SiteLink } from "@/components/layout/SiteLink";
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
import { CIERRE_ITEMS } from "@/content/cierre-ano";
import { SITE } from "@/content/site";
import { OG_SIZE, ogImagePath } from "@/lib/og-image";

const BLOG_CRUMB = { href: BLOG_PATH, label: `Blog` };
const RSS_ALTERNATE = { "application/rss+xml": [{ url: BLOG_RSS_PATH, title: BLOG_NAME }] };

export function blogPostMetadata(p: BlogPost): Metadata {
  const path = blogPostPath(p.slug);
  const image = { url: ogImagePath("blog", p.slug), ...OG_SIZE, alt: p.h1 };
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
      images: [image],
    },
    twitter: { card: `summary_large_image`, title: p.metaTitle, description: p.metaDescription, images: [image] },
  };
}

export function blogIndexMetadata(page: number): Metadata {
  const path = blogPagePath(page);
  const title = page > 1 ? `Blog para autónomos · página ${page}` : BLOG_TITLE;
  const description = page > 1 ? `Página ${page} del blog: entradas anteriores. ${BLOG_DESCRIPTION}` : BLOG_DESCRIPTION;
  const image = { url: `/opengraph-image`, ...OG_SIZE, alt: BLOG_NAME };
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path, types: { ...(page === 1 ? { "text/markdown": `/blog.md` } : {}), ...RSS_ALTERNATE } },
    openGraph: { type: `website`, title, description, url: path, siteName: SITE.brand, locale: `es_ES`, images: [image] },
    twitter: { card: `summary_large_image`, title, description, images: [image] },
  };
}

function cardData(p: BlogPost): ArticleCardData {
  return {
    href: blogPostPath(p.slug),
    title: p.h1,
    excerpt: p.metaDescription,
    category: BLOG_CATEGORIES[p.category].label,
    date: p.publishedAt,
    minutes: blogReadingMinutes(p),
    cover: <ArticleCover category={p.category} slug={p.slug} />,
  };
}

export function BlogPostView({ post }: { post: BlogPost }) {
  const path = blogPostPath(post.slug);
  const crumbs = [{ href: `/`, label: `Inicio` }, BLOG_CRUMB, { href: path, label: post.title }];
  const datasets = post.sections.flatMap((s) => (s.table ? [tableDatasetLd(s.table, path, post.reviewedAt)] : [])).filter((d): d is NonNullable<typeof d> => d !== null);
  const category = BLOG_CATEGORIES[post.category].label;

  return (
    <ArticleLayout
      crumbs={crumbs}
      jsonLd={[
        breadcrumbLd(crumbs),
        blogPostingLd({
          headline: post.h1,
          description: post.metaDescription,
          path,
          datePublished: post.publishedAt,
          dateModified: post.reviewedAt,
          section: category,
          wordCount: blogWordCount(post),
          readingMinutes: blogReadingMinutes(post),
          keywords: [post.keyword.term],
          image: ogImagePath("blog", post.slug),
          blog: { name: BLOG_NAME, path: BLOG_PATH },
        }),
        ...datasets,
      ]}
      h1={post.h1}
      lead={post.lead}
      category={category}
      publishedAt={post.publishedAt}
      reviewedAt={post.reviewedAt}
      readingMinutes={blogReadingMinutes(post)}
      wordCount={blogWordCount(post)}
      cover={<ArticleCover category={post.category} slug={post.slug} />}
      cta={post.cta}
      sections={post.sections}
      sectionContext={`blog-${post.slug}`}
      sources={post.sources}
      consultedAt={post.consultedAt}
      ctaCard={
        <CtaCard
          title="Pasa de la teoría a tus números"
          actions={
            <>
              <SiteLink href={post.cta.href} className={ctaPrimary}>
                {post.cta.label}
              </SiteLink>
              <SiteLink href="/herramientas/" className={ctaSecondary}>
                Ver todas las calculadoras
              </SiteLink>
            </>
          }
        >
          <p>{post.cta.text}</p>
        </CtaCard>
      }
      advisor={<AdvisorCta />}
      moreReading={relatedBlogPosts(post).map(cardData)}
      relatedGroups={[{ title: `Guías, modelos y calculadoras`, items: post.relatedLinks }]}
    />
  );
}

/** Índice paginado del blog: entrada destacada, rejilla de tarjetas y paginación, de la más reciente a la más antigua. */
export function BlogIndexView({ page }: { page: number }) {
  const posts = blogPage(page);
  const pages = blogPageCount();
  const path = blogPagePath(page);
  const crumbs = [{ href: `/`, label: `Inicio` }, BLOG_CRUMB, ...(page > 1 ? [{ href: path, label: `Página ${page}` }] : [])];
  const featured = page === 1 ? posts[0] : undefined;
  const grid = page === 1 ? posts.slice(1) : posts;
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <JsonLd data={[breadcrumbLd(crumbs), blogLd({ name: BLOG_NAME, description: BLOG_DESCRIPTION, path: BLOG_PATH, posts: posts.map((p) => ({ headline: p.h1, path: blogPostPath(p.slug), datePublished: p.publishedAt })) })]} />
      <Breadcrumbs crumbs={crumbs} />
      <header className="mt-6 max-w-4xl">
        <h1 className="text-[2.1rem] font-[780] leading-[1.08] sm:text-5xl sm:leading-[1.05]">{page > 1 ? `Blog para autónomos (página ${page})` : `Blog para autónomos`}</h1>
        <p className="mt-5 max-w-3xl text-lg leading-relaxed text-tinta-2 sm:text-xl sm:leading-relaxed">
          Artículos de temporada sobre lo que toca hacer ahora: cerrar el año, preparar las declaraciones de enero, la regularización de la cuota y los plazos de facturación. Cada uno cita la norma oficial y enlaza a la guía o la calculadora que lo desarrolla.
        </p>
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <a href={BLOG_RSS_PATH} className="text-cuadra-oscuro underline underline-offset-4 hover:text-cuadra">
            Suscríbete por RSS
          </a>
          <Link href="/autonomos/" className="text-cuadra-oscuro underline underline-offset-4 hover:text-cuadra">
            Guías para autónomos
          </Link>
          <Link href="/calendario-fiscal/" className="text-cuadra-oscuro underline underline-offset-4 hover:text-cuadra">
            Calendario fiscal
          </Link>
        </p>
      </header>

      {featured && (
        <div className="mt-10">
          <FeaturedArticleCard {...cardData(featured)} />
        </div>
      )}
      {grid.length > 0 && (
        <ul className={`${featured ? "mt-6" : "mt-10"} grid gap-6 md:grid-cols-2`}>
          {grid.map((p) => (
            <li key={p.slug}>
              <ArticleCard {...cardData(p)} />
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="Páginas del blog" className="mt-12">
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
                  <Link href={blogPagePath(n)} aria-label={`Página ${n}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-linea bg-blanco px-3 hover:border-cuadra">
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

      <nav aria-label="Herramientas y guías para seguir" className="mt-16 border-t border-linea pt-10">
        <h2 className="text-2xl font-[750]">Del artículo a la herramienta</h2>
        <ul className="mt-5 grid gap-4 md:grid-cols-3">
          {[
            { href: `/cierre-de-ano-autonomos/`, title: `Lista de cierre del año`, text: `${CIERRE_ITEMS.length} comprobaciones para marcar, imprimir y compartir.` },
            { href: `/calculadora-amortizacion/`, title: `Calculadora de amortización`, text: `Cuánto deduces al comprar un bien, año a año.` },
            { href: `/autonomos/`, title: `Guías para autónomos`, text: `IRPF, trimestrales, cotización, alta y más, con fuentes.` },
          ].map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="block h-full rounded-xl border border-linea bg-blanco p-5 hover:border-cuadra">
                <span className="font-bold text-cuadra-oscuro underline underline-offset-4">{l.title}</span>
                <span className="mt-1 block text-tinta-2">{l.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
