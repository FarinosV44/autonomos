import { AltaBajaChecklist } from "@/components/content/AltaBajaChecklist";
import { GuidePage, guideMetadata } from "@/components/content/GuidePage";
import { getGuide } from "@/content/guides";

const guide = getGuide("alta-baja-cambios-autonomo")!;

export const metadata = guideMetadata(guide);

// En pantalla, los pasos los muestra la lista interactiva; el texto completo de cada lista va en el Markdown para agentes.
const pageGuide = { ...guide, sections: guide.sections.slice(0, 1) };

export default function Page() {
  return (
    <GuidePage guide={pageGuide}>
      <AltaBajaChecklist />
    </GuidePage>
  );
}
