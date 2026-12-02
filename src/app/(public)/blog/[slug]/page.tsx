import { notFound } from "next/navigation";
import { BlogPostView, blogPostMetadata } from "@/components/content/BlogPage";
import { BLOG, getBlogPost } from "@/content/blog";

export const dynamicParams = false;

export function generateStaticParams() {
  return BLOG.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const post = getBlogPost((await params).slug);
  return post ? blogPostMetadata(post) : {};
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const post = getBlogPost((await params).slug);
  if (!post) notFound();
  return <BlogPostView post={post} />;
}
