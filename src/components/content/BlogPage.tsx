import type { Metadata } from "next";
import Link from "next/link";
import { AdvisorCta } from "@/components/advisory/AdvisorCta";
import { ArticleCard, type ArticleCardData } from "@/components/content/article/ArticleCard";
import { ArticleLayout, CtaCard, ctaPrimary, ctaSecondary } from "@/components/content/article/ArticleLayout";
import { BlogCategoryChips } from "@/components/content/article/BlogCategoryChips";
import { Breadcrumbs } from "@/components/content/Sections";
import { SiteLink } from "@/components/layout/SiteLink";
import { JsonLd } from "@/components/seo/JsonLd";
import { blogCategoryLd, blogLd, blogPostingLd, breadcrumbLd, tableDatasetLd } from "@/components/seo/structured-data";
import { Icon } from "@/components/ui/Icon";
import {
  BLOG,
  BLOG_AUTHOR,
  BLOG_CATEGORIES,
  BLOG_DESCRIPTION,
  BLOG_NAME,
  BLOG_PATH,
  BLOG_RSS_PATH,
  BLOG_TITLE,
  type BlogCategoryView,
  type BlogPost,
  blogCategoryPath,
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
import { socialMetadata } from "@/lib/og-metadata";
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

/** Metadatos de /blog/categoria/<id>/: título, descripción, canónica, Markdown y RSS, con Open Graph completo. */
export function blogCategoryMetadata(c: BlogCategoryView): Metadata {
  return {
    title: { absolute: c.metaTitle },
    description: c.metaDescription,
    alternates: { canonical: c.path, types: { "text/markdown": `${c.path.replace(/\/$/, ``)}.md`, ...RSS_ALTERNATE } },
    ...socialMetadata({ title: c.metaTitle, description: c.metaDescription, path: c.path, image: { url: `/opengraph-image`, alt: BLOG_NAME } }),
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
  };
}

export function BlogPostView({ post }: { post: BlogPost }) {
  const path = blogPostPath(post.slug);
  const category = BLOG_CATEGORIES[post.category].label;
  const categoryPath = blogCategoryPath(post.category);
  const crumbs = [{ href: `/`, label: `Inicio` }, BLOG_CRUMB, { href: categoryPath, label: category }, { href: path, label: post.title }];
  const datasets = post.sections.flatMap((s) => (s.table ? [tableDatasetLd(s.table, path, post.reviewedAt)] : [])).filter((d): d is NonNullable<typeof d> => d !== null);

  return (
    <ArticleLayout
      variant="blog"
      categoryHref={categoryPath}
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

const textLink = "text-cuadra-oscuro underline underline-offset-4 hover:text-cuadra";

/** Cabecera de las páginas del blog: titular, entradilla y botón principal, con los enlaces de apoyo debajo. */
function BlogHeader({ h1, intro }: { h1: string; intro: string }) {
  return (
    <header className="mt-6 max-w-3xl">
      <h1 className="text-[2.1rem] font-[780] leading-[1.08] sm:text-5xl sm:leading-[1.05]">{h1}</h1>
      <p className="mt-5 text-lg leading-relaxed text-tinta-2 sm:text-xl sm:leading-relaxed">{intro}</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        <SiteLink href="/herramientas/" className="btn btn-primario">
          Probar las calculadoras gratis
          <Icon name="arrowRight" className="size-5" />
        </SiteLink>
        <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <a href={BLOG_RSS_PATH} className={textLink}>
            Suscríbete por RSS
          </a>
          <Link href="/autonomos/" className={textLink}>
            Guías para autónomos
          </Link>
          <Link href="/calendario-fiscal/" className={textLink}>
            Calendario fiscal
          </Link>
        </p>
      </div>
    </header>
  );
}

function PostGrid({ posts }: { posts: BlogPost[] }) {
  return (
    <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {posts.map((p) => (
        <li key={p.slug}>
          <ArticleCard {...cardData(p)} />
        </li>
      ))}
    </ul>
  );
}

function ToolsNav() {
  return (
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
  );
}

/** Índice paginado del blog: cabecera, chips de categoría y rejilla de tarjetas, de la más reciente a la más antigua. */
export function BlogIndexView({ page }: { page: number }) {
  const posts = blogPage(page);
  const pages = blogPageCount();
  const path = blogPagePath(page);
  const crumbs = [{ href: `/`, label: `Inicio` }, BLOG_CRUMB, ...(page > 1 ? [{ href: path, label: `Página ${page}` }] : [])];
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <JsonLd data={[breadcrumbLd(crumbs), blogLd({ name: BLOG_NAME, description: BLOG_DESCRIPTION, path: BLOG_PATH, posts: posts.map((p) => ({ headline: p.h1, path: blogPostPath(p.slug), datePublished: p.publishedAt })) })]} />
      <Breadcrumbs crumbs={crumbs} />
      <BlogHeader
        h1={page > 1 ? `Blog para autónomos (página ${page})` : `Blog para autónomos`}
        intro="Lo que toca hacer ahora como autónomo: cerrar el año, preparar enero, la cuota y la facturación. Cada artículo cita la norma oficial y enlaza a la guía o la calculadora que lo desarrolla."
      />
      <BlogCategoryChips current={page === 1 ? "todos" : undefined} total={BLOG.length} />
      <PostGrid posts={posts} />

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

      <ToolsNav />
    </div>
  );
}

/** Página de una categoría (/blog/categoria/<id>/): las mismas cabecera, chips y tarjetas, con solo sus entradas. */
export function BlogCategoryPageView({ category }: { category: BlogCategoryView }) {
  const crumbs = [{ href: `/`, label: `Inicio` }, BLOG_CRUMB, { href: category.path, label: category.label }];
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd(crumbs),
          blogCategoryLd({
            name: category.h1,
            description: category.metaDescription,
            path: category.path,
            blog: { name: BLOG_NAME, path: BLOG_PATH },
            posts: category.posts.map((p) => ({ headline: p.h1, path: blogPostPath(p.slug), datePublished: p.publishedAt })),
          }),
        ]}
      />
      <Breadcrumbs crumbs={crumbs} />
      <BlogHeader h1={category.h1} intro={category.metaDescription} />
      <BlogCategoryChips current={category.id} total={BLOG.length} />
      <PostGrid posts={category.posts} />
      <ToolsNav />
    </div>
  );
}
