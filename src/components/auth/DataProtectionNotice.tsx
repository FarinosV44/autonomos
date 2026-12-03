import { SITE } from "@/content/site";

/**
 * Información básica de protección de datos (primera capa del art. 11 LOPDGDD) en una sola línea de letra pequeña,
 * debajo de la casilla «Acepto los términos y condiciones» (al estilo de DECA). Los datos del prestador están
 * pendientes de revisión jurídica (docs/LEGAL-REVIEW.md): hasta que haya razón social se muestra la marca.
 */
export function DataProtectionNotice() {
  const responsible = SITE.provider.legalName ? `${SITE.provider.legalName} (${SITE.brand})` : SITE.brand;
  const contact = SITE.provider.email ?? SITE.contact.email;
  return (
    <p className="text-xs leading-relaxed text-tinta-3" data-testid="data-protection-notice">
      <strong className="font-medium">Responsable:</strong> {responsible}. <strong className="font-medium">Finalidad:</strong> gestionar tu cuenta y prestarte el servicio.{" "}
      <strong className="font-medium">Base jurídica:</strong> el contrato (art. 6.1.b RGPD). <strong className="font-medium">Derechos:</strong> acceso, supresión y demás, en{" "}
      <a className="break-all underline underline-offset-2" href={`mailto:${contact}`}>
        {contact}
      </a>
      . Más información en la{" "}
      <a className="underline underline-offset-2" href="/legal/privacidad/" target="_blank" rel="noopener noreferrer">
        política de privacidad
        <span className="sr-only"> (se abre en una pestaña nueva)</span>
      </a>
      .
    </p>
  );
}
