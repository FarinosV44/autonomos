import type { Metadata } from "next";
import { PageShell } from "@/components/content/PageShell";
import { ProfessionalProviderDetails } from "@/components/content/ProfessionalProvider";
import { getPlan, IVA_PERCENT, priceBreakdown } from "@/content/pricing";
import { ENGAGEMENT_LETTER_VERSION, insuranceValidUntil, PROFESSIONAL_PROVIDER } from "@/content/provider";
import { ACTIVE_SERVICES, AEAT_FILING_NOTE, SOCIAL_SECURITY_NOTE } from "@/content/services";
import { formatEur } from "@/lib/format";


export const metadata: Metadata = {
  title: "Hoja de encargo modelo del servicio Con asesor",
  description: "Modelo de hoja de encargo de Praetoria Abogados para el servicio Con asesor: partes, objeto, honorarios, duración, secreto profesional, seguro y quejas.",
  alternates: { canonical: "/con-asesor/hoja-de-encargo/" },
  robots: { index: false },
};

// Bajo /con-asesor: CSP estricta con nonce, se pinta por petición.
export const dynamic = "force-dynamic";

export default function Page() {
  const p = PROFESSIONAL_PROVIDER;
  const plan = getPlan("profesional");
  return (
    <PageShell
      title="Hoja de encargo (modelo)"
      lead="El texto que firmarás antes de empezar. Lo publicamos para que lo leas con calma; la hoja definitiva llevará tus datos, el nivel o el servicio elegido y los honorarios acordados."
      crumbs={[
        { href: "/precios/", label: "Precios" },
        { href: "/con-asesor/", label: "Con asesor" },
        { href: "/con-asesor/hoja-de-encargo/", label: "Hoja de encargo" },
      ]}
    >
      <p className="rounded-md border border-hacienda/40 bg-hacienda-claro p-3 text-hacienda-fuerte" data-testid="engagement-review">
        Modelo pendiente de revisión por el letrado antes del primer encargo. Versión {ENGAGEMENT_LETTER_VERSION}. Puedes imprimirlo o guardarlo como PDF desde tu navegador.
      </p>

      <h2 id="partes">1. Partes</h2>
      <p>
        <strong>El profesional:</strong> {p.legalName} ({p.name}), NIF {p.taxId}, {p.relation} de la plataforma, por medio de {p.professional}, con domicilio profesional en {p.address}.
      </p>
      <p>
        <strong>El cliente:</strong> la persona o empresa que figure en la hoja definitiva (nombre o razón social, NIF, domicilio y correo electrónico).
      </p>
      <p>
        La plataforma Asesoría Fiscal Digital y sus herramientas (cuenta, calculadoras, libros, avisos) las opera su titular, indicado en el <a href="/legal/aviso-legal/">aviso legal</a>, con sus propias <a href="/legal/condiciones/">condiciones de contratación</a>. Este encargo cubre solo el servicio profesional.
      </p>

      <h2 id="objeto">2. Objeto del encargo</h2>
      <p>El nivel del plan Con asesor o el servicio puntual que se marque en la hoja definitiva:</p>
      <ul>
        {plan.tiers?.map((t) => (
          <li key={t.id}>
            <strong>{t.name}:</strong> {t.summary}
          </li>
        ))}
        {ACTIVE_SERVICES().map((s) => (
          <li key={s.id}>
            <strong>{s.name}:</strong> {s.summary}
          </li>
        ))}
      </ul>
      <p>
        {AEAT_FILING_NOTE} {SOCIAL_SECURITY_NOTE} Nada se presenta sin tu autorización expresa y nada se da por presentado sin el justificante oficial.
      </p>
      <p>
        No incluye, salvo que se pacte por escrito: procedimientos de inspección, procedimientos judiciales, contabilidad mercantil, nóminas ni obligaciones de otros países. Lo que no esté en el objeto se presupuesta aparte antes de hacerlo.
      </p>

      <h2 id="honorarios">3. Honorarios</h2>
      <ul>
        {plan.tiers?.map((t) => (
          <li key={t.id}>
            {t.name}: {formatEur(t.monthly)} al mes + IVA del {IVA_PERCENT} % ({formatEur(priceBreakdown(t.monthly).total)} al mes con IVA).
          </li>
        ))}
        <li>Servicios puntuales: presupuesto cerrado que se fija en la hoja definitiva antes de empezar.</li>
      </ul>
      <p>
        Los honorarios se pagan por adelantado con el enlace de pago que te enviamos tras aceptar la hoja. Las tasas, aranceles de notaría y registro y demás gastos de terceros no están incluidos y se pagan aparte, con su justificante. Los honorarios no dependen del resultado. La primera consulta para valorar tu caso ({PROFESSIONAL_PROVIDER.freeConsultation.minutes} minutos, por teléfono o videollamada) es gratuita, no crea encargo y no incluye asesoramiento por escrito.
      </p>

      <h2 id="duracion">4. Duración y baja</h2>
      <p>
        El plan Con asesor es mensual y se renueva cada mes, sin permanencia. Puedes darte de baja cuando quieras escribiendo a {p.email}: la baja tiene efecto al final del mes ya pagado y no se te vuelve a cobrar. Los servicios puntuales terminan al completar su objeto.
      </p>
      <p>
        Si te das de baja con una declaración en curso, te avisaremos de lo pendiente y de sus plazos y te entregaremos la documentación y los justificantes que tengamos. El profesional también puede renunciar al encargo por causa justificada, avisándote con tiempo suficiente para que no se pierda ningún plazo.
      </p>

      <h2 id="cliente">5. Lo que necesitamos de ti</h2>
      <ul>
        <li>Información completa y veraz, y la documentación a tiempo para cumplir los plazos.</li>
        <li>La autorización para presentar en tu nombre (apoderamiento ante la AEAT) cuando el objeto la requiera.</li>
        <li>Revisar y confirmar cada declaración antes de presentarla.</li>
      </ul>

      <h2 id="secreto">6. Secreto profesional</h2>
      <p>
        El profesional guarda secreto sobre todo lo que conozca por razón del encargo, conforme al Estatuto General de la Abogacía Española y al Código Deontológico. El deber se mantiene después de terminar el encargo y alcanza a quienes colaboren con el despacho.
      </p>

      <h2 id="conflictos">7. Conflicto de intereses</h2>
      <p>
        Antes de aceptar el encargo se comprueba que no hay conflicto de intereses con otros clientes. Si apareciera después, te lo diremos de inmediato y, si no se puede resolver conforme a las normas deontológicas, el profesional renunciará al encargo sin perjudicar tus plazos.
      </p>

      <h2 id="seguro">8. Seguro de responsabilidad civil profesional</h2>
      <p>
        {p.insurance.insurer}, {p.insurance.policyHolder}, con cobertura de {p.insurance.coverage} para la {p.insurance.scope}, vigente hasta el {insuranceValidUntil()} y renovable ({p.insurance.law}). Ámbito territorial: {p.insurance.territory}. Contacto de la aseguradora: <a href={p.insurance.insurerUrl} rel="noopener noreferrer">{p.insurance.insurerUrl.replace("https://", "")}</a>.
      </p>

      <h2 id="datos">9. Protección de datos</h2>
      <p>
        {p.legalName} ({p.name}), NIF {p.taxId}, es responsable de los datos del encargo. Los trata para prestar el servicio (ejecución del encargo) y para cumplir sus obligaciones legales, incluidas, cuando proceda, las de prevención del blanqueo de capitales (Ley 10/2010). Los conserva mientras dure el encargo y, después, durante los plazos legales de prescripción de responsabilidades. Solo se comunican a las Administraciones cuando el encargo o la ley lo exigen. Puedes ejercer tus derechos de acceso, rectificación, supresión, oposición, limitación y portabilidad escribiendo a {p.email}, y reclamar ante la Agencia Española de Protección de Datos.
      </p>
      <p>
        Los datos que guardes en tu cuenta de la plataforma siguen bajo la <a href="/legal/privacidad/">política de privacidad</a> de su titular.
      </p>

      <h2 id="quejas">10. Quejas</h2>
      <p>
        Puedes escribirnos a {p.email} y te responderemos en el plazo máximo de un mes. También puedes presentar una queja ante el {p.bar.name}, que tiene un servicio de atención a los consumidores y usuarios (art. 12 de la Ley 2/1974, de Colegios Profesionales): <a href={p.bar.url} rel="noopener noreferrer">{p.bar.url.replace(/^https:\/\//, "").replace(/\/$/, "")}</a>.
      </p>

      <h2 id="conflictos-resolucion">11. Resolución de conflictos y ley aplicable</h2>
      <p>
        Las partes intentarán resolver cualquier desacuerdo de buena fe. Sobre los honorarios se podrá pedir el dictamen o la mediación del {p.bar.short}. El encargo se rige por la ley española; si eres consumidor, puedes acudir a los tribunales de tu domicilio.
      </p>

      <h2 id="normas">12. Datos del profesional (profesión regulada)</h2>
      <ProfessionalProviderDetails />

      <h2 id="aceptacion">13. Aceptación</h2>
      <p>
        La hoja definitiva se acepta por escrito (firma o aceptación expresa por correo electrónico) antes de empezar. El servicio comienza cuando la hoja está aceptada y el primer pago, hecho.
      </p>
    </PageShell>
  );
}
