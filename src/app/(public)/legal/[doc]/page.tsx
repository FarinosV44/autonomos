import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/content/PageShell";
import { SITE } from "@/content/site";

export const dynamicParams = false;

const DOCS = {
  "aviso-legal": { title: "Aviso legal", description: "Datos identificativos del titular del sitio y condiciones de uso." },
  privacidad: { title: "Política de privacidad", description: "Cómo tratamos tus datos personales." },
  cookies: { title: "Política de cookies", description: "Qué cookies y tecnologías similares usamos." },
  condiciones: { title: "Condiciones de contratación", description: "Condiciones de las suscripciones de pago: precio, renovación, cancelación y facturación." },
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
          {/* TODO(titular): el asistente fiscal ya funciona con Anthropic (EE. UU.). Revisar con asesoría jurídica antes de
              activarlo en producción: nombrar a Anthropic como encargado del tratamiento, la transferencia internacional
              y su garantía (cláusulas tipo / DPF), el plazo de conservación del proveedor y el de las conversaciones.
              Ver docs/ASSISTANT.md, apartado «Privacidad». */}
          <h2>Inteligencia artificial</h2>
          <p>Cuando usas la lectura automática de facturas o el asistente, el contenido necesario se envía a proveedores de IA con contrato de encargado del tratamiento y sin uso para entrenamiento.</p>
          <h2>Tus derechos</h2>
          <p>Acceso, rectificación, supresión, oposición, limitación y portabilidad, y reclamación ante la Agencia Española de Protección de Datos.</p>
        </>
      )}
      {id === "condiciones" && (
        <>
          <h2>Quién presta el servicio</h2>
          <p>{p.legalName ?? "El titular indicado en el aviso legal"}{p.taxId ? `, NIF ${p.taxId}` : ""}. Es quien te factura las suscripciones. Contacto: {SITE.contact.email}.</p>
          <h2>Qué contratas</h2>
          <p>Una suscripción a la plataforma con las funciones que el plan elegido indica como disponibles en la página de precios. Las marcadas como «próximamente» no forman parte de lo contratado hasta que se publiquen.</p>
          <h2>Precio, impuestos y pago</h2>
          <p>Los precios se muestran sin IVA; el IVA aplicable se añade en el pago y aparece desglosado en la factura. El cobro se hace por adelantado, mensual o anual, a través de Stripe. No guardamos los datos de tu tarjeta.</p>
          <h2>Renovación y cancelación</h2>
          <p>La suscripción se renueva automáticamente al final de cada periodo. Puedes cancelarla en cualquier momento desde Ajustes, sin permanencia: seguirás teniendo acceso hasta el final del periodo pagado y no se te volverá a cobrar.</p>
          <h2>Desistimiento</h2>
          <p>Si contratas como consumidor, tienes 14 días naturales para desistir desde la contratación. Si solicitas que el servicio empiece de inmediato y lo usas, se descontará la parte proporcional al tiempo disfrutado. Escríbenos a {SITE.contact.email} para ejercerlo.</p>
          <h2>Cambios de precio</h2>
          <p>Te avisaremos con al menos 30 días de antelación de cualquier cambio de precio, que se aplicará en la siguiente renovación. Si no estás de acuerdo, puedes cancelar antes.</p>
          <h2>Alcance de los cálculos</h2>
          <p>Las cifras se calculan con el motor fiscal y la normativa citada en cada resultado. Son estimaciones basadas en los datos que introduces y no sustituyen la revisión profesional de tu caso, salvo en los planes o servicios que la incluyen expresamente.</p>
          <h2>Facturas</h2>
          <p>Recibirás la factura de cada cobro por correo y podrás descargarlas desde Ajustes. Para que la factura incluya tu NIF, indícalo al pagar.</p>
          <h2>Ley aplicable</h2>
          <p>Ley española. Si eres consumidor, puedes acudir a los tribunales de tu domicilio.</p>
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
