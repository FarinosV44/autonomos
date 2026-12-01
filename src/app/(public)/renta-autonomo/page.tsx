import { GuidePage, guideMetadata } from "@/components/content/GuidePage";
import { SiteLink } from "@/components/layout/SiteLink";
import { getGuide } from "@/content/guides";

const guide = getGuide("renta-autonomo")!;

export const metadata = guideMetadata(guide);

export default function Page() {
  return (
    <GuidePage guide={guide}>
      <p className="rounded-lg border border-cuadra/30 bg-cuadra-claro p-4">
        ¿Quieres ver tu cifra? <SiteLink href="/app/renta/">Abre «Tu renta de autónomo»</SiteLink> en tu cuenta: calcula la renta con las facturas de tu libro y los pagos del 130.
      </p>
    </GuidePage>
  );
}
