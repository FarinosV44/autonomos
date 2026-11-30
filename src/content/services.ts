/**
 * Catálogo de servicios profesionales. Ningún servicio se activa para contratación
 * (`active: true`) hasta verificar habilitaciones, hoja de encargo, seguro y precio
 * (docs/LEGAL-REVIEW.md). Sin precio aprobado se muestra "presupuesto cerrado".
 */
export interface ServiceDef {
  id: string;
  name: string;
  summary: string;
  scope: string[];
  documents: string[];
  requiresEngagementLetter: boolean;
  /** Perfil profesional necesario (no se atribuye a nadie sin verificar). */
  professional: "asesor_fiscal" | "abogado" | "graduado_social" | "cualquiera_habilitado";
  price: number | null;
  active: boolean;
}

export const SERVICES: ServiceDef[] = [
  { id: "alta-autonomo", name: "Alta de autónomo", summary: "Alta en Hacienda (modelo 036) y en la Seguridad Social, eligiendo epígrafe, régimen de IVA y base de cotización.", scope: ["Revisión de tu actividad", "Alta censal", "Alta en el RETA y solicitud de tarifa plana si procede"], documents: ["DNI o NIE", "Datos bancarios", "Descripción de la actividad"], requiresEngagementLetter: true, professional: "cualquiera_habilitado", price: null, active: false },
  { id: "baja-autonomo", name: "Baja de autónomo", summary: "Baja censal y en la Seguridad Social, con revisión de las últimas declaraciones.", scope: ["Baja censal", "Baja en el RETA", "Checklist de últimas obligaciones"], documents: ["DNI o NIE", "Fecha de cese"], requiresEngagementLetter: true, professional: "cualquiera_habilitado", price: null, active: false },
  { id: "trimestrales", name: "Declaraciones trimestrales", summary: "Revisión y presentación del 303 y el 130 con tu autorización.", scope: ["Revisión de facturas del trimestre", "Preparación y presentación", "Justificante oficial en tu cuenta"], documents: ["Facturas emitidas y recibidas"], requiresEngagementLetter: true, professional: "asesor_fiscal", price: null, active: false },
  { id: "renta", name: "Declaración de la renta", summary: "Preparación y presentación de tu declaración anual buscando todas las deducciones aplicables.", scope: ["Revisión del borrador", "Deducciones estatales y autonómicas", "Presentación con tu autorización"], documents: ["Datos fiscales", "Justificantes de deducciones"], requiresEngagementLetter: true, professional: "asesor_fiscal", price: null, active: false },
  { id: "requerimiento", name: "Requerimientos de Hacienda", summary: "Análisis del requerimiento o propuesta de liquidación y preparación de la respuesta.", scope: ["Lectura y explicación del requerimiento", "Estrategia y plazos", "Escrito de contestación o alegaciones"], documents: ["Notificación recibida", "Documentación relacionada"], requiresEngagementLetter: true, professional: "abogado", price: null, active: false },
  { id: "recursos-sanciones", name: "Recursos y sanciones tributarias", summary: "Recurso de reposición o reclamación económico-administrativa frente a liquidaciones y sanciones.", scope: ["Análisis de viabilidad", "Redacción y presentación del recurso", "Seguimiento"], documents: ["Resolución recurrida", "Expediente"], requiresEngagementLetter: true, professional: "abogado", price: null, active: false },
  { id: "planificacion", name: "Planificación fiscal", summary: "Revisión de tu situación para pagar lo justo: gastos, régimen, autónomo o sociedad.", scope: ["Sesión de análisis", "Informe con recomendaciones y cifras"], documents: ["Última renta", "Facturación del año"], requiresEngagementLetter: true, professional: "asesor_fiscal", price: null, active: false },
  { id: "constitucion-sl", name: "Constitución de sociedad limitada", summary: "Acompañamiento completo para crear tu SL: estatutos, notaría, registro y altas fiscales.", scope: ["Estatutos", "Coordinación con notaría y registro", "Alta censal de la sociedad"], documents: ["DNI de socios", "Denominación social"], requiresEngagementLetter: true, professional: "abogado", price: null, active: false },
];
