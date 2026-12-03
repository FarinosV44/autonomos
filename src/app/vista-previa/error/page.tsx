import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SITE } from "@/content/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa de error", robots: { index: false, follow: false } };

/** Lanza un fallo a propósito para probar la pantalla de error (src/app/error.tsx). Solo con UI_PREVIEW=1 y nunca en producción. */
export default function Page() {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  throw new Error("Fallo de prueba de la vista previa");
}
