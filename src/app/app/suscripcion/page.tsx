import { redirect } from "next/navigation";

/** Ruta anterior: «Suscripción» pasó a «Plan y suscripción» (/app/plan/). Se conservan los enlaces antiguos y el plan elegido. */
export default async function Page({ searchParams }: { searchParams: Promise<{ plan?: string; error?: string }> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  if (sp.plan === "digital" || sp.plan === "pro" || sp.plan === "profesional") q.set("plan", sp.plan);
  if (sp.error) q.set("error", "1");
  const qs = q.toString();
  redirect(qs ? `/app/plan/?${qs}` : "/app/plan/");
}
