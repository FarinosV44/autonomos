import { ToolPage, toolMetadata } from "@/components/tools/ToolPage";
import { getTool } from "@/content/tools";

const tool = getTool("modelo-130")!;

export const metadata = toolMetadata(tool);

export default function Page() {
  return <ToolPage tool={tool} breadcrumb={[{ href: "/herramientas/", label: "Calculadoras" }]} />;
}
