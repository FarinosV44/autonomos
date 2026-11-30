/**
 * Guías (pilares de SEO-STRATEGY §3.3). Cada afirmación normativa cita su fuente oficial y las
 * cifras salen de los parámetros del motor. Sin autores inventados: firma la organización.
 */
import { getParams } from "@cuadra/tax-engine";
import { HUB_GUIDES } from "./guides-hubs";
import type { ContentSection } from "./tools";

export interface GuideDef {
  slug: string;
  /** Nombre corto (migas de pan, enlaces). */
  title: string;
  h1: string;
  metaTitle: string;
  metaDescription: string;
  lead: string;
  publishedAt: string;
  updatedAt: string;
  sections: ContentSection[];
  faq: Array<{ q: string; a: string }>;
  sources: Array<{ title: string; url: string }>;
  /** Fecha (AAAA-MM-DD) en que se consultaron las fuentes oficiales; se muestra bajo «Fuentes oficiales». */
  consultedAt?: string;
  /** Enlaces internos a otras guías, modelos y glosario (anclas descriptivas). */
  links?: Array<{ href: string; label: string }>;
  /** Herramientas relacionadas (slugs de src/content/tools.ts). */
  related: string[];
  /** Servicio profesional asociado (src/content/services.ts). */
  serviceId: string;
}

const P = getParams(2026);
const FLAT = P.reta.flatRateMonthly;
const FLAT_MONTHS = P.reta.flatRateMonths;

const SRC = {
  LETA: { title: "Ley 20/2007, del Estatuto del trabajo autónomo (art. 38 ter, cuota reducida)", url: "https://www.boe.es/eli/es/l/2007/07/11/20/con" },
  RD84: { title: "Real Decreto 84/1996, Reglamento general de inscripción, afiliación, altas y bajas en la Seguridad Social", url: "https://www.boe.es/eli/es/rd/1996/01/26/84/con" },
  RD2064: { title: "Real Decreto 2064/1995, Reglamento general sobre cotización y liquidación de la Seguridad Social", url: "https://www.boe.es/eli/es/rd/1995/12/22/2064/con" },
  RGAT: { title: "Real Decreto 1065/2007, Reglamento general de gestión e inspección tributaria (arts. 9 a 11, declaraciones censales)", url: "https://www.boe.es/eli/es/rd/2007/07/27/1065/con" },
  HAC1526: { title: "Orden HAC/1526/2024, que suprime el modelo 037 desde el 3 de febrero de 2025", url: "https://www.boe.es/eli/es/o/2024/12/11/hac1526" },
  AEAT036: { title: "Agencia Tributaria: modelo 036, declaración censal de alta, modificación y baja", url: "https://sede.agenciatributaria.gob.es/Sede/procedimientoini/G322.shtml" },
  IMPORTASS: { title: "Seguridad Social: Import@ss, trámites de alta y baja de autónomos", url: "https://portal.seg-social.gob.es/wps/portal/importass/importass" },
  SS_BAJA: { title: "Seguridad Social: manual de baja en el Régimen Especial de Trabajadores Autónomos", url: "https://www.seg-social.es/descarga/es/MBajaRETA" },
  LGSS: { title: "Real Decreto Legislativo 8/2015, Ley General de la Seguridad Social (arts. 305 a 350)", url: "https://www.boe.es/eli/es/rdlg/2015/10/30/8/con" },
  TRLRHL: { title: "Real Decreto Legislativo 2/2004, Ley Reguladora de las Haciendas Locales (art. 82, exenciones del IAE)", url: "https://www.boe.es/eli/es/rdlg/2004/03/05/2/con" },
  LGT: { title: "Ley 58/2003, General Tributaria (art. 66, prescripción)", url: "https://www.boe.es/eli/es/l/2003/12/17/58/con" },
};

const BASE_GUIDES: GuideDef[] = [
  {
    slug: "alta-autonomo",
    title: "Alta de autónomo",
    h1: "Cómo darse de alta como autónomo",
    metaTitle: "Darse de alta como autónomo en 2026: pasos, 036 y RETA",
    metaDescription: "Cómo darse de alta como autónomo paso a paso: alta censal con el modelo 036, alta en el RETA, base de cotización, tarifa plana y primeras obligaciones.",
    lead: "Darse de alta como autónomo son dos trámites: el alta censal en Hacienda con el modelo 036 y el alta en el Régimen Especial de Trabajadores Autónomos (RETA) de la Seguridad Social. Los dos deben estar hechos antes de empezar la actividad.",
    publishedAt: "2026-11-30",
    updatedAt: "2026-11-30",
    sections: [
      {
        heading: "Los dos trámites del alta",
        body: [
          "En Hacienda te das de alta en el censo de empresarios, profesionales y retenedores con la declaración censal, el modelo 036, antes de iniciar la actividad (art. 9 del Real Decreto 1065/2007). Desde el 3 de febrero de 2025 ya no existe el modelo 037 simplificado: la Orden HAC/1526/2024 lo suprimió y todo se hace con el 036.",
          "En la Seguridad Social te das de alta en el RETA a través de Import@ss. La solicitud se presenta con carácter previo al inicio de la actividad y nunca antes de los 60 días naturales anteriores a la fecha prevista de inicio (art. 32.3.1.º del Real Decreto 84/1996).",
          "Los dos trámites son gratuitos y se hacen en línea con certificado digital, DNI electrónico o Cl@ve.",
        ],
      },
      {
        heading: "Paso a paso",
        body: ["Este es el orden más habitual:"],
        steps: [
          "Define tu actividad y su epígrafe del IAE. Las actividades empresariales y las profesionales están en secciones distintas de las tarifas, y eso decide, entre otras cosas, si tus clientes te practican retención de IRPF.",
          "Presenta el modelo 036 de alta antes de empezar: fecha de inicio, epígrafe, domicilio de la actividad, régimen del IVA y método de estimación del IRPF.",
          "Date de alta en el RETA en Import@ss: comunica tu previsión de rendimientos, elige la base de cotización y la mutua colaboradora.",
          "Si cumples los requisitos, pide la cuota reducida (tarifa plana) en la misma solicitud de alta.",
          "Prepara tu facturación y tus libros registro de ingresos y gastos desde el primer día.",
          "Apunta tus primeros plazos: el IVA (modelo 303) y el pago fraccionado del IRPF (modelo 130) cada trimestre.",
        ],
      },
      {
        heading: "Qué decides en el modelo 036",
        body: ["El 036 no es solo un formulario de alta: fija cómo vas a tributar."],
        bullets: [
          "Epígrafe del IAE: describe tu actividad. Las personas físicas están exentas de pagar el IAE (art. 82.1.c del Real Decreto Legislativo 2/2004), pero el alta en el censo es obligatoria.",
          "Régimen del IVA: el general, salvo que tu actividad esté exenta (por ejemplo, la enseñanza reglada o algunos servicios sanitarios) o encaje en un régimen especial.",
          "Método de estimación del IRPF: estimación directa simplificada salvo renuncia o salvo que tu actividad pueda tributar por módulos y lo elijas.",
          "Retenciones: si vas a tener trabajadores o a pagar a profesionales, te das de alta también como retenedor (modelo 111).",
        ],
      },
      {
        heading: "El alta en la Seguridad Social",
        body: [
          "Desde 2023 los autónomos cotizan según sus rendimientos netos reales: al darte de alta indicas una previsión y eliges una base dentro del tramo que te corresponde. Puedes cambiar la base hasta seis veces al año y, cuando la Agencia Tributaria comunique tus rendimientos reales, la Seguridad Social regulariza la diferencia (art. 308 de la Ley General de la Seguridad Social).",
          `La cuota reducida o tarifa plana (art. 38 ter de la Ley 20/2007) se aplica durante los ${FLAT_MONTHS} primeros meses a quien no ha estado de alta en el RETA en los dos años anteriores, o en los tres anteriores si ya la disfrutó. Su importe es de ${FLAT} € al mes según el Real Decreto-ley 13/2022; para 2026 nuestro motor aplica esa misma cifra mientras no se publique otra.`,
          "Las tres primeras altas de cada año natural tienen efectos desde el día en que empiezas la actividad, no desde el día 1 del mes, y la cuota de ese mes se paga solo por los días de alta (Real Decreto 84/1996; la cotización del RETA la regula el Real Decreto 2064/1995).",
        ],
      },
      {
        heading: "Después del alta: tus obligaciones",
        body: ["Como autónomo en estimación directa, lo habitual es:"],
        bullets: [
          "Modelo 303 cada trimestre: el IVA que cobras menos el IVA deducible de tus gastos.",
          "Modelo 130 cada trimestre: el 20 % de tu beneficio acumulado, salvo que en el año anterior al menos el 70 % de tus ingresos tuviera retención.",
          "En enero, el resumen anual del IVA (modelo 390) y, en febrero, el modelo 347 si superas el umbral con algún cliente o proveedor.",
          "La declaración de la renta en primavera, con los rendimientos de tu actividad.",
          "Pagar la cuota de autónomos cada mes por domiciliación.",
        ],
      },
    ],
    faq: [
      { q: "¿Qué va primero, Hacienda o la Seguridad Social?", a: "Lo habitual es empezar por el alta censal en Hacienda con el modelo 036 y seguir con el alta en el RETA. Las dos deben estar hechas antes de iniciar la actividad." },
      { q: "¿Sigue existiendo el modelo 037?", a: "No. La Orden HAC/1526/2024 suprimió el modelo 037 desde el 3 de febrero de 2025. Altas, modificaciones y bajas se presentan con el modelo 036." },
      { q: "¿Con cuánta antelación puedo darme de alta en el RETA?", a: "La solicitud se presenta antes de empezar la actividad y, como pronto, 60 días naturales antes de la fecha prevista de inicio (art. 32.3.1.º del Real Decreto 84/1996)." },
      { q: "¿Tengo que pagar el IAE?", a: "No, si eres persona física: estás exento del impuesto. Aun así, el alta en el censo con tu epígrafe es obligatoria." },
      { q: "¿Cuánto voy a pagar de cuota?", a: "Depende de tus rendimientos netos previstos. Con la calculadora de la cuota de autónomos ves tu tramo, tu base y la cuota mensual." },
    ],
    sources: [SRC.RGAT, SRC.HAC1526, SRC.AEAT036, SRC.RD84, SRC.RD2064, SRC.LETA, SRC.LGSS, SRC.TRLRHL, SRC.IMPORTASS],
    related: ["cuota-autonomos", "calculadora-autonomos", "calculadora-factura", "cuanto-facturar-autonomo"],
    serviceId: "alta-autonomo",
  },
  {
    slug: "baja-autonomo",
    title: "Baja de autónomo",
    h1: "Cómo darse de baja como autónomo",
    metaTitle: "Baja de autónomo: cómo darse de baja en Hacienda y el RETA",
    metaDescription: "Cómo darse de baja como autónomo: baja en el RETA, baja censal con el modelo 036 en el plazo de un mes, últimas declaraciones y qué pasa con tu cuota.",
    lead: "Dejar de ser autónomo también son dos trámites: la baja en el RETA de la Seguridad Social y la baja censal en Hacienda con el modelo 036. Después quedan las últimas declaraciones del trimestre y del año.",
    publishedAt: "2026-11-30",
    updatedAt: "2026-11-30",
    sections: [
      {
        heading: "Las dos bajas",
        body: [
          "En la Seguridad Social solicitas la baja en el RETA a través de Import@ss dentro de los seis días naturales siguientes al cese (art. 32.3.2.º del Real Decreto 84/1996, en la redacción del Real Decreto 643/2026, vigente desde el 1 de agosto de 2026). Si la comunicas tarde, puedes tener que seguir cotizando hasta que la Seguridad Social conozca el cese.",
          "En Hacienda presentas el modelo 036 de baja en el plazo de un mes desde el día siguiente al cese de la actividad (art. 11 del Real Decreto 1065/2007).",
        ],
      },
      {
        heading: "Paso a paso",
        body: ["Para cerrar la actividad sin dejar nada pendiente:"],
        steps: [
          "Fija la fecha de cese y emite las últimas facturas. Lo que cobres después por trabajos anteriores sigue siendo rendimiento de tu actividad.",
          "Solicita la baja en el RETA en Import@ss en los seis días naturales siguientes al cese, indicando la fecha real en que dejaste la actividad.",
          "Presenta el modelo 036 de baja en el censo dentro del mes siguiente al cese.",
          "Presenta las declaraciones del trimestre del cese: el modelo 303 y, si te corresponde, el 130.",
          "En enero, el resumen anual del IVA (modelo 390), salvo exoneración, y en febrero el 347 si superaste el umbral con algún cliente o proveedor.",
          "Incluye los rendimientos hasta la baja en tu declaración de la renta del año.",
        ],
      },
      {
        heading: "Qué pasa con la cuota de autónomos",
        body: [
          "Hasta tres bajas en cada año natural tienen efectos desde el día del cese, siempre que se soliciten en plazo, así que el último mes solo cotizas por los días de alta (Real Decreto 84/1996 y manual de baja en el RETA de la Seguridad Social).",
          "Como la cotización depende de los rendimientos reales, al año siguiente la Seguridad Social regulariza las cuotas del periodo en que estuviste de alta, a tu favor o en contra.",
        ],
      },
      {
        heading: "Si dejas la actividad de forma involuntaria",
        body: [
          "La prestación por cese de actividad, el llamado paro de los autónomos, está regulada en los arts. 327 y siguientes de la Ley General de la Seguridad Social. Exige haber cotizado por esa contingencia durante un periodo mínimo y acreditar una situación legal de cese, por ejemplo por pérdidas o por fuerza mayor. Se solicita a tu mutua colaboradora.",
        ],
      },
      {
        heading: "Baja de autónomo no es baja por enfermedad",
        body: [
          "Si lo que buscas es la baja por incapacidad temporal (enfermedad o accidente), es otro trámite: no cesas en la actividad, el parte lo emite tu médico y la prestación la gestiona tu mutua. Esta guía trata solo del cese en la actividad.",
        ],
      },
      {
        heading: "Cuánto tiempo guardar la documentación",
        body: [
          "Conserva facturas, libros y justificantes al menos durante el plazo de prescripción de cuatro años (art. 66 de la Ley General Tributaria), contado desde que termina el plazo de cada declaración.",
        ],
      },
    ],
    faq: [
      { q: "¿Cuánto tiempo tengo para darme de baja en Hacienda?", a: "Un mes desde el día siguiente al cese de la actividad, con el modelo 036 de baja (art. 11 del Real Decreto 1065/2007)." },
      { q: "¿Cuánto tiempo tengo para darme de baja en el RETA?", a: "Los seis días naturales siguientes al del cese en la actividad (art. 32.3.2.º del Real Decreto 84/1996, vigente desde el 1 de agosto de 2026)." },
      { q: "¿Tengo que presentar el 303 y el 130 del último trimestre?", a: "Sí. Las declaraciones del trimestre en que cesas se presentan en su plazo normal, y también el resumen anual del IVA y, si corresponde, el 347." },
      { q: "¿Pago la cuota del mes entero si me doy de baja a mitad de mes?", a: "No, en las tres primeras bajas del año solicitadas en plazo: la baja tiene efectos desde el día del cese y solo cotizas por los días de alta." },
      { q: "¿Puedo volver a darme de alta más adelante?", a: "Sí. Ten en cuenta que la tarifa plana solo se aplica si no has estado de alta en el RETA en los dos años anteriores, o en los tres anteriores si ya la disfrutaste." },
    ],
    sources: [SRC.RD84, SRC.SS_BAJA, SRC.RD2064, SRC.RGAT, SRC.AEAT036, SRC.LGSS, SRC.LETA, SRC.LGT, SRC.IMPORTASS],
    related: ["modelo-303", "modelo-130", "modelo-390", "modelo-347"],
    serviceId: "baja-autonomo",
  },
];

/** Guías de alta y baja, más los pilares de gastos deducibles e impuestos (src/content/guides-hubs.ts). */
export const GUIDES: GuideDef[] = [...BASE_GUIDES, ...HUB_GUIDES];

export function getGuide(slug: string) {
  return GUIDES.find((g) => g.slug === slug);
}

export const guidePath = (slug: string) => `/${slug}/`;
