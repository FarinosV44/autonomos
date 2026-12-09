/**
 * Catálogo de servicios profesionales. Los presta Praetoria Abogados (abogado colegiado: src/content/provider.ts) con hoja
 * de encargo; se solicitan en /con-asesor/ y se pagan con enlace de pago, no en el checkout automático. Sin precio aprobado se muestra
 * «presupuesto cerrado». Lo que queda por confirmar (habilitaciones ante la AEAT y la Seguridad Social) está en
 * docs/LEGAL-REVIEW.md: ningún texto afirma habilitaciones que no estén acreditadas.
 */
import { PRAETORIA_ALTA_Y_SOCIEDADES } from "./provider";
export interface ServiceDef {
  id: string;
  name: string;
  summary: string;
  scope: string[];
  documents: string[];
  requiresEngagementLetter: boolean;
  /** Perfil profesional necesario. Todos los activos los puede prestar un abogado colegiado. */
  professional: "asesor_fiscal" | "abogado" | "graduado_social" | "cualquiera_habilitado";
  price: number | null;
  active: boolean;
  /** Precisión visible sobre cómo se hace (autorizaciones, límites). */
  note?: string;
  /** Enlace al despacho que presta el servicio (texto completo y ruta en PROFESSIONAL_PROVIDER.web). */
  firmCta?: { label: string; path: string };
}

/** Cómo se presenta ante la AEAT: solo con apoderamiento del cliente (otras habilitaciones, pendientes: docs/LEGAL-REVIEW.md). */
export const AEAT_FILING_NOTE = "La presentación ante la Agencia Tributaria se hace con tu autorización (apoderamiento ante la AEAT).";
/** Seguridad Social: con autorización del cliente, sin afirmar otras habilitaciones (docs/LEGAL-REVIEW.md). */
export const SOCIAL_SECURITY_NOTE = "El alta o la baja en la Seguridad Social (RETA) se hace con tu autorización.";

export const SERVICES: ServiceDef[] = [
  { id: "alta-autonomo", name: "Alta de autónomo", summary: "Alta censal en Hacienda (modelo 036) y en la Seguridad Social, eligiendo epígrafe, régimen de IVA y base de cotización.", scope: ["Revisión de tu actividad", "Alta censal (modelo 036)", "Alta en el RETA y solicitud de tarifa plana si procede"], documents: ["DNI o NIE", "Datos bancarios", "Descripción de la actividad"], requiresEngagementLetter: true, professional: "abogado", price: null, active: true, note: `${AEAT_FILING_NOTE} ${SOCIAL_SECURITY_NOTE}` },
  { id: "baja-autonomo", name: "Baja de autónomo", summary: "Baja censal (modelo 036) y en la Seguridad Social, con revisión de las últimas declaraciones.", scope: ["Baja censal (modelo 036)", "Baja en el RETA", "Checklist de últimas obligaciones"], documents: ["DNI o NIE", "Fecha de cese"], requiresEngagementLetter: true, professional: "abogado", price: null, active: true, note: `${AEAT_FILING_NOTE} ${SOCIAL_SECURITY_NOTE}` },
  { id: "trimestrales", name: "Declaraciones trimestrales", summary: "Revisión y presentación del 303 y el 130 con tu autorización.", scope: ["Revisión de facturas del trimestre", "Preparación y presentación", "Justificante oficial en tu cuenta"], documents: ["Facturas emitidas y recibidas"], requiresEngagementLetter: true, professional: "abogado", price: null, active: true, note: AEAT_FILING_NOTE },
  { id: "renta", name: "Declaración de la renta", summary: "Preparación y presentación de tu declaración anual buscando todas las deducciones aplicables.", scope: ["Revisión del borrador", "Deducciones estatales y autonómicas", "Presentación con tu autorización"], documents: ["Datos fiscales", "Justificantes de deducciones"], requiresEngagementLetter: true, professional: "abogado", price: null, active: true, note: AEAT_FILING_NOTE },
  { id: "requerimiento", name: "Requerimientos de Hacienda", summary: "Análisis del requerimiento o propuesta de liquidación y preparación de la respuesta.", scope: ["Lectura y explicación del requerimiento", "Estrategia y plazos", "Escrito de contestación o alegaciones"], documents: ["Notificación recibida", "Documentación relacionada"], requiresEngagementLetter: true, professional: "abogado", price: null, active: true, note: AEAT_FILING_NOTE },
  { id: "recursos-sanciones", name: "Recursos y sanciones tributarias", summary: "Recurso de reposición o reclamación económico-administrativa frente a liquidaciones y sanciones.", scope: ["Análisis de viabilidad", "Redacción y presentación del recurso", "Seguimiento"], documents: ["Resolución recurrida", "Expediente"], requiresEngagementLetter: true, professional: "abogado", price: null, active: true },
  { id: "planificacion", name: "Planificación fiscal", summary: "Revisión de tu situación para pagar lo justo: gastos, régimen, autónomo o sociedad.", scope: ["Sesión de análisis", "Informe con recomendaciones y cifras"], documents: ["Última renta", "Facturación del año"], requiresEngagementLetter: true, professional: "abogado", price: null, active: true },
  { id: "constitucion-sl", name: "Constitución de sociedad limitada", summary: "Acompañamiento completo para crear tu SL: estatutos, notaría, registro y altas fiscales.", scope: ["Estatutos", "Coordinación con notaría y registro", "Alta censal de la sociedad"], documents: ["DNI de socios", "Denominación social"], requiresEngagementLetter: true, professional: "abogado", price: null, active: true, note: "Los aranceles de notaría y registro y las tasas no están incluidos: se pagan aparte.", firmCta: { label: "Constituir una sociedad con Praetoria Abogados", path: PRAETORIA_ALTA_Y_SOCIEDADES } },
];

/** Servicios que se pueden solicitar hoy. */
export const ACTIVE_SERVICES = (): ServiceDef[] => SERVICES.filter((s) => s.active);

export function getService(id: string): ServiceDef | undefined {
  return SERVICES.find((s) => s.id === id);
}
