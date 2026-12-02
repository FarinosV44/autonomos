import { blogRss } from "@/server/blog-rss";

export const dynamic = "force-static";

/** RSS 2.0 del blog, desde los mismos datos que las páginas. */
export function GET() {
  return new Response(blogRss(), { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
