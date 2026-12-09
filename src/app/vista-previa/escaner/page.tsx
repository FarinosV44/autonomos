import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BulkDocumentUploader } from "@/components/app/BulkDocumentUploader";
import { DocumentUploader } from "@/components/app/DocumentUploader";
import { SITE } from "@/content/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa del escáner", robots: { index: false, follow: false } };

/**
 * Vista previa del componente de captura SIN sesión, solo para las pruebas end-to-end (accesibilidad y atributos de la
 * cámara en móvil): el área privada exige sesión de Supabase y el e2e no la tiene. Solo existe con UI_PREVIEW=1 en el
 * servidor (lo fija playwright.config.ts); en cualquier otro entorno responde 404. En modo vista previa no sube nada.
 */
export default function Page() {
  // Nunca en producción, aunque alguien fije la variable por error.
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  return (
    <main id="contenido" className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-[750]">Escanear factura o ticket (vista previa)</h1>
      <DocumentUploader enabled preview />
      <DocumentUploader enabled={false} disabledReason="La lectura automática no está disponible ahora mismo." compact />
      {/* Importación masiva: el e2e simula /api/documentos/subir con page.route (aquí no hay sesión ni servidor de subida). */}
      <BulkDocumentUploader enabled quotaLeft={3} quotaKind="month" />
      <BulkDocumentUploader enabled quotaLeft={40} dailyLeft={2} quotaKind="month" />
      <BulkDocumentUploader enabled={false} disabledReason="La lectura automática no está disponible ahora mismo." quotaLeft={null} />
    </main>
  );
}
