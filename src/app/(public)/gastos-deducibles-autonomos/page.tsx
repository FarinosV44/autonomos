import { GuidePage, guideMetadata } from "@/components/content/GuidePage";
import { getGuide } from "@/content/guides";

const guide = getGuide("gastos-deducibles-autonomos")!;

export const metadata = guideMetadata(guide);

export default function Page() {
  return <GuidePage guide={guide} />;
}
