import Link from "next/link";
import { BLOG_PATH, type BlogCategoryId, blogCategoriesWithPosts } from "@/content/blog";

/**
 * Chips de categoría del blog: enlaces simples (sin JavaScript) con el número de entradas. «Todos» lleva al índice y cada
 * categoría a su página; el chip de la página actual va relleno y con `aria-current="page"`. Salen de las entradas: una
 * categoría o una entrada nueva aparecen solas.
 */
export function BlogCategoryChips({ current, total }: { current?: BlogCategoryId | "todos"; total: number }) {
  const chips = [{ id: "todos" as const, label: "Todos", count: total, href: BLOG_PATH }, ...blogCategoriesWithPosts().map((c) => ({ id: c.id, label: c.label, count: c.posts.length, href: c.path }))];
  return (
    <nav aria-label="Categorías del blog" className="mt-8 no-print">
      <ul className="flex flex-wrap gap-2.5">
        {chips.map((c) => {
          const active = c.id === current;
          return (
            <li key={c.id}>
              <Link
                href={c.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[0.9375rem] font-semibold transition-colors motion-reduce:transition-none ${
                  active ? "border-marino bg-marino text-white focus-visible:outline-cuadra" : "border-linea bg-blanco text-tinta hover:border-cuadra hover:text-cuadra-oscuro"
                }`}
              >
                {c.label}
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${active ? "bg-white/20 text-white" : "bg-papel text-tinta-2"}`}>
                  {c.count}
                  <span className="sr-only"> {c.count === 1 ? "artículo" : "artículos"}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
