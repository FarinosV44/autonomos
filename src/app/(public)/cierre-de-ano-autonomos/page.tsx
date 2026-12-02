import { CierreAnoChecklist } from "@/components/content/CierreAnoChecklist";
import { GuidePage, guideMetadata } from "@/components/content/GuidePage";
import { CIERRE_LIST_HEADING } from "@/content/guides-cierre";
import { getGuide } from "@/content/guides";

const guide = getGuide("cierre-de-ano-autonomos")!;

export const metadata = guideMetadata(guide);

// En pantalla, los pasos los muestra la lista interactiva; el texto completo va en el Markdown para agentes.
const pageGuide = { ...guide, sections: guide.sections.filter((s) => s.heading !== CIERRE_LIST_HEADING) };

export default function Page() {
  return (
    <GuidePage guide={pageGuide}>
      <CierreAnoChecklist />
    </GuidePage>
  );
}
