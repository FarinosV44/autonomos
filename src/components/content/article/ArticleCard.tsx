import Link from "next/link";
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
  /** Ilustración de proporción fija (opcional). */
  cover?: React.ReactNode;
}

function Meta({ category, date, minutes }: Pick<ArticleCardData, "category" | "date" | "minutes">) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-tinta-3">
      <span className="rounded-md bg-cuadra-claro px-2 py-0.5 font-semibold text-cuadra-oscuro">{category}</span>
      <time dateTime={date}>{formatDate(date)}</time>
      <span aria-hidden>·</span>
      <span>{minutes} min de lectura</span>
    </p>
  );
}

/** Tarjeta de artículo: categoría, fecha, tiempo de lectura y extracto. Todo el título es el enlace (el resto de la tarjeta es clicable por extensión). */
export function ArticleCard({ href, title, excerpt, category, date, minutes, cover, headingLevel = 2, as = "article" }: ArticleCardData & { headingLevel?: 2 | 3; as?: "article" | "div" }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const Root = as;
  return (
    <Root className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-linea bg-blanco transition-shadow hover:shadow-[var(--shadow-card)]">
      {cover && <div className="overflow-hidden border-b border-linea [&_svg]:aspect-[1200/460]">{cover}</div>}
      <div className="flex flex-1 flex-col p-5">
        <Meta category={category} date={date} minutes={minutes} />
        <H className="mt-3 text-xl font-[720] leading-snug">
          <Link href={href} className="underline-offset-4 after:absolute after:inset-0 group-hover:text-cuadra-oscuro group-hover:underline">
            {title}
          </Link>
        </H>
        <p className="mt-2 flex-1 text-tinta-2">{excerpt}</p>
        <p aria-hidden className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-cuadra-oscuro">
          Leer artículo
          <Icon name="arrowRight" className="size-4 transition-transform group-hover:translate-x-0.5" />
        </p>
      </div>
    </Root>
  );
}

/** Tarjeta destacada (la entrada más reciente): portada grande y titular de mayor tamaño. */
export function FeaturedArticleCard({ href, title, excerpt, category, date, minutes, cover }: ArticleCardData) {
  return (
    <article className="group relative grid overflow-hidden rounded-2xl border border-linea bg-blanco shadow-[var(--shadow-card)] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      {cover && <div className="overflow-hidden border-b border-linea lg:border-b-0 lg:border-r [&_svg]:h-full [&_svg]:min-h-[14rem]">{cover}</div>}
      <div className="flex flex-col justify-center p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-wider text-hacienda-fuerte">Lo último</p>
        <div className="mt-2">
          <Meta category={category} date={date} minutes={minutes} />
        </div>
        <h2 className="mt-4 text-2xl font-[760] leading-tight sm:text-3xl">
          <Link href={href} className="underline-offset-4 after:absolute after:inset-0 group-hover:text-cuadra-oscuro group-hover:underline">
            {title}
          </Link>
        </h2>
        <p className="mt-3 text-lg text-tinta-2">{excerpt}</p>
        <p aria-hidden className="mt-5 inline-flex items-center gap-1.5 font-semibold text-cuadra-oscuro">
          Leer artículo
          <Icon name="arrowRight" className="size-5 transition-transform group-hover:translate-x-0.5" />
        </p>
      </div>
    </article>
  );
}
