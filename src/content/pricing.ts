/**
 * Planes. FUENTE ÚNICA de precios para web, checkout, MCP y backoffice (los precios
 * de Stripe se vinculan por `stripeLookupKey`). Precios PROPUESTOS pendientes de validación
 * económica (docs/PRICING.md): `approved: false` impide activar cobros reales.
 */
/** Se activa junto con el cobro (BILLING_ENABLED=true en el entorno de Hostinger). */
export const PRICING_APPROVED = process.env.BILLING_ENABLED === "true";

export type PlanId = "free" | "digital" | "pro" | "profesional";

export interface Plan {
  id: PlanId;
  name: string;
  monthly: number;
  yearly: number;
  fromPrice?: boolean;
  description: string;
  /** Disponible hoy. */
  features: string[];
  /** Anunciado pero aún no disponible: se muestra como «Próximamente» y no se vende como incluido. */
  upcoming?: string[];
  /** Servicio profesional (personas): se muestra aparte de las herramientas, bajo encargo y sin prometerlo como disponible. */
  advisory?: string[];
  advisoryNote?: string;
  limits: { ocrDocsPerMonth: number; assistantMessagesPerMonth: number; mcpCallsPerDay: number };
  stripeLookupKey?: { monthly: string; yearly: string };
  highlighted?: boolean;
}

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Gratis",
    monthly: 0,
    yearly: 0,
    description: "Para entender tus números antes de dar el paso.",
    features: [
      "Todas las calculadoras",
      "Calendario fiscal personalizado y en tu agenda",
      "Servidor MCP con calculadoras públicas",
      "Registro manual de ingresos y gastos con resumen trimestral",
      "Guardar tus simulaciones en tu cuenta",
      "Asistente fiscal con fuentes (10 preguntas al mes)",
    ],
    limits: { ocrDocsPerMonth: 0, assistantMessagesPerMonth: 10, mcpCallsPerDay: 100 },
  },
  {
    id: "digital",
    name: "Digital",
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
      "Asistente fiscal con fuentes",
      "Apoyas el desarrollo y fijas tu precio de lanzamiento",
    ],
    upcoming: ["Lectura automática de 30 facturas al mes"],
    limits: { ocrDocsPerMonth: 30, assistantMessagesPerMonth: 150, mcpCallsPerDay: 500 },
    stripeLookupKey: { monthly: "digital_monthly", yearly: "digital_yearly" },
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 19.9,
    yearly: 199,
    description: "Más volumen, informes y automatizaciones.",
    features: ["Todo lo de Digital", "Asistente de decisiones 2027 con tus datos: IVA anual, pago fraccionado del IRPF, módulos y SL, con plazos", "Informes trimestrales y anuales para imprimir, con exportación a CSV", "Avisos personalizados de plazos, también en tu calendario (.ics)", "Prioridad en las nuevas funciones"],
    upcoming: ["Lectura automática de 150 facturas al mes", "Acceso a tu cuenta desde tu IA (MCP)"],
    limits: { ocrDocsPerMonth: 150, assistantMessagesPerMonth: 600, mcpCallsPerDay: 2000 },
    stripeLookupKey: { monthly: "pro_monthly", yearly: "pro_yearly" },
    highlighted: true,
  },
  {
    id: "profesional",
    name: "Con asesor",
    monthly: 39.9,
    yearly: 399,
    fromPrice: true,
    description: "Todo lo de Pro, más un profesional para tus trimestrales, bajo encargo.",
    features: ["Todo lo de Pro"],
    // Servicio profesional, aparte de las herramientas: ningún servicio de src/content/services.ts está activo todavía.
    advisory: ["Revisión profesional de cada trimestre", "Presentación del 303 y del 130 con tu autorización", "Soporte prioritario con respuesta humana"],
    advisoryNote: "Se contrata tras hablar con nosotros, con hoja de encargo. Aún no está abierto.",
    // Se contrata tras hablar con nosotros (hoja de encargo), no en el checkout en línea.
    limits: { ocrDocsPerMonth: 300, assistantMessagesPerMonth: 1000, mcpCallsPerDay: 2000 },
    stripeLookupKey: { monthly: "profesional_monthly", yearly: "profesional_yearly" },
  },
];

export function getPlan(id: PlanId): Plan {
  return PLANS.find((p) => p.id === id)!;
}
