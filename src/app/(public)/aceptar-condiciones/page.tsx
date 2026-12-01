import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AcceptTermsForm } from "@/components/auth/AcceptTermsForm";
import { AuthShell } from "@/components/auth/AuthShell";
import { SITE } from "@/content/site";
import { requireSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Aceptar las condiciones", robots: { index: false }, alternates: { canonical: "/aceptar-condiciones/" } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts) y lee la sesión.
export const dynamic = "force-dynamic";

/** Fuera del layout de /app (que redirige aquí): exige sesión y, si ya consta la aceptación, vuelve a la app. */
export default async function Page() {
  const { supabase, user } = await requireSessionUser("/aceptar-condiciones/");
  const { data } = await supabase.from("profiles").select("privacy_accepted_at").eq("id", user.id).maybeSingle();
  if (!data || data.privacy_accepted_at) redirect("/app/");
  return (
    <AuthShell title="Antes de continuar" lead="Para usar tu cuenta necesitamos que aceptes las condiciones y conozcas cómo tratamos tus datos.">
      <AcceptTermsForm email={user.email ?? null} contactEmail={SITE.provider.email ?? SITE.contact.email} />
    </AuthShell>
  );
}
