import { PageHeader } from "@/components/app/ui";
import { TwoFactorSettings } from "@/components/auth/TwoFactorSettings";

export const metadata = { title: "Seguridad de la cuenta" };

export default function Page() {
  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/app/ajustes/", label: "Ajustes" }} title="Seguridad de la cuenta" description="Añade un segundo paso al iniciar sesión para que nadie entre en tu cuenta solo con tu contraseña." />
      <div className="max-w-2xl">
        <TwoFactorSettings />
      </div>
    </div>
  );
}
