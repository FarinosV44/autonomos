import type { Metadata } from "next";
import { AdvisorCta } from "@/components/advisory/AdvisorCta";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { ArticleCover } from "@/components/content/article/ArticleCover";
import { ArticleLayout, CtaCard, ctaPrimary, type TocItem } from "@/components/content/article/ArticleLayout";
import type { ArticleCardData } from "@/components/content/article/ArticleCard";
import { SiteLink } from "@/components/layout/SiteLink";
import { articleLd, breadcrumbLd, faqLd, tableDatasetLd } from "@/components/seo/structured-data";
import { BLOG, BLOG_AUTHOR, BLOG_CATEGORIES, blogPostPath, blogReadingMinutes } from "@/content/blog";
import { type GuideDef, guidePath } from "@/content/guides";
import { SERVICES } from "@/content/services";
import { SITE } from "@/content/site";
import { TOOLS, type ToolDef, toolPath } from "@/content/tools";
import { countWords, readingMinutesFor, sectionsPlainText } from "@/lib/article";
import { OG_SIZE, ogImagePath } from "@/lib/og-image";
import { stripInlineLinks } from "@/lib/inline-links";

export function guideMetadata(g: GuideDef): Metadata {
  const path = guidePath(g.slug);
  const image = { url: ogImagePath("guia", g.slug), ...OG_SIZE, alt: g.h1 };
  return {
    title: { absolute: g.metaTitle },
    description: g.metaDescription,
    alternates: { canonical: path, types: { "text/markdown": `/${g.slug}.md` } },
    openGraph: {
      type: "article",
      title: g.metaTitle,
      description: g.metaDescription,
      url: path,
      siteName: SITE.brand,
      locale: "es_ES",
      publishedTime: g.publishedAt,
      modifiedTime: g.updatedAt,
      authors: [BLOG_AUTHOR],
      images: [image],
    },
    twitter: { card: "summary_large_image", title: g.metaTitle, description: g.metaDescription, images: [image] },
  };
}

/** Entradas del blog que enlazan a esta guía entre sus lecturas relacionadas (nunca más de tres). */
function postsLinkingTo(path: string): ArticleCardData[] {
  return BLOG.filter((p) => p.relatedLinks.some((l) => l.href === path))
    .slice(0, 3)
    .map((p) => ({
      href: blogPostPath(p.slug),
      title: p.h1,
      excerpt: p.metaDescription,
      category: BLOG_CATEGORIES[p.category].label,
      date: p.publishedAt,
      minutes: blogReadingMinutes(p),
      cover: <ArticleCover category={p.category} slug={p.slug} />,
    }));
}

/**
 * Guía pilar con su servicio profesional dentro (SEO-STRATEGY §3.3 y §5: el servicio vive en el pilar).
 * `children` se pinta antes de las secciones (lista interactiva, aviso); `childrenToc` añade su entrada al índice.
 */
export function GuidePage({ guide, children, childrenToc }: { guide: GuideDef; children?: React.ReactNode; childrenToc?: TocItem[] }) {
  const path = guidePath(guide.slug);
  const crumbs = [{ href: "/", label: "Inicio" }, ...(guide.parent ? [guide.parent] : []), { href: path, label: guide.title }];
  const service = SERVICES.find((s) => s.id === guide.serviceId);
  const tools = guide.related.map((s) => TOOLS.find((t) => t.slug === s)).filter((t): t is ToolDef => Boolean(t));
  const mainTool = tools[0];

  const datasets = guide.sections.flatMap((s) => (s.table ? [tableDatasetLd(s.table, path, guide.updatedAt)] : [])).filter((d): d is NonNullable<typeof d> => d !== null);
  const text = sectionsPlainText(guide.sections, [guide.lead, ...guide.faq.flatMap((f) => [f.q, stripInlineLinks(f.a)])]);
  const words = countWords(text);
  const category = guide.parent?.label ?? "Guía";

  const relatedGroups = [
    ...(guide.links && guide.links.length > 0 ? [{ title: "Guías y modelos", items: guide.links }] : []),
    ...(tools.length > 0 ? [{ title: "Calculadoras", items: tools.map((t) => ({ href: toolPath(t.slug), label: t.title })) }] : []),
  ];

  return (
    <ArticleLayout
      crumbs={crumbs}
      jsonLd={[
        breadcrumbLd(crumbs),
        articleLd({ headline: guide.h1, description: guide.metaDescription, path, datePublished: guide.publishedAt, dateModified: guide.updatedAt, image: ogImagePath("guia", guide.slug), wordCount: words, section: category }),
        faqLd(guide.faq),
        ...datasets,
      ]}
      h1={guide.h1}
      lead={guide.lead}
      category={category}
      publishedAt={guide.publishedAt}
      reviewedAt={guide.updatedAt}
      reviewedLabel="Última actualización"
      readingMinutes={readingMinutesFor(words)}
      wordCount={words}
      cta={
        mainTool
          ? { href: toolPath(mainTool.slug), label: mainTool.title, text: "Calcúlalo con tus datos: gratis, sin registro y con fuentes oficiales." }
          : { href: "/herramientas/", label: "Ver las calculadoras", text: "Calculadoras gratuitas con fuentes oficiales." }
      }
      intro={children}
      introToc={childrenToc}
      sections={guide.sections}
      sectionContext={guide.slug.split(`/`).join(`-`)}
      faq={guide.faq}
      sources={guide.sources}
      consultedAt={guide.consultedAt}
      ctaCard={
        service ? (
          <CtaCard
            testId="guide-service"
            title={`Servicio de ${service.name.toLowerCase()}`}
            actions={
              service.active ? (
                <SiteLink href={`/con-asesor/?servicio=${service.id}#solicitud`} className={ctaPrimary}>
                  Solicitar presupuesto
                </SiteLink>
              ) : (
                <SiteLink href="/contacto/" className={ctaPrimary}>
                  Avísame o pregunta
                </SiteLink>
              )
            }
          >
            <p>{service.summary}</p>
            <ul className="list-disc space-y-1 pl-5 text-base">
              {service.scope.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            {service.active ? (
              <p className="text-base">
                Lo presta <a href={PROFESSIONAL_PROVIDER.web + "/"} className="underline">Praetoria Abogados</a> con hoja de encargo y presupuesto cerrado antes de empezar. Te respondemos en 24 horas laborables.
              </p>
            ) : (
              <p className="text-base">
                <strong className="font-semibold text-white">Contratación próximamente.</strong> Abriremos la contratación en línea cuando estén verificados el profesional responsable, la hoja de encargo y las condiciones.
              </p>
            )}
          </CtaCard>
        ) : (
          <CtaCard
            title="Pasa de la guía a tus números"
            actions={
              <SiteLink href="/herramientas/" className={ctaPrimary}>
                Ver las calculadoras
              </SiteLink>
            }
          >
            <p>Calculadoras gratuitas con las cifras y las fuentes oficiales de cada trámite.</p>
          </CtaCard>
        )
      }
      advisor={<AdvisorCta servicio={service?.active ? service.id : undefined} />}
      moreReading={postsLinkingTo(path)}
      relatedGroups={relatedGroups}
    />
  );
}
