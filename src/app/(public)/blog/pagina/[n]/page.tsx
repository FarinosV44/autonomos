import { notFound } from "next/navigation";
import { BlogIndexView, blogIndexMetadata } from "@/components/content/BlogPage";
import { blogPageCount } from "@/content/blog";

/** Páginas 2 y siguientes del índice (la 1 es /blog/). Solo las que existen; el resto, 404. */
export const dynamicParams = false;

export function generateStaticParams() {
  return Array.from({ length: Math.max(0, blogPageCount() - 1) }, (_, i) => ({ n: String(i + 2) }));
}

function pageNumber(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 2 && n <= blogPageCount() ? n : null;
}

export async function generateMetadata({ params }: { params: Promise<{ n: string }> }) {
  const n = pageNumber((await params).n);
  return n ? blogIndexMetadata(n) : {};
}

export default async function Page({ params }: { params: Promise<{ n: string }> }) {
  const n = pageNumber((await params).n);
  if (!n) notFound();
  return <BlogIndexView page={n} />;
}
