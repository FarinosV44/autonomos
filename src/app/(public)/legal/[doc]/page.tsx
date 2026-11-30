import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/content/PageShell";
import { SITE } from "@/content/site";

export const dynamicParams = false;

const DOCS = {
  "aviso-legal": { title: "Aviso legal", description: "Datos identificativos del titular del sitio y condiciones de uso." },
  privacidad: { title: "Política de privacidad", description: "Cómo tratamos tus datos personales." },
  cookies: { title: "Política de cookies", description: "Qué cookies y tecnologías similares usamos." },
} as const;
type DocId = keyof typeof DOCS;

export function generateStaticParams() {
  return Object.keys(DOCS).map((doc) => ({ doc }));
}

export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }): Promise<Metadata> {
  const d = DOCS[(await params).doc as DocId];
  return d ? { title: d.title, description: d.description, alternates: { canonical: `/legal/${(await params).doc}/` }, robots: { index: false } } : {};
}

export default async function Page({ params }: { params: Promise<{ doc: string }> }) {
  const id = (await params).doc as DocId;
  const d = DOCS[id];
  if (!d) notFound();
  const p = SITE.provider;
  return (
    <PageShell title={d.title} crumbs={[{ href: `/legal/${id}/`, label: d.title }]}>
      <p className="rounded-md border border-hacienda/40 bg-hacienda-claro p-3 text-hacienda-fuerte">
        Documento pendiente de revisión jurídica y de los datos del titular. Se completará antes del lanzamiento comercial.
      </p>
      {id === "aviso-legal" && (
        <>
          <h2>Titular</h2>
          <ul>
            <li>Razón social: {p.legalName ?? "pendiente"}</li>
            <li>NIF: {p.taxId ?? "pendiente"}</li>
            <li>Domicilio: {p.address ?? "pendiente"}</li>
            <li>Contacto: {p.email ?? "pendiente"}</li>
          </ul>
          <h2>Naturaleza de la información</h2>
          <p>Las calculadoras y contenidos ofrecen información general y estimaciones orientativas. No constituyen asesoramiento fiscal o jurídico sobre un caso concreto.</p>
        </>
      )}
      {id === "privacidad" && (
        <>
          <h2>Qué tratamos y por qué</h2>
          <ul>
            <li>Calculadoras públicas: los datos se procesan en tu navegador y no se envían a nuestros servidores.</li>
            <li>Cuenta de usuario: datos de registro y la información fiscal que subas, para prestarte el servicio contratado (ejecución de contrato).</li>
            <li>Servicios profesionales: la documentación necesaria para el encargo, con deber de confidencialidad profesional.</li>
            <li>Registros técnicos de seguridad (dirección IP, fecha, recurso): interés legítimo en proteger la plataforma. No incluyen importes ni datos fiscales.</li>
          </ul>
          <h2>Inteligencia artificial</h2>
          <p>Cuando usas la lectura automática de facturas o el asistente, el contenido necesario se envía a proveedores de IA con contrato de encargado del tratamiento y sin uso para entrenamiento.</p>
          <h2>Tus derechos</h2>
          <p>Acceso, rectificación, supresión, oposición, limitación y portabilidad, y reclamación ante la Agencia Española de Protección de Datos.</p>
        </>
      )}
      {id === "cookies" && (
        <>
          <h2>Cookies técnicas</h2>
          <p>Usamos únicamente las cookies necesarias para iniciar sesión y mantener la seguridad. Las calculadoras guardan tu última simulación en el almacenamiento local de tu navegador, que puedes borrar cuando quieras.</p>
          <h2>Analítica</h2>
          <p>No hay analítica de terceros activa. Si se activa, será respetuosa con la privacidad y te pediremos consentimiento cuando sea necesario.</p>
        </>
      )}
    </PageShell>
  );
}
