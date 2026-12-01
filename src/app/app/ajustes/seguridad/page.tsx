import Link from "next/link";
import { TwoFactorSettings } from "@/components/auth/TwoFactorSettings";

export const metadata = { title: "Seguridad de la cuenta" };

export default function Page() {
  return (
    <div>
      <p className="text-sm">
        <Link href="/app/ajustes/" className="text-tinta-2 underline underline-offset-4 hover:text-tinta">
          ← Ajustes
        </Link>
      </p>
      <h1 className="mt-2 text-3xl font-[750]">Seguridad de la cuenta</h1>
      <div className="mt-8">
        <TwoFactorSettings />
      </div>
    </div>
  );
}
