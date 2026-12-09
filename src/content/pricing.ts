/**
 * Planes. FUENTE ÚNICA de precios, límites y textos para web, matriz, checkout, MCP y backoffice (los precios
 * de Stripe se vinculan por `stripeLookupKey`). Precios PROPUESTOS pendientes de validación
 * económica (docs/PRICING.md): `approved: false` impide activar cobros reales.
 *
 * Esto son los VALORES POR DEFECTO del código. El titular puede sobrescribir lo que se MUESTRA (precio, límites) y
 * dar excepciones por usuario desde /admin/planes/ sin desplegar: ver `src/server/billing/entitlements.ts`.
 * Stripe cobra lo que dice su Price (scripts/stripe-setup.mjs): cambiar un precio de cobro exige ese script.
 */
/** Se activa junto con el cobro (BILLING_ENABLED=true en el entorno de Hostinger). */
export const PRICING_APPROVED = process.env.BILLING_ENABLED === "true";

/** IVA general en España que se suma a los precios (todos se anuncian SIN IVA). */
export const IVA_PERCENT = 21;

export type PlanId = "free" | "digital" | "pro" | "profesional";

/** Límites por plan. `null` = sin límite. */
export interface PlanLimits {
  /** Documentos leídos con IA por mes (en «Gratis», 3 en total de prueba). */
  aiDocumentsPerMonth: number;
  assistantMessagesPerMonth: number;
  mcpCallsPerDay: number;
  /** Almacenamiento de documentos, en MB. */
  storageMb: number;
  /** Simulaciones guardadas en la cuenta. */
  savedSimulations: number | null;
  /** Ingresos y gastos dados de alta a mano al mes. */
  manualOperationsPerMonth: number | null;
  /** Acceso a tu cuenta desde tu IA (MCP privado). */
  mcpPrivate: boolean;
}

/** Claves numéricas de los límites (las que admiten excepción por usuario y edición en /admin/planes/). */
export const LIMIT_KEYS = ["aiDocumentsPerMonth", "assistantMessagesPerMonth", "mcpCallsPerDay", "storageMb", "savedSimulations", "manualOperationsPerMonth"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

/** Nivel interno del plan con asesor: se contrata tras hablar con nosotros (hoja de encargo). */
export interface AdvisoryTier {
  id: "esencial" | "completo" | "avanzado";
  name: string;
  monthly: number;
  summary: string;
}

export interface Plan {
  id: PlanId;
  name: string;
  /** Una línea que resume para qué sirve. */
  tagline: string;
  monthly: number;
  yearly: number;
  fromPrice?: boolean;
  description: string;
  /** Disponible hoy. */
  features: string[];
  /** Servicio profesional (personas): se muestra aparte de las herramientas y se contrata con hoja de encargo. */
  advisory?: string[];
  advisoryNote?: string;
  /** Niveles internos del servicio profesional (solo «Con asesor»). */
  tiers?: AdvisoryTier[];
  limits: PlanLimits;
  stripeLookupKey?: { monthly: string; yearly: string };
  highlighted?: boolean;
}

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Gratis",
    tagline: "Entiende tus impuestos",
    monthly: 0,
    yearly: 0,
    description: "Para entender tus números antes de dar el paso.",
    features: [
      "Todas las calculadoras",
      "Calendario fiscal personalizado y en tu agenda",
      "Servidor MCP con calculadoras públicas",
      "Registro manual de ingresos y gastos con resumen trimestral",
      "Guardar tus simulaciones en tu cuenta",
      "Cierre de año guiado, paso a paso",
      "Asistente fiscal con fuentes (10 preguntas al mes)",
    ],
    limits: { aiDocumentsPerMonth: 3, assistantMessagesPerMonth: 10, mcpCallsPerDay: 100, storageMb: 100, savedSimulations: 5, manualOperationsPerMonth: 20, mcpPrivate: false },
  },
  {
    id: "digital",
    name: "Digital",
    tagline: "Controla y gestiona tus impuestos",
    monthly: 9.9,
    yearly: 99,
    description: "Llevas tus impuestos tú, con todo calculado y organizado.",
    features: [
      "Todo lo del plan gratuito",
      "Cifras del 303 y del 130 de cada trimestre con tus facturas",
      "Reserva fiscal en tiempo real",
      "Libros registro de ingresos y gastos, exportables a CSV",
      "Panel «Tu dinero frente a Hacienda»: lo que es de Hacienda y lo que es tuyo, con los próximos plazos y su importe estimado",
      "«¿Por qué esta cifra?»: fórmula, datos y norma en cada cálculo",
      "«Tu renta de autónomo»: estimación de tu declaración de la renta con las facturas de tu libro y tus pagos del 130",
      "Importador CSV (formato AEAT y mapeo de columnas)",
      "Hojas de los resúmenes anuales: 390, 347, 190 y 180",
      "Facturas emitidas y recibidas con avisos de cobro y de pago",
      "Asistente fiscal con fuentes",
    ],
    limits: { aiDocumentsPerMonth: 50, assistantMessagesPerMonth: 100, mcpCallsPerDay: 500, storageMb: 2048, savedSimulations: 100, manualOperationsPerMonth: null, mcpPrivate: false },
    stripeLookupKey: { monthly: "digital_monthly", yearly: "digital_yearly" },
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "Automatiza y optimiza tu fiscalidad",
    monthly: 19.9,
    yearly: 199,
    description: "Más volumen, informes y automatizaciones.",
    features: ["Todo lo de Digital", "Asistente de decisiones 2027 con tus datos: IVA anual, pago fraccionado del IRPF, módulos y SL, con plazos", "Informes trimestrales y anuales para imprimir, con exportación a CSV", "Avisos personalizados de plazos, también en tu calendario (.ics)", "Conciliación bancaria con tu extracto (Norma 43 o CSV)", "Cuadro de amortizaciones de tus bienes, con su entrada en el 130 y en la renta", "Predicción de tesorería a 13 semanas: cobros, pagos, impuestos y cuota de autónomos en su fecha", "Prioridad en las nuevas funciones"],
    limits: { aiDocumentsPerMonth: 250, assistantMessagesPerMonth: 500, mcpCallsPerDay: 2000, storageMb: 10240, savedSimulations: 100, manualOperationsPerMonth: null, mcpPrivate: true },
    stripeLookupKey: { monthly: "pro_monthly", yearly: "pro_yearly" },
    highlighted: true,
  },
  {
    id: "profesional",
    name: "Con asesor",
    tagline: "Delega tus obligaciones fiscales",
    monthly: 39.9,
    yearly: 439,
    fromPrice: true,
    description: "Todo lo de Pro, más un profesional para tus trimestrales, bajo encargo.",
    features: ["Todo lo de Pro"],
    // Servicio profesional, aparte de las herramientas: lo presta Praetoria Abogados (src/content/provider.ts).
    advisory: ["Revisión profesional de cada trimestre", "Presentación del 303 y del 130 con tu autorización", "Soporte prioritario con respuesta humana"],
    advisoryNote: "Lo presta Praetoria Abogados, despacho del mismo grupo. Lo solicitas con un formulario, te respondemos en 24 horas laborables y se contrata con hoja de encargo.",
    tiers: [
      { id: "esencial", name: "Esencial", monthly: 39.9, summary: "Revisión de tus trimestrales y soporte prioritario." },
      { id: "completo", name: "Completo", monthly: 59.9, summary: "Esencial, más la presentación de tus modelos periódicos con tu autorización." },
      { id: "avanzado", name: "Avanzado", monthly: 89.9, summary: "Completo, con más volumen de operaciones y revisión continua." },
    ],
    // Se solicita en /con-asesor/ y se contrata con hoja de encargo, no en el checkout en línea (cobro por enlace de pago).
    limits: { aiDocumentsPerMonth: 250, assistantMessagesPerMonth: 500, mcpCallsPerDay: 2000, storageMb: 10240, savedSimulations: 100, manualOperationsPerMonth: null, mcpPrivate: true },
    stripeLookupKey: { monthly: "profesional_monthly", yearly: "profesional_yearly" },
  },
];

export function getPlan(id: PlanId): Plan {
  return PLANS.find((p) => p.id === id)!;
}

/** Desglose de un precio sin IVA: base, IVA y total, redondeados a céntimos. */
export function priceBreakdown(net: number, ivaPercent: number = IVA_PERCENT): { net: number; vat: number; total: number } {
  const cents = Math.round(net * 100);
  const vat = Math.round((cents * ivaPercent) / 100);
  return { net: cents / 100, vat: vat / 100, total: (cents + vat) / 100 };
}
