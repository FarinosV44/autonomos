import { notFound } from "next/navigation";
import { BlogCategoryPageView, blogCategoryMetadata } from "@/components/content/BlogPage";
import { blogCategoriesWithPosts, blogCategoryFromPath, blogCategoryPath, isBlogCategoryId } from "@/content/blog";

/** Una página por categoría con al menos una entrada (salen de las entradas); el resto, 404. */
export const dynamicParams = false;

export function generateStaticParams() {
  return blogCategoriesWithPosts().map((c) => ({ id: c.id }));
}

function categoryOf(id: string) {
  return isBlogCategoryId(id) ? blogCategoryFromPath(blogCategoryPath(id)) : undefined;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const category = categoryOf((await params).id);
  return category ? blogCategoryMetadata(category) : {};
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const category = categoryOf((await params).id);
  if (!category) notFound();
  return <BlogCategoryPageView category={category} />;
}
