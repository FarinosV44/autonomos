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
  mcpUrl: process.env.NEXT_PUBLIC_MCP_URL ?? "https://mcp.asesoriafiscaldigital.es/mcp",
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "https://api.asesoriafiscaldigital.es/v1",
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
  provider: {
    legalName: null as string | null,
    taxId: null as string | null,
    address: null as string | null,
    email: "comercial@asesoriafiscaldigital.es" as string | null,
  },
} as const;
