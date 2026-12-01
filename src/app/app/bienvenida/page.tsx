import { Card, PageHeader } from "@/components/app/ui";
import { ProfileForm } from "@/components/app/ProfileForm";
import { AppLink } from "@/components/app/ui/AppLink";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { profile } = await loadAccount(supabase, data.user!.id);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Bienvenida" title="Prepara tu año fiscal" description="Con unas pocas respuestas te decimos qué modelos te tocan, por qué y cuándo. Podrás cambiarlas cuando quieras en Ajustes." />
      <Card>
        <ProfileForm profile={profile ?? {}} submitLabel="Guardar y ver mi año fiscal" showYear />
      </Card>
      <p className="text-sm">
        <AppLink href="/app/" className="text-tinta-2 underline underline-offset-2 hover:text-tinta">Prefiero ir directamente al resumen</AppLink>
      </p>
    </div>
  );
}
