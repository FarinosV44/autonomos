import { PROFESSIONAL_PROVIDER } from "@/content/provider";

/**
 * Primera capa de protección de datos y texto del consentimiento de las solicitudes del servicio profesional. Lo comparten
 * el formulario completo (/con-asesor/) y el rápido de la portada: el mismo texto para la misma ADVISORY_CONSENT_VERSION.
 * Si cambia algo de aquí, sube la versión en src/lib/advisory-request.ts.
 */
export function AdvisoryPrivacyText() {
  return (
    <>
      Responsable: {PROFESSIONAL_PROVIDER.legalName} ({PROFESSIONAL_PROVIDER.name}), NIF {PROFESSIONAL_PROVIDER.taxId}. Usa estos datos solo para estudiar tu solicitud, responderte y preparar la hoja de encargo; no se ceden a otras empresas. Si no hay encargo, se borran 12 meses después del cierre o de la última gestión. Puedes ejercer tus derechos escribiendo a {PROFESSIONAL_PROVIDER.email}. Más detalle en la{" "}
      {/* Pestaña nueva: así no se pierde lo que ya se ha escrito en el formulario. */}
      <a href="/legal/privacidad/#solicitudes" target="_blank" rel="noopener" className="font-semibold text-cuadra underline underline-offset-4">
        política de privacidad
      </a>
      .
    </>
  );
}

export const ADVISORY_CONSENT_LABEL = `He leído la información sobre protección de datos y acepto que ${PROFESSIONAL_PROVIDER.name} trate mis datos para atender esta solicitud.`;
