import { notFound } from "next/navigation";
import { ToolPage, toolMetadata } from "@/components/tools/ToolPage";
import { MODEL_TOOLS, getTool } from "@/content/tools";

export const dynamicParams = false;
// Los próximos plazos dependen de la fecha: se regenera cada día.
export const revalidate = 86400;

export function generateStaticParams() {
  return MODEL_TOOLS().map((t) => ({ modelo: t.slug }));
}

function modelTool(slug: string) {
  const tool = getTool(slug);
  return tool?.model ? tool : undefined;
}

export async function generateMetadata({ params }: { params: Promise<{ modelo: string }> }) {
  const tool = modelTool((await params).modelo);
  return tool ? toolMetadata(tool) : {};
}

export default async function Page({ params }: { params: Promise<{ modelo: string }> }) {
  const tool = modelTool((await params).modelo);
  if (!tool) notFound();
  return <ToolPage tool={tool} />;
}
