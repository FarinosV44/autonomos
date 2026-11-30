/**
 * Planes. FUENTE ÚNICA de precios para web, checkout, MCP y backoffice (los precios
 * de Stripe se vinculan por `stripeLookupKey`). Precios PROPUESTOS pendientes de validación
 * económica (docs/PRICING.md): `approved: false` impide activar cobros reales.
 */
export const PRICING_APPROVED = false;

export type PlanId = "free" | "digital" | "pro" | "profesional";

export interface Plan {
  id: PlanId;
  name: string;
  monthly: number;
  yearly: number;
  fromPrice?: boolean;
  description: string;
  features: string[];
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
    features: ["Todas las calculadoras", "Calendario fiscal personalizado y en tu agenda", "Guardar simulaciones", "Servidor MCP con calculadoras públicas"],
    limits: { ocrDocsPerMonth: 0, assistantMessagesPerMonth: 10, mcpCallsPerDay: 100 },
  },
  {
    id: "digital",
    name: "Digital",
    monthly: 9.9,
    yearly: 99,
    description: "Llevas tus impuestos tú, con todo calculado y organizado.",
    features: [
      "Ingresos, gastos y libros registro",
      "Lectura automática de 30 facturas al mes",
      "Borradores del 303 y del 130 cada trimestre",
      "Reserva fiscal en tiempo real",
      "Asistente fiscal con fuentes",
    ],
    limits: { ocrDocsPerMonth: 30, assistantMessagesPerMonth: 150, mcpCallsPerDay: 500 },
    stripeLookupKey: { monthly: "digital_monthly", yearly: "digital_yearly" },
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 19.9,
    yearly: 199,
    description: "Más volumen, informes y automatizaciones.",
    features: ["Todo lo de Digital", "150 facturas al mes", "Informes y exportaciones", "Alertas personalizadas", "Acceso a tu cuenta desde tu IA (MCP)"],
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
    description: "Un profesional revisa y presenta tus trimestrales.",
    features: ["Todo lo de Pro", "Revisión profesional de cada trimestre", "Presentación de 303 y 130 con tu autorización", "Soporte prioritario con respuesta humana"],
    limits: { ocrDocsPerMonth: 300, assistantMessagesPerMonth: 1000, mcpCallsPerDay: 2000 },
    stripeLookupKey: { monthly: "profesional_monthly", yearly: "profesional_yearly" },
  },
];

export function getPlan(id: PlanId): Plan {
  return PLANS.find((p) => p.id === id)!;
}
