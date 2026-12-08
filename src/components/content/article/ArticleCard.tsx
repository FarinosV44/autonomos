import Link from "next/link";
import { ArticleCover } from "@/components/content/article/ArticleCover";
import { Icon } from "@/components/ui/Icon";
import { formatDate } from "@/lib/format";

export interface ArticleCardData {
  href: string;
  title: string;
  excerpt: string;
  category: string;
  /** Fecha ISO de publicación. */
  date: string;
  minutes: number;
}

/** El enlace ocupa toda la tarjeta (after:absolute), así que el foco visible se pinta en la tarjeta entera. */
const FOCUS = "has-[a:focus-visible]:outline-[3px] has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-cuadra";

/**
 * Tarjeta de artículo: portada con insignia de categoría y titular sobre fondo de marca; debajo, categoría, fecha y lectura,
 * titular (el enlace, extendido a toda la tarjeta), extracto de dos líneas y «Leer artículo». Sin JavaScript.
 */
export function ArticleCard({ href, title, excerpt, category, date, minutes, headingLevel = 2, as = "article" }: ArticleCardData & { headingLevel?: 2 | 3; as?: "article" | "div" }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const Root = as;
  return (
    <Root className={`group relative flex h-full flex-col overflow-hidden rounded-2xl border border-linea bg-blanco shadow-[var(--shadow-card)] transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-pop)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${FOCUS}`}>
      <ArticleCover category={category} title={title} />
      <div className="flex flex-1 flex-col p-5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-tinta-3">
          <span className="rounded-md bg-cuadra-claro px-2 py-0.5 font-semibold text-cuadra-oscuro">{category}</span>
          <time dateTime={date}>{formatDate(date)}</time>
          <span aria-hidden>·</span>
          <span>{minutes} min de lectura</span>
        </p>
        <H className="mt-3 text-lg font-[720] leading-snug">
          <Link href={href} className="underline-offset-4 after:absolute after:inset-0 focus-visible:outline-none group-hover:text-cuadra-oscuro group-hover:underline">
            {title}
          </Link>
        </H>
        <p className="mt-2 line-clamp-2 text-[0.9375rem] leading-relaxed text-tinta-2">{excerpt}</p>
        <div className="mt-auto pt-5">
          <p aria-hidden className="flex items-center gap-1.5 border-t border-linea-suave pt-4 text-sm font-semibold text-cuadra-oscuro">
            Leer artículo
            <Icon name="arrowRight" className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
          </p>
        </div>
      </div>
    </Root>
  );
}
