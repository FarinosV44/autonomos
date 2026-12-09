import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CookieSettingsButton } from "@/components/consent/CookieSettingsButton";
import { PageShell } from "@/components/content/PageShell";
import { ProfessionalProviderDetails } from "@/components/content/ProfessionalProvider";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { SITE } from "@/content/site";

export const dynamicParams = false;

const DOCS = {
  "aviso-legal": { title: "Aviso legal", description: "Datos identificativos del titular del sitio y condiciones de uso." },
  privacidad: { title: "Política de privacidad", description: "Cómo tratamos tus datos personales." },
  cookies: { title: "Política de cookies", description: "Qué cookies y tecnologías similares usamos." },
  condiciones: { title: "Condiciones de contratación", description: "Condiciones de las suscripciones de pago y del servicio profesional Con asesor: precio, renovación, cancelación y facturación." },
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
            {p.registry && <li>Datos registrales: {p.registry}</li>}
            <li>Contacto: {p.email ?? "pendiente"}</li>
          </ul>
          <p>El titular opera la plataforma y sus herramientas (cuenta, calculadoras, suscripciones).</p>
          <h2 id="servicio-profesional">Servicio profesional (profesión regulada)</h2>
          <p>
            El servicio profesional del plan Con asesor y de los servicios del catálogo lo presta {PROFESSIONAL_PROVIDER.name}, {PROFESSIONAL_PROVIDER.relation}, por medio de un {PROFESSIONAL_PROVIDER.professional}. Sociedad prestadora: {PROFESSIONAL_PROVIDER.legalName}, NIF {PROFESSIONAL_PROVIDER.taxId}. Datos exigidos por el artículo 10.1 de la Ley 34/2002 (LSSI), letras a), d) y e), y por el artículo 22 de la Ley 17/2009:
          </p>
          <ProfessionalProviderDetails />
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
            <li>Servicios profesionales: la documentación necesaria para el encargo, con deber de confidencialidad profesional. Ver el apartado de <a href="#solicitudes">solicitudes del servicio profesional</a>.</li>
            <li>Analítica y publicidad de Google (solo en las páginas públicas y solo si la aceptas en el aviso de cookies): consentimiento, que puedes retirar en cualquier momento. Detalle en la <a href="/legal/cookies/">política de cookies</a>.</li>
            <li>Registros técnicos de seguridad (dirección IP, fecha, recurso): interés legítimo en proteger la plataforma. No incluyen importes ni datos fiscales.</li>
            <li>Correos de servicio y de seguridad de tu cuenta (bienvenida, aviso de nuevo inicio de sesión, cambios de contraseña, de la verificación en dos pasos o del certificado electrónico): ejecución del contrato e interés legítimo en proteger tu cuenta. No son publicidad.</li>
          </ul>
          <h2 id="correos">Correos de servicio y seguridad</h2>
          <p>
            Los enviamos a través de Resend (Plus Five Five, Inc., que opera como Resend, con sede en Estados Unidos), que actúa como encargado del tratamiento. Recibe tu dirección de correo, tu nombre si lo tenemos y el contenido del mensaje; en el aviso de inicio de sesión, la fecha y hora, el método de acceso y el navegador y sistema aproximados, nunca tu dirección IP. Las transferencias a Estados Unidos se amparan, según el acuerdo de tratamiento de datos que publica Resend, en las cláusulas contractuales tipo aprobadas por la Comisión Europea y en su adhesión al Marco de Privacidad de Datos UE-EE. UU. Guardamos solo un registro de qué aviso se envió y cuándo, sin su contenido, durante 12 meses (o hasta que borres la cuenta).
          </p>
          <h2 id="solicitudes">Solicitudes del servicio profesional (Con asesor)</h2>
          <p>
            Cuando envías el formulario de <a href="/con-asesor/">Con asesor</a> o el formulario rápido de la portada tratamos tu nombre, tu correo, el nivel y el servicio que eliges, tu mensaje y, si los das, tu teléfono y tu NIF.
          </p>
          <ul>
            <li><strong>Responsable de estas solicitudes:</strong> {PROFESSIONAL_PROVIDER.legalName} ({PROFESSIONAL_PROVIDER.name}), NIF {PROFESSIONAL_PROVIDER.taxId}, {PROFESSIONAL_PROVIDER.address}. Contacto: {PROFESSIONAL_PROVIDER.email}.</li>
            <li><strong>Para qué:</strong> estudiar tu solicitud, responderte y, si hay acuerdo, preparar la hoja de encargo.</li>
            <li><strong>Base:</strong> tu consentimiento, que das al enviar el formulario y puedes retirar cuando quieras, y las medidas precontractuales que nos pides.</li>
            <li><strong>Qué recibe {PROFESSIONAL_PROVIDER.name} y para qué:</strong> todos los datos del formulario (nombre, correo, nivel y servicio elegidos, mensaje y, si los das, teléfono y NIF), solo para estudiar tu solicitud, contactarte, preparar la hoja de encargo y, si la aceptas, prestar el servicio con secreto profesional. No se usan para publicidad ni se ceden a otras empresas.</li>
            <li><strong>Proveedores técnicos:</strong> el alojamiento de la base de datos y Resend, para los correos, los tratan por encargo y con contrato de encargado del tratamiento (ver el apartado de <a href="#correos">correos</a>).</li>
            <li><strong>Correos:</strong> el aviso al equipo comercial ({PROFESSIONAL_PROVIDER.email}) solo lleva la referencia de la solicitud; los datos se consultan en el backoffice. A tu correo enviamos un acuse de recibo sin repetir lo que escribiste (como mucho uno al día por dirección).</li>
            <li><strong>Cuánto tiempo:</strong> si se descarta o el encargo termina, la solicitud se borra 12 meses después del cierre; si queda abierta sin encargo, 12 meses después de la última gestión. Si termina en encargo, pasa al expediente del encargo: se conserva mientras dure y, después, durante los plazos legales de prescripción de las responsabilidades que puedan derivarse.</li>
            <li><strong>Tus derechos:</strong> escribe a {PROFESSIONAL_PROVIDER.email} para acceder, rectificar, suprimir, oponerte o retirar el consentimiento. También puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).</li>
          </ul>
          {/* TODO(titular): el asistente fiscal ya funciona con Anthropic (EE. UU.). Revisar con asesoría jurídica antes de
              activarlo en producción: nombrar a Anthropic como encargado del tratamiento, la transferencia internacional
              y su garantía (cláusulas tipo / DPF), el plazo de conservación del proveedor y el de las conversaciones.
              Ver docs/ASSISTANT.md, apartado «Privacidad». */}
          <h2>Inteligencia artificial</h2>
          <p>Cuando usas la lectura automática de facturas o el asistente, el contenido necesario se envía a proveedores de IA con contrato de encargado del tratamiento y sin uso para entrenamiento.</p>
          <h2 id="google">Inicio de sesión con Google</h2>
          <p>Si eliges «Continuar con Google», Google nos envía, con tu permiso, solo estos datos básicos de tu cuenta (ámbitos <code>openid</code>, <code>email</code> y <code>profile</code>):</p>
          <ul>
            <li>Tu dirección de correo electrónico y si Google la ha verificado.</li>
            <li>Tu nombre y, si la tienes, la dirección de tu foto de perfil.</li>
            <li>Un identificador interno de tu cuenta de Google.</li>
          </ul>
          <p><strong>Para qué los usamos:</strong> únicamente para crear tu cuenta, identificarte al entrar y, si nos escribes, responderte. No accedemos a tu Gmail, tu Drive, tus contactos ni a ningún otro servicio de Google, y no pedimos más permisos que esos tres.</p>
          <p><strong>Con quién los compartimos:</strong> con nadie para fines propios. No los vendemos, no los usamos para publicidad ni para entrenar modelos de inteligencia artificial y no los cedemos a terceros. Solo los tratan, por cuenta nuestra, los proveedores técnicos que alojan el servicio (base de datos y autenticación), con contrato de encargado del tratamiento.</p>
          <p><strong>Cuánto tiempo:</strong> mientras tengas la cuenta. Si la borras, se eliminan con ella, salvo lo que la ley nos obligue a conservar (por ejemplo, las facturas de tu suscripción).</p>
          <p><strong>Cómo retirar el permiso o borrar tus datos:</strong> puedes revocar el acceso en cualquier momento desde <a href="https://myaccount.google.com/permissions" rel="noopener noreferrer">la página de permisos de tu cuenta de Google</a>, descargar tus datos o borrar tu cuenta desde Ajustes, dentro de la app, o pedírnoslo en {SITE.contact.email}.</p>
          <p>El uso que hacemos de la información recibida de las API de Google cumple la <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer">Política de datos de usuario de los servicios de las API de Google</a>, incluidos los requisitos de uso limitado.</p>
          <h2>Seguridad</h2>
          <p>Las conexiones van cifradas (HTTPS), cada persona solo puede ver sus propios datos por las reglas de acceso de la base de datos, y puedes activar un segundo factor de autenticación en Ajustes → Seguridad.</p>
          <h2>Tus derechos</h2>
          <p>Acceso, rectificación, supresión, oposición, limitación y portabilidad, y reclamación ante la Agencia Española de Protección de Datos. Puedes descargar todos tus datos o borrar tu cuenta tú mismo desde Ajustes, o escribirnos a {SITE.contact.email}.</p>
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
          <h2 id="servicio-profesional">Servicio profesional «Con asesor» y servicios puntuales</h2>
          <p>
            Lo anterior se refiere a las suscripciones de la plataforma. El servicio profesional (plan Con asesor y servicios del catálogo) se rige por estas reglas y por la hoja de encargo que firmes:
          </p>
          <ul>
            <li>Lo presta {PROFESSIONAL_PROVIDER.name}, {PROFESSIONAL_PROVIDER.relation}, por medio de un {PROFESSIONAL_PROVIDER.professional}. Sus datos de profesión regulada y de seguro están al final de este apartado.</li>
            <li>Se solicita en <a href="/con-asesor/">el formulario de Con asesor</a>. Te respondemos en {PROFESSIONAL_PROVIDER.responseTime} y, si encaja, te enviamos la hoja de encargo con el alcance y los honorarios. Puedes leer antes la <a href="/con-asesor/hoja-de-encargo/">hoja de encargo modelo</a>.</li>
            <li>Nada se cobra con la solicitud. Los honorarios se pagan por adelantado, con un enlace de pago que te enviamos tras aceptar la hoja; no pasan por el pago automático de la web.</li>
            <li>El plan Con asesor es mensual y sin permanencia: la baja tiene efecto al final del mes pagado. Los servicios puntuales tienen presupuesto cerrado.</li>
            <li>La presentación ante la Agencia Tributaria se hace con tu autorización (apoderamiento ante la AEAT) y nada se da por presentado sin el justificante oficial.</li>
            <li>Desistimiento: si eres consumidor, tienes 14 días naturales desde que aceptas la hoja de encargo. Si pides que empecemos antes y el servicio se presta por completo dentro de ese plazo, pierdes el derecho a desistir; si se presta en parte, pagas solo lo hecho.</li>
          </ul>
          <ProfessionalProviderDetails />
        </>
      )}
      {id === "cookies" && (
        <>
          {/* TODO(titular): completar con las cookies exactas según las etiquetas que se configuren en el contenedor de
              Google Tag Manager (GTM-TWMZ6G7B): nombre, finalidad, duración y proveedor de cada una; la identidad y la
              dirección de Google (Google Ireland Limited / Google LLC) y la transferencia internacional. Revisar con
              asesoría jurídica antes de activar nuevas etiquetas (cambiar CONSENT_VERSION en src/lib/consent/consent.ts
              obliga a pedir el consentimiento de nuevo). */}
          <h2>Qué son las cookies</h2>
          <p>Son pequeños archivos que se guardan en tu dispositivo al visitar una web. Usamos también otras tecnologías similares, como el almacenamiento local del navegador. Solo instalamos cookies que no son necesarias si nos das tu consentimiento, y rechazarlas es tan fácil como aceptarlas.</p>

          <h2>Cookies necesarias (siempre activas)</h2>
          <p>Permiten el funcionamiento y la seguridad del sitio y no necesitan consentimiento.</p>
          <ul>
            <li>Sesión y acceso a tu cuenta (prefijo «sb-» y cookies de verificación en dos pasos): mantienen tu sesión iniciada. Solo se usan en el área privada y en el acceso.</li>
            <li>afd_consent: recuerda tu elección sobre las cookies. Duración: 12 meses.</li>
            <li>Almacenamiento local del navegador: las calculadoras guardan tu última simulación y no se envía a nuestros servidores. Puedes borrarla cuando quieras.</li>
          </ul>

          <h2>Cookies de analítica (solo con tu consentimiento)</h2>
          <p>
            En las páginas públicas cargamos Google Tag Manager con todas las cookies de Google desactivadas por defecto (modo de consentimiento
            de Google). Mientras no las aceptes, o si las rechazas, las etiquetas de Google no guardan ni leen cookies en tu navegador, aunque
            pueden enviar a Google avisos sin cookies ni identificadores para medir de forma agregada. Si las aceptas, Google Analytics usa sus
            cookies para saber qué páginas se visitan y qué acciones se hacen (pulsar «Llamar», «WhatsApp» o «Pedir presupuesto» y enviar la
            solicitud del servicio Con asesor) y mejorar el sitio. Nunca enviamos tu nombre, correo, teléfono ni el contenido de los formularios.
            En el área privada y en las páginas de acceso no se carga nada de Google.
          </p>
          <ul>
            <li>Proveedor: Google. Cookies habituales de Google Analytics: _ga y _ga_&lt;identificador&gt; (hasta 2 años) y _gid (24 horas).</li>
            <li>Finalidad: estadísticas de uso agregadas.</li>
          </ul>

          <h2>Cookies de publicidad (solo con tu consentimiento, desactivadas por defecto)</h2>
          <p>Medición de campañas y publicidad de Google (por ejemplo, _gcl_*), solo si activas esta categoría. Al ajustar tu elección usamos el modo de consentimiento de Google (Consent Mode v2).</p>

          <h2>Dónde no usamos analítica</h2>
          <p>No cargamos Google Tag Manager en el área privada (/app), el backoffice, ni en las pantallas de acceso, registro, recuperación de contraseña y aceptación de condiciones, porque contienen datos financieros y de autenticación.</p>

          <h2>Cambiar o retirar tu elección</h2>
          <p>
            Puedes modificar tu elección cuando quieras, y la retirada es tan sencilla como el consentimiento:{" "}
            <CookieSettingsButton className="font-semibold text-cuadra underline underline-offset-4" />. También puedes borrar las cookies desde la
            configuración de tu navegador. Volveremos a preguntarte como máximo a los 12 meses o si cambian los proveedores o los fines.
          </p>
        </>
      )}
    </PageShell>
  );
}
