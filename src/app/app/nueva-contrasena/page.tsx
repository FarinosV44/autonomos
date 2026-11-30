import { NewPasswordForm } from "@/components/auth/PasswordForms";

export default function Page() {
  return (
    <div>
      <h1 className="text-3xl font-[750]">Crea una contraseña nueva</h1>
      <div className="mt-6"><NewPasswordForm /></div>
    </div>
  );
}
