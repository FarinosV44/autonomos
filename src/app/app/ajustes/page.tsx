import { ProfileForm } from "@/components/app/ProfileForm";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { profile } = await loadAccount(supabase, data.user!.id);
  return (
    <div>
      <h1 className="text-3xl font-[750]">Ajustes</h1>
      <section className="mt-8">
        <h2 className="text-xl font-semibold">Tu situación fiscal</h2>
        <div className="mt-4"><ProfileForm profile={profile ?? {}} submitLabel="Guardar cambios" /></div>
      </section>
      <section className="mt-12 max-w-xl">
        <h2 className="text-xl font-semibold">Tus datos</h2>
        <p className="mt-2 text-tinta-2">
          Pronto podrás descargar todos tus datos y documentos en un archivo o solicitar el borrado de tu cuenta desde aquí. Mientras tanto, escríbenos y lo gestionamos en un máximo de 30 días.
        </p>
      </section>
    </div>
  );
}
