import Link from "next/link";
import { ProfileForm } from "@/components/app/ProfileForm";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { profile } = await loadAccount(supabase, data.user!.id);
  return (
    <div>
      <h1 className="text-3xl font-[750]">Cuéntanos lo básico</h1>
      <p className="mt-2 max-w-xl text-tinta-2">Seis preguntas para calcular tus impuestos y tu calendario. Puedes cambiarlas cuando quieras en Ajustes.</p>
      <div className="mt-8">
        <ProfileForm profile={profile ?? {}} submitLabel="Guardar y continuar" />
      </div>
      <p className="mt-6 text-sm"><Link href="/app/" className="text-tinta-2 underline">Ir al resumen</Link></p>
    </div>
  );
}
