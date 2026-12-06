/**
 * Datos del sitio. Los datos del prestador (razón social, NIF, domicilio, colegiación del
 * abogado) están PENDIENTES: ver docs/LEGAL-REVIEW.md. No inventar ninguno.
 */
/** Versión de la política de privacidad que acepta quien se registra (se guarda con el consentimiento). */
export const PRIVACY_POLICY_VERSION = "2026-11-30";

export const SITE = {
  brand: "Asesoría Fiscal Digital",
  domain: "asesoriafiscaldigital.es",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://asesoriafiscaldigital.es",
  mcpUrl: process.env.NEXT_PUBLIC_MCP_URL ?? "https://asesoriafiscaldigital.es/api/mcp",
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "https://asesoriafiscaldigital.es/api/v1",
  tagline: "Tus impuestos, bajo control.",
  description:
    "Asesoría fiscal online para autónomos: calcula cuánto ganas de verdad, cuánto reservar para Hacienda y qué tienes que presentar cada trimestre. Calculadoras gratuitas con fuentes oficiales.",
  /** Entorno: staging no se indexa. */
  isProduction: (process.env.SITE_ENV ?? "staging") === "production",
  /**
   * Proyecto hermano del grupo (ver docs/BUSINESS-SCOPE.md). Solo se enlaza cuando hay una
   * necesidad real del cliente; nunca se comparten datos personales.
   */
  sister: {
    name: "European Commerce Compliance",
    url: "https://asesoriafiscalecommerce.es/",
    utm: "utm_source=asesoriafiscaldigital&utm_medium=referral&utm_campaign=cross-sell",
    covers: "comercio electrónico internacional, Amazon FBA, OSS e IOSS, registro de IVA en otros países, representación fiscal, EPR y GPSR",
  },
  /** Canales de contacto públicos. El teléfono es la centralita de Praetoria Abogados. */
  contact: {
    email: "comercial@asesoriafiscaldigital.es",
    phone: "960 382 362",
    phoneIntl: "+34960382362",
    whatsapp: "687 128 139",
    whatsappIntl: "+34687128139",
  },
  /** Titular de la web y de las suscripciones (confirmado por el dueño el 2026-12-03; datos registrales de Farvertrans-Deca lib/legal-entity.ts). */
  provider: {
    legalName: "PRAETORIA TECNOLOGICA, S.L." as string | null,
    taxId: "B05689351" as string | null,
    address: "Calle Pintor Francisco Ribalta 4 A, 46540 El Puig de Santa María, Valencia, España" as string | null,
    registry: "Inscrita en el Registro Mercantil de Valencia, Sección 8, Hoja V-238112, inscripción 1.ª, de 1 de octubre de 2026." as string | null,
    email: "comercial@asesoriafiscaldigital.es" as string | null,
  },
} as const;
