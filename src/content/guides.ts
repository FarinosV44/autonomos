/**
 * Guías (pilares de SEO-STRATEGY §3.3). Cada afirmación normativa cita su fuente oficial y las
 * cifras salen de los parámetros del motor. Sin autores inventados: firma la organización.
 */
import { getParams } from "@cuadra/tax-engine";
import { CHECKLIST_GUIDE } from "./guides-checklist";
import { CIERRE_GUIDE } from "./guides-cierre";
import { HUB_GUIDES } from "./guides-hubs";
import { RENTA_GUIDE } from "./guides-renta";
import { SEO_GUIDES } from "./guides-seo";
import type { ContentSection } from "./tools";
import { PRAETORIA_ALTA_Y_SOCIEDADES } from "./provider";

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
  /** Página superior en las migas de pan (p. ej. /modelos/ para las guías de un modelo). */
  parent?: { href: string; label: string };
  /** Guías de un modelo de Hacienda sin calculadora (036): aparecen también en /modelos/. */
  model?: string;
  /** Ficha del hub /modelos/ para las guías con `model`: título, resumen y nota de plazo. */
  hub?: { title: string; summary: string; deadline: string };
}

const P = getParams(2026);
const FLAT = P.reta.flatRateMonthly;
const FLAT_MONTHS = P.reta.flatRateMonths;

const SRC = {
  LETA: { title: "Ley 20/2007, del Estatuto del trabajo autónomo (art. 38 ter, cuota reducida)", url: "https://www.boe.es/eli/es/l/2007/07/11/20/con" },
  RD84: { title: "Real Decreto 84/1996, Reglamento general de inscripción, afiliación, altas y bajas en la Seguridad Social", url: "https://www.boe.es/eli/es/rd/1996/01/26/84/con" },
  RD2064: { title: "Real Decreto 2064/1995, Reglamento general sobre cotización y liquidación de la Seguridad Social", url: "https://www.boe.es/eli/es/rd/1995/12/22/2064/con" },
  RGAT: { title: "Real Decreto 1065/2007, Reglamento general de gestión e inspección tributaria (arts. 9 a 11, declaraciones censales)", url: "https://www.boe.es/eli/es/rd/2007/07/27/1065/con" },
  EHA1274: { title: "Orden EHA/1274/2007, que aprueba el modelo 036 de declaración censal (versión consolidada)", url: "https://www.boe.es/eli/es/o/2007/04/26/eha1274/con" },
  AEAT036_ALTA: { title: "Agencia Tributaria: guía práctica del modelo 036, causas de presentación de la declaración de alta", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/guia-practica-cumplimentacion-modelo-censal-036/capitulo-01-cuestiones-generales/causas-presentacion-obligados-declarar/alta-modelo-036.html" },
  AEAT036_MODIF: { title: "Agencia Tributaria: guía práctica del modelo 036, declaración de modificación (casillas y páginas)", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/guia-practica-cumplimentacion-modelo-censal-036/capitulo-01-cuestiones-generales/causas-presentacion-obligados-declarar/modificacion-modelo-036.html" },
  AEAT036_BAJA: { title: "Agencia Tributaria: guía práctica del modelo 036, declaración de baja", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/guia-practica-cumplimentacion-modelo-censal-036/capitulo-01-cuestiones-generales/causas-presentacion-obligados-declarar/baja-modelo-036.html" },
  AEAT036_PLAZOS: { title: "Agencia Tributaria: guía práctica del modelo 036 simplificado, plazo de presentación", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/guia-practica-cumplimentacion-modelo-censal-036/anexos/anexo-04-instrucciones-modelo-036-simplificada/plazo-presentacion.html" },
  AEAT036_CAL: { title: "Agencia Tributaria: calendario del contribuyente, plazos del modelo 036", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/calendario-contribuyente/calendario-contribuyente-2026/informacion-sobre-presentacion-modelos-no-periodicos/modelo-036.html" },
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
    updatedAt: "2026-12-03",
    sections: [
      {
        heading: "Los dos trámites del alta",
        body: [
          "En Hacienda te das de alta en el censo de empresarios, profesionales y retenedores con la declaración censal, el [modelo 036](/modelos/modelo-036/), antes de iniciar la actividad (art. 9 del Real Decreto 1065/2007). Desde el 3 de febrero de 2025 ya no existe el modelo 037 simplificado: la Orden HAC/1526/2024 lo suprimió y todo se hace con el 036.",
          "En la Seguridad Social te das de alta en el RETA a través de Import@ss. La solicitud se presenta con carácter previo al inicio de la actividad y nunca antes de los 60 días naturales anteriores a la fecha prevista de inicio (art. 32.3.1.º del Real Decreto 84/1996).",
          "Los dos trámites son gratuitos y se hacen en línea con certificado digital, DNI electrónico o Cl@ve.",
        ],
        firmCta: { label: "Consulta el alta con Praetoria Abogados", path: PRAETORIA_ALTA_Y_SOCIEDADES },
      },
      {
        heading: "Pasos del alta, en orden",
        body: ["Este es el orden más habitual:"],
        steps: [
          "Define tu actividad y su epígrafe del IAE. Las actividades empresariales y las profesionales están en secciones distintas de las tarifas, y eso decide, entre otras cosas, si tus clientes te practican retención de IRPF. Cómo elegirlo está en [alta en el IAE](/autonomos/alta-iae/).",
          "Presenta el modelo 036 de alta antes de empezar: fecha de inicio, epígrafe, domicilio de la actividad, régimen del IVA y método de estimación del IRPF.",
          "Date de alta en el RETA en Import@ss: comunica tu previsión de rendimientos, elige la base de cotización y la mutua colaboradora.",
          "Si cumples los requisitos, pide la cuota reducida ([tarifa plana](/tarifa-plana-autonomos/)) en la misma solicitud de alta.",
          "Prepara tu facturación y tus libros registro de ingresos y gastos desde el primer día.",
          "Apunta tus primeros plazos: el IVA (modelo 303) y el pago fraccionado del IRPF (modelo 130) cada trimestre; los tienes en la [declaración trimestral de autónomos](/autonomos/declaracion-trimestral/).",
        ],
      },
      {
        heading: "Qué se decide en el alta censal",
        body: ["El 036 no es solo un formulario de alta: fija cómo vas a tributar."],
        bullets: [
          "Epígrafe del IAE: describe tu actividad. Las personas físicas están exentas de pagar el IAE (art. 82.1.c del Real Decreto Legislativo 2/2004), pero el alta en el censo es obligatoria.",
          "Régimen del IVA: el general, salvo que tu actividad esté exenta (por ejemplo, la enseñanza reglada o algunos servicios sanitarios) o encaje en un régimen especial.",
          "Método de estimación del IRPF: estimación directa simplificada salvo renuncia o salvo que tu actividad pueda tributar por módulos y lo elijas; en módulos presentas el [modelo 131](/modelos/modelo-131/) en lugar del 130.",
          "Retenciones: si vas a tener trabajadores o a pagar a profesionales, te das de alta también como retenedor (modelo 111).",
        ],
      },
      {
        heading: "Alta en el RETA: base de cotización y cuota reducida",
        body: [
          "Desde 2023 los autónomos cotizan según sus rendimientos netos reales: al darte de alta indicas una previsión y eliges una base dentro del tramo que te corresponde. Puedes cambiar la base hasta seis veces al año y, cuando la Agencia Tributaria comunique tus rendimientos reales, la Seguridad Social regulariza la diferencia (art. 308 de la Ley General de la Seguridad Social).",
          `La cuota reducida o tarifa plana (art. 38 ter de la Ley 20/2007) se aplica durante los ${FLAT_MONTHS} primeros meses a quien no ha estado de alta en el RETA en los dos años anteriores, o en los tres anteriores si ya la disfrutó. Su importe es de ${FLAT} € al mes según el Real Decreto-ley 13/2022; para 2026 nuestro motor aplica esa misma cifra mientras no se publique otra.`,
          "Las tres primeras altas de cada año natural tienen efectos desde el día en que empiezas la actividad, no desde el día 1 del mes, y la cuota de ese mes se paga solo por los días de alta (Real Decreto 84/1996; la cotización del RETA la regula el Real Decreto 2064/1995).",
        ],
      },
      {
        heading: "Obligaciones fiscales del autónomo tras el alta",
        body: ["Como autónomo en estimación directa, lo habitual es:"],
        bullets: [
          "[Modelo 303](/modelos/modelo-303/) cada trimestre: el IVA que cobras menos el IVA deducible de tus gastos.",
          "[Modelo 130](/modelos/modelo-130/) cada trimestre: el 20 % de tu beneficio acumulado. Si tu actividad es profesional y en el año anterior al menos el 70 % de sus ingresos tuvo retención, no tienes que presentarlo (art. 109.2 del Reglamento del IRPF); si empiezas, se mira el porcentaje del propio periodo. En módulos, el modelo 131.",
          "Para ver todos tus impuestos de un vistazo, consulta [qué impuestos paga un autónomo](/autonomos/impuestos/) y, desde el primer día, ten presentes los [gastos deducibles de un autónomo](/gastos-deducibles-autonomos/).",
          "En enero, el resumen anual del IVA ([modelo 390](/modelos/modelo-390/)) y, en febrero, el modelo 347 si superas el umbral con algún cliente o proveedor.",
          "La declaración de la renta en primavera, con los rendimientos de tu actividad.",
          "Pagar la [cuota de autónomos](/cuota-autonomos/) cada mes por domiciliación.",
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
    links: [
      { href: "/tarifa-plana-autonomos/", label: "Tarifa plana de autónomos: requisitos y cuota" },
      { href: "/modelos/modelo-036/", label: "Modelo 036: alta, modificación y baja censal" },
      { href: "/alta-baja-cambios-autonomo/", label: "Alta, baja y cambios: lista de pasos" },
      { href: "/modelos/modelo-131/", label: "Modelo 131: pago fraccionado en módulos" },
      { href: "/gastos-deducibles-autonomos/", label: "Gastos deducibles de un autónomo" },
      { href: "/autonomos/impuestos/", label: "Qué impuestos paga un autónomo" },
      { href: "/autonomos/base-de-cotizacion/", label: "Base de cotización de autónomos" },
      { href: "/autonomos/declaracion-trimestral/", label: "Declaración trimestral de autónomos" },
      { href: "/glosario/epigrafe-iae/", label: "Epígrafe del IAE" },
      { href: "/autonomos/alta-iae/", label: "Alta en el IAE: cómo elegir epígrafe" },
      { href: "/autonomos/pluriactividad/", label: "Pluriactividad: autónomo y asalariado a la vez" },
    ],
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
    updatedAt: "2026-12-03",
    sections: [
      {
        heading: "Los dos trámites de la baja: RETA y Hacienda",
        body: [
          "En la Seguridad Social solicitas la baja en el RETA a través de Import@ss dentro de los seis días naturales siguientes al cese (art. 32.3.2.º del Real Decreto 84/1996, en la redacción del Real Decreto 643/2026, vigente desde el 1 de agosto de 2026). Si la comunicas tarde, puedes tener que seguir cotizando hasta que la Seguridad Social conozca el cese.",
          "En Hacienda presentas el [modelo 036](/modelos/modelo-036/) de baja en el plazo de un mes desde el día siguiente al cese de la actividad (art. 11 del Real Decreto 1065/2007).",
        ],
      },
      {
        heading: "Pasos para cerrar la actividad sin dejar nada pendiente",
        body: ["Para cerrar la actividad sin dejar nada pendiente:"],
        steps: [
          "Fija la fecha de cese y emite las últimas facturas. Lo que cobres después por trabajos anteriores sigue siendo rendimiento de tu actividad.",
          "Solicita la baja en el RETA en Import@ss en los seis días naturales siguientes al cese, indicando la fecha real en que dejaste la actividad.",
          "Presenta el [modelo 036](/modelos/modelo-036/) de baja en el censo dentro del mes siguiente al cese.",
          "Presenta las declaraciones del trimestre del cese: el [modelo 303](/modelos/modelo-303/) y, si te corresponde, el [130](/modelos/modelo-130/).",
          "En enero, el resumen anual del IVA ([modelo 390](/modelos/modelo-390/)), salvo exoneración, y en febrero el [347](/modelos/modelo-347/) si superaste el umbral con algún cliente o proveedor.",
          "Incluye los rendimientos hasta la baja en tu declaración de la renta del año.",
        ],
      },
      {
        heading: "La cuota en el mes de la baja y la regularización",
        body: [
          "Hasta tres bajas en cada año natural tienen efectos desde el día del cese, siempre que se soliciten en plazo, así que el último mes solo cotizas por los días de alta (Real Decreto 84/1996 y manual de baja en el RETA de la Seguridad Social).",
          "Como la cotización depende de los rendimientos reales, al año siguiente la Seguridad Social regulariza las cuotas del periodo en que estuviste de alta, a tu favor o en contra (cómo funciona, en [la regularización de la cuota](/blog/regularizacion-cuota-autonomos/)).",
        ],
      },
      {
        heading: "Paro de autónomos: prestación por cese de actividad",
        body: [
          "La prestación por cese de actividad, el llamado paro de los autónomos, está regulada en los arts. 327 y siguientes de la Ley General de la Seguridad Social. Exige haber cotizado por esa contingencia durante un periodo mínimo y acreditar una situación legal de cese, por ejemplo por pérdidas o por fuerza mayor. Se solicita a tu mutua colaboradora.",
        ],
      },
      {
        heading: "Baja de autónomo no es baja por enfermedad",
        body: [
          "Si lo que buscas es la baja por incapacidad temporal (enfermedad o accidente), es otro trámite: no cesas en la actividad, el parte lo emite tu médico y la prestación la gestiona tu mutua. Cuánto cobrarías te lo dice la [calculadora de baja de autónomo](/calculadora-baja-autonomo/). Esta guía trata solo del cese en la actividad.",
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
    links: [
      { href: "/modelos/modelo-303/", label: "Modelo 303: IVA del último trimestre" },
      { href: "/blog/regularizacion-cuota-autonomos/", label: "Blog: regularización de la cuota de autónomos" },
      { href: "/modelos/modelo-036/", label: "Modelo 036: alta, modificación y baja censal" },
      { href: "/alta-autonomo/", label: "Cómo darse de alta como autónomo" },
      { href: "/alta-baja-cambios-autonomo/", label: "Alta, baja y cambios: lista de pasos" },
      { href: "/autonomos/impuestos/", label: "Qué impuestos paga un autónomo" },
      { href: "/glosario/", label: "Glosario fiscal para autónomos" },
    ],
    serviceId: "baja-autonomo",
  },
  {
    slug: "modelos/modelo-036",
    title: "Modelo 036",
    h1: "Modelo 036: declaración censal de alta, modificación y baja",
    metaTitle: "Modelo 036 y 037: qué es, quién lo presenta y plazos",
    metaDescription: "Qué es el modelo 036, quién lo presenta, plazos de alta, modificación y baja, casillas principales y qué pasó con el modelo 037, suprimido en 2025.",
    lead: "El modelo 036 es la declaración censal con la que das de alta, modificas o das de baja tu actividad en el censo de empresarios, profesionales y retenedores de Hacienda. No se paga nada. Desde el 3 de febrero de 2025 sustituye también al modelo 037.",
    publishedAt: "2026-11-30",
    updatedAt: "2026-12-03",
    parent: { href: "/modelos/", label: "Modelos" },
    model: "036",
    hub: {
      title: "Declaración censal de alta, modificación y baja",
      summary: "La declaración con la que das de alta, modificas o das de baja tu actividad en Hacienda. El modelo 037 ya no existe: todo se hace con el 036.",
      deadline: "Plazo: antes de empezar la actividad; un mes para modificaciones y bajas.",
    },
    consultedAt: "2026-11-30",
    sections: [
      {
        heading: "Qué es el modelo 036",
        body: [
          "El modelo 036 es la «declaración censal de alta, modificación y baja en el Censo de empresarios, profesionales y retenedores». Con él le dices a la Agencia Tributaria que vas a empezar una actividad, qué actividad es, cómo vas a tributar y, más adelante, cada cambio importante: tu domicilio, tu epígrafe, tu régimen de IVA o el cese. Lo regula la Orden EHA/1274/2007 y los arts. 9 a 11 del Real Decreto 1065/2007.",
          "No es una autoliquidación: no calcula ni ingresa ningún impuesto. Pero lo que declaras en él decide qué modelos tendrás que presentar después, como el [modelo 303](/modelos/modelo-303/) del IVA o el [modelo 130](/modelos/modelo-130/) del IRPF.",
        ],
      },
      {
        heading: "¿Sigue existiendo el modelo 037?",
        body: [
          "No. La Orden HAC/1526/2024, de 11 de diciembre (BOE del 9 de enero de 2025), suprimió el modelo 037 de «declaración censal simplificada». Entró en vigor el 3 de febrero de 2025 y se aplica a los modelos 030 y 036 que se presenten desde esa fecha. La propia orden explica el motivo: las nuevas herramientas de asistencia censal de la Agencia Tributaria (el informador censal y el buscador de actividades) permiten ofrecer la simplificación del 037 dentro del propio modelo 036.",
          "En la práctica, todas las altas, modificaciones y bajas censales se hacen hoy con el 036. La Agencia Tributaria mantiene una versión simplificada del 036, con menos casillas: en las modificaciones solo ofrece las de domicilio, otros datos identificativos, datos de la actividad, IVA, IRPF, retenciones y avisos, y también la baja en el censo. Las condiciones exactas para usarla están en el anexo 4 de la guía práctica del 036 que enlazamos en las fuentes.",
        ],
      },
      {
        heading: "Quién tiene que presentar el modelo 036",
        body: [
          "Tienen que presentar el 036 las personas y entidades que van a desarrollar actividades empresariales o profesionales, o que van a satisfacer rendimientos sujetos a retención: por ejemplo, el autónomo que empieza, el profesional que contrata a su primer empleado o paga el alquiler de un local con retención, o la sociedad que se constituye. Quien ya figura en el censo lo presenta cuando cambia algo de lo declarado, y cuando cesa en todas sus actividades.",
          "Las sociedades y demás entidades rellenan además páginas propias, entre ellas la página 10 para identificar a los titulares reales, que la Orden HAC/1526/2024 incorporó al modelo desde febrero de 2025.",
        ],
      },
      {
        heading: "Cuándo se presenta: alta, modificación y baja",
        body: ["Cada tipo de declaración tiene su plazo (arts. 9 a 11 del Real Decreto 1065/2007 y calendario de la Agencia Tributaria):"],
        table: {
          caption: "Plazos del modelo 036",
          head: ["Declaración", "Plazo"],
          rows: [
            ["Alta", "Antes de iniciar las actividades, de realizar las operaciones o de que nazca la obligación de retener o ingresar a cuenta."],
            ["Modificación", "Un mes desde el día siguiente a aquel en que se producen los hechos (por ejemplo, un cambio de domicilio fiscal o de actividad)."],
            ["Modificación: nuevo sector de actividad diferenciado", "Antes de que empiece esa actividad."],
            ["Modificación: renuncia a determinados regímenes de IVA o de IRPF", "Generalmente en diciembre, con efecto mínimo de tres años. Comprueba el plazo del régimen concreto antes de renunciar."],
            ["Baja por cese de la actividad", "Un mes desde el cese (condiciones del art. 11.1 del Real Decreto 1065/2007)."],
            ["Baja de una sociedad", "Un mes desde la cancelación efectiva de los asientos en el Registro Mercantil."],
            ["Baja por fallecimiento", "Seis meses desde el fallecimiento; la presentan los herederos."],
          ],
        },
      },
      {
        heading: "Las casillas del modelo 036 según tu caso",
        body: [
          "El modelo 036 tiene muchas páginas, pero un autónomo solo rellena las que corresponden a su trámite. En el impreso marcas el motivo de presentación y la casilla activa las páginas que tienes que completar. Esta tabla recoge las más habituales, según la guía práctica de la Agencia Tributaria:",
        ],
        table: {
          caption: "Casillas principales del modelo 036",
          head: ["Trámite", "Casilla", "Página o apartado"],
          rows: [
            ["Alta: solicitud del NIF", "110", "Motivo de presentación"],
            ["Alta en el censo de empresarios, profesionales y retenedores", "111", "Motivo de presentación"],
            ["Modificación: cambio de domicilio fiscal", "122", "2A"],
            ["Modificación: domicilio a efectos de notificaciones", "124", "2A"],
            ["Modificación: otros datos identificativos", "125", "2A"],
            ["Modificación: datos del representante", "126", "3"],
            ["Modificación: actividad económica y locales", "127", "4"],
            ["Modificación: datos de IVA", "131", "5"],
            ["Modificación: datos del IRPF (método de estimación)", "132", "6"],
            ["Modificación: retenciones e ingresos a cuenta", "136", "7"],
            ["Modificación: teléfono y correo para avisos", "142", "2A"],
            ["Baja en el censo de empresarios, profesionales y retenedores", "150", "1"],
            ["Baja: causa y fecha efectiva", "151 y 152", "Baja"],
          ],
        },
      },
      {
        heading: "Qué decides en el alta",
        body: ["En el alta (casillas 110 y 111) no solo informas de que empiezas: eliges cómo vas a tributar. Estas cuatro decisiones condicionan los modelos que presentarás después:"],
        bullets: [
          "El epígrafe del IAE: describe tu actividad y decide, entre otras cosas, si tus clientes te retienen IRPF. Mira cómo se define en el glosario: [epígrafe del IAE](/glosario/epigrafe-iae/), y cómo elegirlo en [alta en el IAE](/autonomos/alta-iae/).",
          "El régimen del IVA: el general, salvo que tu actividad esté exenta o encaje en un régimen especial. El general te lleva al [modelo 303](/modelos/modelo-303/) cada trimestre.",
          "El método de estimación del IRPF: estimación directa, normal o simplificada, o estimación objetiva. En directa presentas el [modelo 130](/modelos/modelo-130/); en módulos, el [modelo 131](/modelos/modelo-131/). Para entender la diferencia, consulta [estimación directa simplificada](/glosario/estimacion-directa-simplificada/) y [régimen de módulos](/glosario/regimen-de-modulos/).",
          "Las retenciones: si vas a tener trabajadores o a pagar a profesionales o el alquiler de un local, te das de alta también como retenedor y presentarás el [modelo 111](/modelos/modelo-111/) o el [modelo 115](/modelos/modelo-115/).",
        ],
      },
      {
        heading: "El 036 y la Seguridad Social son dos trámites distintos",
        body: [
          "El 036 es solo la parte de Hacienda. El alta en el RETA de la Seguridad Social se hace aparte, por Import@ss, y tiene su propio plazo. Los pasos completos, en orden, están en la guía de [alta de autónomo](/alta-autonomo/); para el cese, en la de [baja de autónomo](/baja-autonomo/).",
          "Después del alta, conviene conocer la visión de conjunto de tus obligaciones en [qué impuestos paga un autónomo](/autonomos/impuestos/) y llevar desde el primer día un control de los [gastos deducibles](/gastos-deducibles-autonomos/).",
        ],
      },
      {
        heading: "Cuándo es una modificación y cuándo una baja",
        body: [
          "La baja (casilla 150) es solo para quien cesa en todas sus actividades empresariales o profesionales o, por otra causa, no debe seguir en el censo. Si dejas una actividad pero sigues con otra, o sigues siendo retenedor, lo que presentas es una modificación. Por ejemplo, dejas de tener empleados pero sigues ejerciendo: modificas tus datos de retenciones, no te das de baja.",
        ],
      },
    ],
    faq: [
      { q: "¿Sigue existiendo el modelo 037?", a: "No. La Orden HAC/1526/2024 lo suprimió y dejó de existir desde el 3 de febrero de 2025. La declaración censal simplificada se hace ahora a través del propio modelo 036." },
      { q: "¿Cuándo hay que presentar el modelo 036 para darse de alta?", a: "Antes de iniciar la actividad o de que nazca la obligación de retener o ingresar a cuenta (art. 9 del Real Decreto 1065/2007)." },
      { q: "¿En cuánto tiempo hay que comunicar un cambio?", a: "En el plazo de un mes desde el día siguiente a aquel en que se produce el cambio, con la declaración de modificación del 036. Hay plazos especiales, por ejemplo para un nuevo sector diferenciado de actividad en el IVA (antes de que empiece) o para renunciar a un régimen." },
      { q: "¿Cuánto cuesta presentar el modelo 036?", a: "Nada: es un trámite gratuito ante la Agencia Tributaria. Si te lo presenta un gestor, el coste es el de sus honorarios." },
      { q: "¿El modelo 036 sirve para darme de alta en la Seguridad Social?", a: "No. El 036 es el alta en Hacienda; el alta en el RETA se hace en la Seguridad Social, con Import@ss. Los dos trámites se hacen antes de empezar la actividad." },
      { q: "¿Tengo que presentar una baja si solo dejo de tener empleados?", a: "No: sigues ejerciendo, así que presentas una modificación de tus datos de retenciones. La baja es para el cese en todas tus actividades." },
    ],
    sources: [SRC.RGAT, SRC.EHA1274, SRC.HAC1526, SRC.AEAT036, SRC.AEAT036_CAL, SRC.AEAT036_ALTA, SRC.AEAT036_MODIF, SRC.AEAT036_BAJA, SRC.AEAT036_PLAZOS],
    links: [
      { href: "/autonomos/alta-iae/", label: "Alta en el IAE: epígrafe y exención" },
      { href: "/blog/renuncia-modulos-2027/", label: "Blog: renunciar a módulos para 2027" },
      { href: "/alta-autonomo/", label: "Cómo darse de alta como autónomo" },
      { href: "/baja-autonomo/", label: "Cómo darse de baja como autónomo" },
      { href: "/alta-baja-cambios-autonomo/", label: "Alta, baja y cambios: lista de pasos" },
      { href: "/modelos/", label: "Todos los modelos de Hacienda para autónomos" },
      { href: "/autonomos/impuestos/", label: "Qué impuestos paga un autónomo" },
    ],
    related: ["modelo-130", "modelo-131", "modelo-303", "calculadora-autonomos"],
    serviceId: "alta-autonomo",
  },
];

/** Guías de alta y baja, pilares de gastos deducibles e impuestos (guides-hubs.ts), renta (guides-renta.ts) y satélites del mapa de keywords (guides-seo.ts). */
export const GUIDES: GuideDef[] = [...BASE_GUIDES, ...HUB_GUIDES, CHECKLIST_GUIDE, RENTA_GUIDE, ...SEO_GUIDES, CIERRE_GUIDE];

export function getGuide(slug: string) {
  return GUIDES.find((g) => g.slug === slug);
}

export const guidePath = (slug: string) => `/${slug}/`;
