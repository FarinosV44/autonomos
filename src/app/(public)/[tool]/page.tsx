import { notFound } from "next/navigation";
import { ToolPage, toolMetadata } from "@/components/tools/ToolPage";
import { ROOT_TOOLS, getTool } from "@/content/tools";

export const dynamicParams = false;

export function generateStaticParams() {
  return ROOT_TOOLS().map((t) => ({ tool: t.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ tool: string }> }) {
  const tool = getTool((await params).tool);
  return tool ? toolMetadata(tool) : {};
}

export default async function Page({ params }: { params: Promise<{ tool: string }> }) {
  const tool = getTool((await params).tool);
  if (!tool) notFound();
  return <ToolPage tool={tool} />;
}
