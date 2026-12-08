/**
 * Servicio del catálogo (src/content/services.ts) que se sugiere desde cada calculadora al pedir presupuesto en
 * /con-asesor/. Solo hay entrada donde la relación es evidente; sin entrada, la solicitud va al plan Con asesor.
 */
export const TOOL_SERVICE: Readonly<Record<string, string>> = {
  "modelo-303": "trimestrales",
  "modelo-130": "trimestrales",
  "simulador-irpf": "renta",
  "tarifa-plana-autonomos": "alta-autonomo",
  "autonomo-o-sociedad-limitada": "planificacion",
  "calendario-fiscal": "trimestrales",
  "decisiones-autonomo-2027": "planificacion",
  "calculadora-amortizacion": "planificacion",
  // La prestación por baja es rendimiento del trabajo en la renta; «baja-autonomo» es el cese de la actividad, otro asunto.
  "calculadora-baja-autonomo": "renta",
};
