import { SITE } from "@/content/site";

/**
 * Información básica de protección de datos (primera capa del art. 11 LOPDGDD) que se ve junto a la casilla de
 * aceptación al crear una cuenta, por correo o con Google. Los datos del prestador están pendientes de revisión
 * jurídica (docs/LEGAL-REVIEW.md): hasta que haya razón social se muestra la marca.
 */
export function DataProtectionNotice() {
  const responsible = SITE.provider.legalName ?? SITE.brand;
  const contact = SITE.provider.email ?? SITE.contact.email;
  return (
    <section aria-labelledby="rgpd-info" className="rounded-lg border border-linea-suave bg-papel p-4 text-sm text-tinta-2" data-testid="data-protection-notice">
      <h2 id="rgpd-info" className="font-semibold text-tinta">
        Protección de datos
      </h2>
      <dl className="mt-2 space-y-1.5">
        <div>
          <dt className="inline font-medium text-tinta">Responsable: </dt>
          <dd className="inline">{responsible}.</dd>
        </div>
        <div>
          <dt className="inline font-medium text-tinta">Finalidad: </dt>
          <dd className="inline">crear y gestionar tu cuenta y prestarte el servicio (cálculos, facturas y calendario).</dd>
        </div>
        <div>
          <dt className="inline font-medium text-tinta">Base jurídica: </dt>
          <dd className="inline">ejecución del servicio que solicitas (art. 6.1.b RGPD).</dd>
        </div>
        <div>
          <dt className="inline font-medium text-tinta">Derechos: </dt>
          <dd className="inline">
            acceso, rectificación, supresión, oposición, limitación y portabilidad, escribiendo a{" "}
            <a className="break-all text-cuadra underline underline-offset-2" href={`mailto:${contact}`}>
              {contact}
            </a>
            .
          </dd>
        </div>
      </dl>
      <p className="mt-2">
        Más información en la{" "}
        <a className="text-cuadra underline underline-offset-2" href="/legal/privacidad/" target="_blank" rel="noopener noreferrer">
          política de privacidad
          <span className="sr-only"> (se abre en una pestaña nueva)</span>
        </a>
        .
      </p>
    </section>
  );
}
