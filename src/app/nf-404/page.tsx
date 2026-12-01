import { notFound } from "next/navigation";

// Destino de la reescritura del proxy para toda petición a /admin sin sesión (src/lib/supabase/proxy.ts). Es una 404
// DINÁMICA (recibe el nonce de la petición original) y vive FUERA de /admin a propósito: si estuviera junto a las
// páginas reales, Next incluiría en el flujo RSC de la 404 los nombres de las carpetas hermanas (auditoria, usuarios…).
export const dynamic = "force-dynamic";

export default function Page() {
  notFound();
}
