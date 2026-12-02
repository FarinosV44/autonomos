import { BlogIndexView, blogIndexMetadata } from "@/components/content/BlogPage";

export const metadata = blogIndexMetadata(1);

export default function Page() {
  return <BlogIndexView page={1} />;
}
