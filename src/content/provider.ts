/**
 * Prestador del SERVICIO PROFESIONAL (plan «Con asesor» y servicios del catálogo). FUENTE ÚNICA: aviso legal, condiciones,
 * /precios/, /con-asesor/, hoja de encargo, correos y backoffice leen de aquí.
 *
 * - La plataforma y las herramientas (cuenta, calculadoras, suscripciones) las sigue operando el titular del sitio
 *   (`SITE.provider`, aviso legal): este archivo no cambia quién opera la web.
 * - El servicio profesional lo presta Praetoria Abogados, despacho del mismo grupo, por medio de un abogado colegiado.
 *
 * PRIVACIDAD (decisión del titular, 2026-12-03): la persona colegiada se identifica SOLO como «abogado colegiado n.º 13.981
 * del ICAV». Ni su nombre ni sus apellidos, ni su DNI/NIF, ni el número de póliza se escriben en el código, los textos, las
 * pruebas ni los commits. Lo comprueba tests/unit/provider-privacy.test.ts.
 *
 * Datos de la colegiación y del seguro facilitados por el titular el 2026-12-03. Lo que falta o hay que confirmar
 * (ámbito del seguro, habilitaciones ante la AEAT, revisión de la hoja de encargo) está en
 * docs/LEGAL-REVIEW.md.
 */

export interface ProfessionalRule {
  name: string;
  url: string;
}

export const PROFESSIONAL_PROVIDER = {
  /** Denominación con la que se identifica al prestador del servicio profesional. */
  name: "Praetoria Abogados",
  /** Sociedad prestadora (LSSI, art. 10.1.a y e): denominación social y NIF de la empresa, datos públicos. */
  legalName: "PRAETORIA SL",
  taxId: "B21810452",
  /** Relación con la plataforma (BUSINESS-SCOPE: mismo grupo, marcas separadas). */
  relation: "despacho del mismo grupo",
  /** Web del despacho (enlaces normales desde el sitio y el blog). */
  web: "https://praetoriaabogados.es",
  /** Quién ejerce: sin nombre propio (ver la nota de privacidad de arriba). */
  professional: "abogado colegiado n.º 13.981 del Ilustre Colegio de Abogados de Valencia (ICAV)",
  profession: "Abogacía",
  bar: {
    name: "Ilustre Colegio de Abogados de Valencia (ICAV)",
    short: "ICAV",
    number: "13.981",
    url: "https://www.icav.es/",
  },
  /** Título académico oficial y Estado que lo expidió (LSSI, art. 10.1.d). */
  degree: "Licenciado en Derecho",
  degreeState: "España",
  /** Normas profesionales aplicables y medios para conocerlas (LSSI, art. 10.1.d). */
  rules: [
    { name: "Estatuto General de la Abogacía Española (Real Decreto 135/2021, de 2 de marzo)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2021-4568" },
    { name: "Código Deontológico de la Abogacía Española (Consejo General de la Abogacía Española, 2019)", url: "https://www.abogacia.es/wp-content/uploads/2019/05/Codigo-Deontologico-2019.pdf" },
  ] satisfies ProfessionalRule[],
  /** Seguro de responsabilidad civil profesional (Ley 17/2009, art. 22). Sin número de póliza. */
  insurance: {
    insurer: "XL Insurance Company SE, Sucursal en España (AXA XL)",
    insurerUrl: "https://axaxl.com/es",
    /** Póliza individual del letrado (no de la sociedad). */
    policyHolder: "póliza individual del abogado colegiado n.º 13.981",
    coverage: "500.000 € por siniestro y en el agregado anual",
    scope: "actividad profesional de la abogacía",
    /** No consta el ámbito territorial: pendiente en docs/LEGAL-REVIEW.md. */
    territory: "según póliza; a disposición del cliente",
    validUntil: "2027-07-01",
    law: "Ley 17/2009, de 23 de noviembre, art. 22",
  },
  address: "Calle Pintor Francisco Ribalta, 4A, 46540 El Puig de Santa María, Valencia",
  /** Canal para el servicio profesional (el comercial del sitio; reenvía al despacho). */
  email: "comercial@asesoriafiscaldigital.es",
  /** Plazo de primera respuesta a una solicitud. */
  responseTime: "24 horas laborables",
  /**
   * Primera consulta gratuita (decisión del titular, 2026-12-06): valorar el caso antes de cualquier encargo.
   * No es asesoramiento por escrito ni crea encargo; pendiente de revisión del letrado (docs/LEGAL-REVIEW.md).
   */
  freeConsultation: {
    minutes: 15,
    get short() {
      return `Primera consulta de ${this.minutes} minutos gratis`;
    },
    detail: "Por teléfono o videollamada, para entender tu caso y decirte qué necesitas antes de cualquier encargo. Sin compromiso.",
  },
} as const;

/** «01/07/2027». */
export function insuranceValidUntil(): string {
  const [y, m, d] = PROFESSIONAL_PROVIDER.insurance.validUntil.split("-");
  return `${d}/${m}/${y}`;
}

/** Una línea con la identidad del prestador, para pies, correos y tarjetas. */
export function providerLine(): string {
  const p = PROFESSIONAL_PROVIDER;
  return `${p.name}, ${p.relation}: ${p.professional}.`;
}

/**
 * Datos de profesión regulada (LSSI, art. 10.1.d) y del seguro (Ley 17/2009, art. 22), como pares etiqueta-valor.
 * Los pinta ProfessionalProviderDetails en el aviso legal, las condiciones, /precios/, /con-asesor/ y la hoja de encargo.
 */
export function providerFacts(): Array<{ label: string; value: string }> {
  const p = PROFESSIONAL_PROVIDER;
  return [
    { label: "Prestador del servicio profesional", value: `${p.name} (${p.relation})` },
    { label: "Denominación social y NIF", value: `${p.legalName}, NIF ${p.taxId}` },
    { label: "Profesional", value: `Abogado colegiado n.º ${p.bar.number}` },
    { label: "Colegio profesional", value: p.bar.name },
    { label: "Título académico", value: `${p.degree}, expedido en ${p.degreeState}` },
    { label: "Domicilio profesional", value: p.address },
    { label: "Seguro de responsabilidad civil profesional", value: `${p.insurance.insurer}, ${p.insurance.policyHolder}: ${p.insurance.coverage}, vigente hasta el ${insuranceValidUntil()} (${p.insurance.law})` },
    { label: "Ámbito territorial del seguro", value: p.insurance.territory },
    { label: "Contacto de la aseguradora", value: p.insurance.insurerUrl },
  ];
}

/** Versión de la hoja de encargo modelo (/con-asesor/hoja-de-encargo/). Cambiarla cuando cambie su texto. */
export const ENGAGEMENT_LETTER_VERSION = "2026-12-06";

/** Sección del despacho para el alta de autónomos y la constitución de sociedades (ruta en PROFESSIONAL_PROVIDER.web). */
export const PRAETORIA_ALTA_Y_SOCIEDADES = "/derecho-mercantil/#alta-autonomos-y-sociedades";
