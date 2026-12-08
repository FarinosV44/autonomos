/**
 * Guías satélite del mapa de keywords (docs/SEO-KEYWORD-MAP.md, DinoRANK 01/12/2026).
 * Una keyword principal por URL. Las cifras salen del motor fiscal (`@cuadra/tax-engine`) y los
 * plazos, de su calendario; lo que no está en el motor lleva su norma al lado. Sin autores
 * inventados: firma la organización.
 */
import { AutonomoVsSlInputSchema, buildCalendar, calculateAutonomoNetIncome, calculatePluriactividadRefund, calculateReta, compareAutonomoVsSl, getParams, retaMonthlyFee } from "@cuadra/tax-engine";
import { formatDate } from "@/lib/format";
import type { GuideDef } from "./guides";
import { PLANS, PRICING_APPROVED } from "./pricing";

const YEAR = 2026;
const P = getParams(YEAR);
const WH = P.irpf.professionalWithholdingRate;
const WH_NEW = P.irpf.professionalWithholdingNewRate;
const M130 = P.modelo130.rate;
const RETA = P.reta;
const RETA_RATE = RETA.totalRate;
const MIN_BASE = Math.min(...RETA.brackets.map((b) => b.baseMin));
const MAX_BASE = Math.max(...RETA.brackets.map((b) => b.baseMax));
const CORP_MIN = RETA.corporateMinBase;
const HARD_RATE = P.irpf.edsHardToJustifyRate;
const HARD_CAP = P.irpf.edsHardToJustifyCap;
const HARD_BASE = getParams(2025).irpf;
const DA67_ACTIVE = HARD_RATE !== HARD_BASE.edsHardToJustifyRate || HARD_CAP !== HARD_BASE.edsHardToJustifyCap;
const CORP = P.corporate;
const PARENT = { href: `/autonomos/`, label: `Guías para autónomos` };
const UPDATED = `2026-12-01`;
/** Última modificación del contenido de cada guía (sitemap y dateModified): el repaso SEO y las correcciones normativas del 2026-12-03. */
const MODIFIED = `2026-12-03`;

/** Número en formato español con separador de miles siempre (3.005,06; 5.101,20). */
function n(v: number): string {
  return new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v);
}
/** Importe con dos decimales siempre (380,88 €). */
function eur(v: number): string {
  return `${new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} €`;
}
/** Lista en español: «a, b y c». */
const listEs = (xs: string[]) => (xs.length < 2 ? xs.join(``) : `${xs.slice(0, -1).join(`, `)} y ${xs[xs.length - 1]}`);
const pct = (v: number) => new Intl.NumberFormat(`es-ES`, { maximumFractionDigits: 2 }).format(v);

const SRC = {
  LIRPF: { title: `Ley 35/2006, del IRPF (arts. 27 a 32, 63, 79, 96 y 101, y disposición adicional 67.ª)`, url: `https://www.boe.es/eli/es/l/2006/11/28/35/con` },
  RIRPF: { title: `Real Decreto 439/2007, Reglamento del IRPF (arts. 30, 76, 80, 95, 101 y 108 a 110)`, url: `https://www.boe.es/eli/es/rd/2007/03/30/439/con` },
  RDL43: { title: `Real Decreto-ley 43/2026, de 24 de noviembre (medidas tributarias para autónomos y plazos de los sistemas de facturación)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2026-24701` },
  LGSS: { title: `Real Decreto Legislativo 8/2015, Ley General de la Seguridad Social (arts. 305, 308 y 312)`, url: `https://www.boe.es/eli/es/rdlg/2015/10/30/8/con` },
  RD2064: { title: `Real Decreto 2064/1995, Reglamento general sobre cotización y liquidación de la Seguridad Social`, url: `https://www.boe.es/eli/es/rd/1995/12/22/2064/con` },
  RDL13: { title: `Real Decreto-ley 13/2022, nuevo sistema de cotización de los autónomos por ingresos reales`, url: `https://www.boe.es/eli/es/rdl/2022/07/26/13/con` },
  ORDEN_COT: { title: `Orden PJC/297/2026, de cotización a la Seguridad Social para 2026`, url: `https://www.boe.es/eli/es/o/2026/03/30/pjc297` },
  IMPORTASS: { title: `Seguridad Social: Import@ss, trámites de autónomos (alta, baja y cambio de base)`, url: `https://portal.seg-social.gob.es/wps/portal/importass/importass` },
  LIVA: { title: `Ley 37/1992, del IVA (arts. 99 y 164)`, url: `https://www.boe.es/eli/es/l/1992/12/28/37/con` },
  RIVA: { title: `Real Decreto 1624/1992, Reglamento del IVA (art. 71)`, url: `https://www.boe.es/eli/es/rd/1992/12/29/1624/con` },
  LGT: { title: `Ley 58/2003, General Tributaria (arts. 27, 46 y 92: recargos por presentación fuera de plazo, representación y colaboración social)`, url: `https://www.boe.es/eli/es/l/2003/12/17/58/con` },
  AEAT_CAL: { title: `Agencia Tributaria: calendario del contribuyente`, url: `https://sede.agenciatributaria.gob.es/Sede/calendario-contribuyente.html` },
  AEAT_DOMI: { title: `Agencia Tributaria: plazos de presentación de autoliquidaciones con domiciliación bancaria (calendario 2026)`, url: `https://sede.agenciatributaria.gob.es/Sede/ayuda/calendario-contribuyente/calendario-contribuyente-2026/plazos-presentacion-autoliquidaciones-domiciliacion-bancaria.html` },
  LSC: { title: `Real Decreto Legislativo 1/2010, Ley de Sociedades de Capital (art. 4, capital mínimo)`, url: `https://www.boe.es/eli/es/rdlg/2010/07/02/1/con` },
  L18_2022: { title: `Ley 18/2022, de creación y crecimiento de empresas (capital mínimo de 1 € y factura electrónica entre empresas)`, url: `https://www.boe.es/eli/es/l/2022/09/28/18/con` },
  LIS: { title: `Ley 27/2014, del Impuesto sobre Sociedades (art. 29, tipos de gravamen)`, url: `https://www.boe.es/eli/es/l/2014/11/27/27/con` },
  RGAT: { title: `Real Decreto 1065/2007, Reglamento general de gestión e inspección tributaria (arts. 9 a 11, declaraciones censales)`, url: `https://www.boe.es/eli/es/rd/2007/07/27/1065/con` },
  RD238: { title: `Real Decreto 238/2026, de 25 de marzo, de factura electrónica entre empresarios y profesionales`, url: `https://www.boe.es/eli/es/rd/2026/03/25/238` },
  RD1007: { title: `Real Decreto 1007/2023, Reglamento de los sistemas informáticos de facturación (VeriFactu)`, url: `https://www.boe.es/eli/es/rd/2023/12/05/1007/con` },
  L25_2013: { title: `Ley 25/2013, de impulso de la factura electrónica en el sector público`, url: `https://www.boe.es/eli/es/l/2013/12/27/25/con` },
  AEAT_ORDEN: { title: `Agencia Tributaria: Orden HAC/1028/2026, factura electrónica entre empresarios (entrada en vigor y plazos)`, url: `https://sede.agenciatributaria.gob.es/Sede/iva/novedades-iva/novedades-normativa-2026/orden-hac-1028-2026-2-electronica.html` },
  AEAT_SIF: { title: `Agencia Tributaria: nota sobre la ampliación del plazo de adaptación de los sistemas informáticos de facturación`, url: `https://sede.agenciatributaria.gob.es/Sede/iva/sistemas-informaticos-facturacion-verifactu/nota-informativa-ampliacion-plazo-adaptacion-facturacion.html` },
  AEAT_VERIFACTU_APP: { title: `Agencia Tributaria: aplicación gratuita VERI*FACTU`, url: `https://sede.agenciatributaria.gob.es/Sede/ayuda/consultas-informaticas/presentacion-declaraciones-ayuda-tecnica/aplicacion-gratuita-verifactu-aeat.html` },
  AEAT_COLAB: { title: `Agencia Tributaria: preguntas frecuentes sobre colaboración social en la presentación de declaraciones`, url: `https://sede.agenciatributaria.gob.es/Sede/colaborar-agencia-tributaria/colaboracion-social-presentacion-declaraciones/preguntas-frecuentes-sobre-colaboracion-social.html` },
  TRLRHL: { title: `Real Decreto Legislativo 2/2004, Ley Reguladora de las Haciendas Locales (arts. 78, 82, 90 y 91: Impuesto sobre Actividades Económicas)`, url: `https://www.boe.es/eli/es/rdlg/2004/03/05/2/con` },
  IAE_TARIFAS: { title: `Real Decreto Legislativo 1175/1990, Tarifas e Instrucción del IAE (reglas 3.ª, 4.ª y 8.ª)`, url: `https://www.boe.es/eli/es/rdlg/1990/09/28/1175/con` },
  AEAT_IAE: { title: `Agencia Tributaria: ¿qué modelo de declaración tengo que presentar en el IAE? (los exentos declaran con el 036 y no presentan el 840)`, url: `https://sede.agenciatributaria.gob.es/Sede/declaraciones-informativas-otros-impuestos-tasas/impuesto-sobre-actividades-economicas/que-modelo-declaracion-tengo-que-presentar.html` },
  AEAT_IAE_CENSO: { title: `Agencia Tributaria: el Impuesto sobre Actividades Económicas en los trámites censales y buscador de actividades`, url: `https://sede.agenciatributaria.gob.es/Sede/censos-nif-domicilio-fiscal/tramites-censales-relacionados-empresarios-profesionales-retenedores/impuesto-sobre-actividades-economicas.html` },
  HAC1526: { title: `Orden HAC/1526/2024, que suprime el modelo 037 desde el 3 de febrero de 2025`, url: `https://www.boe.es/eli/es/o/2024/12/11/hac1526` },
  RD84: { title: `Real Decreto 84/1996, Reglamento general de inscripción, afiliación, altas y bajas en la Seguridad Social (art. 32)`, url: `https://www.boe.es/eli/es/rd/1996/01/26/84/con` },
  LETA: { title: `Ley 20/2007, del Estatuto del trabajo autónomo (arts. 38 ter y 38 quinquies)`, url: `https://www.boe.es/eli/es/l/2007/07/11/20/con` },
  LGSS_PLURI: { title: `Real Decreto Legislativo 8/2015, Ley General de la Seguridad Social (arts. 305, 308, 313 y 342)`, url: `https://www.boe.es/eli/es/rdlg/2015/10/30/8/con` },
  RD2064_PLURI: { title: `Real Decreto 2064/1995, Reglamento general sobre cotización y liquidación de la Seguridad Social (arts. 9, 44 y 48)`, url: `https://www.boe.es/eli/es/rd/1995/12/22/2064/con` },
  L28_2022: { title: `Ley 28/2022, de fomento del ecosistema de las empresas emergentes`, url: `https://www.boe.es/eli/es/l/2022/12/21/28/con` },
  SS_GUIA: { title: `Seguridad Social: guía práctica de trabajo autónomo (Import@ss): tarifa plana, pluriactividad y periodos no regularizables`, url: `https://portal.seg-social.gob.es/wps/portal/importass/importass/Colectivos/Trabajo+Autonomo/guia` },
  SS_REGULARIZACION: { title: `Seguridad Social: regularización anual de cuotas de trabajo autónomo (Import@ss)`, url: `https://portal.seg-social.gob.es/wps/portal/importass/importass/Categorias/Consulta+de+pagos+y+deudas/PagosDevoluciones_/RegularizacionRETA` },
  AEAT_COLAB_TIPOS: { title: `Agencia Tributaria: tipos de acuerdo de colaboración social`, url: `https://sede.agenciatributaria.gob.es/Sede/colaborar-agencia-tributaria/colaboracion-social-presentacion-declaraciones/tipos-acuerdo-colaboracion-social.html` },
};

/* ------------------------------------------------------------------ */
/* IRPF de autónomos                                                    */
/* ------------------------------------------------------------------ */

/** Tres perfiles: beneficio antes de la cuota (ingresos menos gastos), escala autonómica supletoria. */
const IRPF_EXAMPLES = [20000, 30000, 45000].map((profit) => ({
  profit,
  r: calculateAutonomoNetIncome({ fiscalYear: YEAR, region: `otra`, annualRevenue: profit + 5000, annualExpenses: 5000 }).result,
}));

const STATE_SCALE = P.irpf.stateScale.map((b, i, all) => {
  const next = all[i + 1];
  return [next ? (b.from === 0 ? `Hasta ${n(next.from)} €` : `De ${n(b.from)} a ${n(next.from)} €`) : `Más de ${n(b.from)} €`, `${pct(b.rate)} %`];
});

const IRPF: GuideDef = {
  slug: `autonomos/irpf`,
  title: `IRPF de autónomos`,
  h1: `IRPF de autónomos: cuánto se paga y cómo se calcula`,
  metaTitle: `IRPF de autónomos ${YEAR}: tramos, retención y cuánto se paga`,
  metaDescription: `Cómo tributa un autónomo en el IRPF: rendimiento neto, tramos de ${YEAR}, retención del ${pct(WH)} % o del ${pct(WH_NEW)} %, modelo 130 y renta, con ejemplos calculados.`,
  lead: `Un autónomo paga IRPF por su beneficio, no por lo que factura: ingresos menos gastos deducibles, incluida la cuota de autónomos. Durante el año lo adelanta con la retención de sus facturas a empresas (${pct(WH)} %, o ${pct(WH_NEW)} % los primeros años) o con el modelo 130 (${pct(M130)} % del beneficio acumulado), y en la renta paga o le devuelven la diferencia según la escala progresiva, la misma que la de un asalariado.`,
  publishedAt: UPDATED,
  updatedAt: MODIFIED,
  consultedAt: UPDATED,
  parent: PARENT,
  sections: [
    {
      heading: `Cómo se calcula el IRPF de un autónomo`,
      body: [`Los rendimientos de tu actividad se calculan así en estimación directa simplificada, el método habitual (arts. 28 a 30 de la Ley del IRPF):`],
      steps: [
        `Ingresos de la actividad del año, sin IVA.`,
        `Menos los gastos deducibles: los que están vinculados a la actividad, justificados con factura y anotados en tus libros, incluida tu cuota de autónomos. La lista y los requisitos están en [gastos deducibles de autónomos](/gastos-deducibles-autonomos/).`,
        DA67_ACTIVE
          ? `Menos los gastos de difícil justificación: en ${YEAR} el ${pct(HARD_RATE)} % del rendimiento anterior, con un máximo de ${n(HARD_CAP)} € (disposición adicional 67.ª de la Ley del IRPF, añadida por el Real Decreto-ley 43/2026, pendiente de convalidación). Sin esa medida serían el ${pct(HARD_BASE.edsHardToJustifyRate)} % y ${n(HARD_BASE.edsHardToJustifyCap)} €.`
          : `Menos los gastos de difícil justificación: el ${pct(HARD_RATE)} % del rendimiento anterior, con un máximo de ${n(HARD_CAP)} € (art. 30.2.4.ª del Reglamento del IRPF).`,
        `El resultado es tu [rendimiento neto](/glosario/rendimiento-neto/). Se suma a tus otras rentas (un sueldo, un alquiler) y, si tus rentas son bajas, se aplica la reducción del art. 32.2.3.º de la Ley.`,
        `A esa base se le aplica la escala estatal y la de tu comunidad autónoma, y se resta lo que corresponde al mínimo personal y familiar (${n(P.irpf.personalMinimum)} € de mínimo del contribuyente con carácter general, art. 57).`,
        `De la cuota resultante se restan las retenciones que te hicieron tus clientes y los pagos fraccionados del año. Sale a pagar o a devolver.`,
      ],
    },
    {
      heading: `Tramos del IRPF: no hay una escala especial para autónomos`,
      body: [
        `Los autónomos tributan con la misma escala progresiva que cualquier contribuyente. Una parte del tipo es estatal (art. 63 de la Ley del IRPF) y la otra la fija tu comunidad autónoma, por eso el mismo beneficio paga distinto en Madrid que en Cataluña. Esta es la escala estatal de ${YEAR}:`,
      ],
      table: {
        caption: `Escala estatal del IRPF aplicable a la base liquidable general (${YEAR})`,
        head: [`Base liquidable`, `Tipo estatal`],
        rows: STATE_SCALE,
        dataset: { name: `Escala estatal del IRPF ${YEAR}`, description: `Tramos de la base liquidable general y tipo estatal del IRPF (art. 63 de la Ley 35/2006).` },
      },
    },
    {
      heading: `Cuánto IRPF paga un autónomo: tres ejemplos`,
      body: [
        `Calculado con nuestro motor fiscal para ${YEAR}, con 5.000 € de gastos, sin hijos, menor de 65 años, sin otras rentas ni retenciones y con la escala autonómica supletoria (igual a la estatal). En tu comunidad la cifra cambia: pruébala en la [calculadora de autónomos](/calculadora-autonomos/).`,
      ],
      table: {
        caption: `IRPF anual de un autónomo según su beneficio (${YEAR}, estimación directa simplificada)`,
        head: [`Ingresos menos gastos, antes de la cuota`, `Cuota de autónomos al mes`, `Rendimiento neto`, `IRPF del año`, `Tipo marginal`, `Neto al mes`],
        rows: IRPF_EXAMPLES.map(({ profit, r }) => [`${n(profit)} €`, eur(r.socialSecurityMonthly), eur(r.activityNetIncome), eur(r.irpfAnnual), `${pct(r.marginalRate)} %`, eur(r.netIncomeMonthly)]),
        dataset: { name: `IRPF de un autónomo según su beneficio (${YEAR})`, description: `Ejemplos calculados con el motor fiscal de Asesoría Fiscal Digital: cuota de autónomos, rendimiento neto, IRPF anual, tipo marginal y neto mensual.` },
      },
    },
    {
      heading: `Retención en factura: ${pct(WH)} % o ${pct(WH_NEW)} %`,
      body: [
        `Si tu actividad es profesional (secciones segunda y tercera de las tarifas del IAE) y facturas a una empresa, a una entidad o a otro autónomo que te paga por su actividad, te retiene el ${pct(WH)} % de la base de la factura y lo ingresa por ti en su modelo 111 (arts. 76 y 95.1 del Reglamento del IRPF). Un particular no retiene. Las actividades empresariales, en general, no llevan retención.`,
        `El ${pct(WH_NEW)} % se aplica en el año de inicio de la actividad profesional y en los dos siguientes, siempre que no la ejercieras el año anterior y se lo comuniques por escrito a tu cliente (art. 95.1). Comprueba cómo queda una factura en la [calculadora de factura con IVA e IRPF](/calculadora-factura/).`,
        `La retención no es un impuesto aparte: es un adelanto del IRPF del año y se resta en la renta. Si te retienen más de lo que te toca pagar, Hacienda te devuelve la diferencia.`,
      ],
    },
    {
      heading: `Pago a cuenta trimestral del IRPF: el modelo 130`,
      body: [
        `Si no te retienen, o te retienen poco, adelantas el impuesto tú cada trimestre con el [modelo 130](/modelos/modelo-130/): el ${pct(M130)} % del rendimiento neto acumulado desde el 1 de enero, menos las retenciones soportadas y los pagos de los trimestres anteriores (art. 110 del Reglamento). Si en el año anterior al menos el 70 % de tus ingresos profesionales llevó retención, no tienes que presentarlo (art. 109.2). En módulos se presenta el [modelo 131](/modelos/modelo-131/).`,
        `Para 2027, el Real Decreto-ley 43/2026 baja el porcentaje al 19 % si tu cifra de negocios en estimación directa es inferior a 250.000 € (art. 101.11 de la Ley del IRPF). Es una norma pendiente de convalidación y no cambia los pagos de 2026. Los plazos de cada trimestre están en la [declaración trimestral de autónomos](/autonomos/declaracion-trimestral/).`,
      ],
    },
    {
      heading: `Renta anual: qué cambia al presentar la declaración`,
      body: [
        `Si en algún momento del año estuviste de alta en el RETA, tienes que presentar la declaración de la renta aunque ganes poco (art. 96.2 de la Ley del IRPF). En ella se calcula el impuesto real del año y se restan las retenciones y los pagos fraccionados.`,
        `Para no llevarte un susto en junio, aparta cada mes lo que te corresponde: te lo dice [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/). Para la renta completa, con otras rentas y deducciones, usa el [simulador de IRPF](/simulador-irpf/). Todos los demás pagos del autónomo están en [qué impuestos paga un autónomo](/autonomos/impuestos/).`,
      ],
    },
  ],
  faq: [
    { q: `¿Cuánto IRPF paga un autónomo?`, a: `Depende de su beneficio, no de lo que factura. Con nuestros ejemplos de ${YEAR}, un autónomo con ${n(IRPF_EXAMPLES[1]!.profit)} € de ingresos menos gastos paga unos ${n(Math.round(IRPF_EXAMPLES[1]!.r.irpfAnnual))} € de IRPF al año, además de la cuota de autónomos. Calcula tu caso con la calculadora de autónomos.` },
    { q: `¿Qué porcentaje de IRPF pongo en mis facturas?`, a: `El ${pct(WH)} % si eres profesional y facturas a una empresa o a otro autónomo; el ${pct(WH_NEW)} % en el año de alta y los dos siguientes si cumples los requisitos. A particulares no se aplica retención, y las actividades empresariales en general tampoco la llevan (art. 95.1 del Reglamento del IRPF).` },
    { q: `¿Los autónomos tienen tramos de IRPF distintos?`, a: `No. Se aplica la misma escala progresiva que a cualquier contribuyente, con una parte estatal y otra autonómica. Lo que cambia es cómo se calcula el rendimiento: ingresos menos gastos deducibles.` },
    { q: `¿Qué es el IRPF estatal y el autonómico?`, a: `Son las dos mitades de un mismo impuesto. Tu base liquidable se grava con la escala estatal (art. 63 de la Ley del IRPF) y con la escala que aprueba tu comunidad autónoma (art. 74), y pagas la suma. Presentas una sola renta, y las retenciones y el modelo 130 son únicos: el reparto lo hace Hacienda. Por eso el mismo beneficio paga distinto según dónde vivas; el simulador de IRPF te lo calcula por comunidad.` },
    { q: `¿Tengo que presentar el modelo 130 si ya me retienen?`, a: `No, si eres profesional y en el año anterior al menos el 70 % de tus ingresos de la actividad tuvo retención (art. 109.2 del Reglamento del IRPF). Si estás empezando, se mira el porcentaje del propio año.` },
    { q: `¿La cuota de autónomos se resta para calcular el IRPF?`, a: `Sí. Es un gasto deducible de la actividad y reduce tu rendimiento neto.` },
  ],
  sources: [SRC.LIRPF, SRC.RIRPF, SRC.RDL43, SRC.LGSS],
  links: [
    { href: `/renta-autonomo/`, label: `Declaración de la renta de un autónomo` },
    { href: `/decisiones-autonomo-2027/`, label: `Decisiones fiscales de 2027` },
    { href: `/autonomos/impuestos/`, label: `Qué impuestos paga un autónomo` },
    { href: `/modelos/modelo-130/`, label: `Modelo 130: pago fraccionado del IRPF` },
    { href: `/autonomos/declaracion-trimestral/`, label: `Declaración trimestral de autónomos` },
    { href: `/gastos-deducibles-autonomos/`, label: `Gastos deducibles de autónomos` },
    { href: `/glosario/retencion/`, label: `Qué es una retención` },
    { href: `/glosario/estimacion-directa-simplificada/`, label: `Estimación directa simplificada` },
  ],
  related: [`calculadora-autonomos`, `calculadora-factura`, `modelo-130`, `cuanto-reservar-para-hacienda`],
  serviceId: `trimestrales`,
};

/* ------------------------------------------------------------------ */
/* Base de cotización                                                   */
/* ------------------------------------------------------------------ */

const BASE_ROWS = RETA.brackets.map((b, i) => [
  `${i + 1}`,
  b.to === null ? `Más de ${n(b.from)} €` : i === 0 ? `Hasta ${n(b.to)} €` : `De ${n(b.from)} a ${n(b.to)} €`,
  eur(b.baseMin),
  eur(b.baseMax),
  eur(retaMonthlyFee(YEAR, b.baseMin)),
]);

const BASE: GuideDef = {
  slug: `autonomos/base-de-cotizacion`,
  title: `Base de cotización de autónomos`,
  h1: `Base de cotización de autónomos: cómo elegirla y cambiarla`,
  metaTitle: `Base de cotización de autónomos ${YEAR}: tabla y cambios`,
  metaDescription: `Qué base de cotización te toca como autónomo en ${YEAR}, la tabla de bases mínimas y máximas por tramo, cuándo puedes cambiarla y cómo se regulariza.`,
  lead: `La base de cotización es la cifra sobre la que se calcula tu cuota: en ${YEAR}, cuota = base × ${pct(RETA_RATE)} %. La eliges tú dentro de la horquilla del tramo que corresponde a tus rendimientos netos previstos, puedes cambiarla hasta seis veces al año y, cuando Hacienda comunica lo que ganaste de verdad, la Seguridad Social regulariza la diferencia.`,
  publishedAt: UPDATED,
  updatedAt: MODIFIED,
  consultedAt: UPDATED,
  parent: PARENT,
  sections: [
    {
      heading: `Cómo se fija tu tramo`,
      body: [
        `Desde 2023 los autónomos cotizan por sus rendimientos reales (art. 308 de la Ley General de la Seguridad Social, en la redacción del Real Decreto-ley 13/2022). El cálculo es este: tomas tu rendimiento neto anual de la actividad sin restar la propia cuota, le restas un ${pct(RETA.genericExpensesRate)} % por gastos genéricos (un ${pct(RETA.genericExpensesRateCorporate)} % si eres [autónomo societario](/autonomos/autonomo-societario/)) y lo divides entre 12. Esa cifra mensual te coloca en uno de los 15 tramos.`,
        `Dentro del tramo eliges cualquier base entre la mínima y la máxima. La mayoría elige la mínima; cotizar por encima cuesta más cada mes, pero mejora las prestaciones (incapacidad temporal, nacimiento y cuidado de menor, cese de actividad y jubilación), que se calculan sobre tus bases. Cuánto cobrarías de baja médica con cada base te lo dice la [calculadora de baja de autónomo](/calculadora-baja-autonomo/).`,
      ],
    },
    {
      heading: `Tabla de bases de cotización de autónomos ${YEAR}`,
      body: [`Bases mensuales por tramo de rendimientos y cuota con la base mínima (base × ${pct(RETA_RATE)} %). La Orden PJC/297/2026 mantiene los tramos y bases mínimas de 2025 y sube la base máxima a ${n(MAX_BASE)} €.`],
      table: {
        caption: `Bases de cotización de autónomos por tramo de rendimientos (${YEAR})`,
        head: [`Tramo`, `Rendimiento neto mensual`, `Base mínima`, `Base máxima`, `Cuota con la base mínima`],
        rows: BASE_ROWS,
        dataset: { name: `Bases de cotización del RETA ${YEAR}`, description: `Tramos de rendimientos netos mensuales, bases mínima y máxima y cuota mensual con la base mínima en el Régimen Especial de Trabajadores Autónomos.` },
      },
    },
    {
      heading: `Cambiar la base: hasta seis veces al año`,
      body: [
        `Si tus ingresos cambian, cambia la base desde Import@ss. Puedes hacerlo hasta seis veces en el año natural y el cambio no es inmediato: tiene efectos a partir del primer día del mes siguiente al bimestre en que lo pides (Reglamento general de cotización, en la redacción del Real Decreto-ley 13/2022):`,
      ],
      bullets: [
        `Pedido entre enero y febrero: efectos el 1 de marzo.`,
        `Entre marzo y abril: el 1 de mayo.`,
        `Entre mayo y junio: el 1 de julio.`,
        `Entre julio y agosto: el 1 de septiembre.`,
        `Entre septiembre y octubre: el 1 de noviembre.`,
        `Entre noviembre y diciembre: el 1 de enero del año siguiente.`,
      ],
    },
    {
      heading: `Qué pasa al año siguiente: la regularización de la cuota`,
      body: [
        `Cuando la Agencia Tributaria comunica tus rendimientos reales del año, la Seguridad Social compara la base por la que cotizaste con la horquilla del tramo que te correspondía de verdad. Si cotizaste por debajo de la base mínima de ese tramo, te reclama la diferencia; si cotizaste por encima de la base máxima, te devuelve el exceso (art. 308.1.c de la Ley General de la Seguridad Social).`,
        `Por eso conviene revisar la previsión a mitad de año si tu facturación se aleja mucho de lo previsto. La [calculadora de la cuota de autónomos](/cuota-autonomos/) te dice el tramo y la cuota para un rendimiento concreto.`,
      ],
    },
  ],
  faq: [
    { q: `¿Cuál es la base mínima de cotización de autónomos en ${YEAR}?`, a: `${eur(MIN_BASE)} al mes en el primer tramo (rendimientos de hasta ${n(RETA.brackets[0]!.to!)} € mensuales), con una cuota de ${eur(retaMonthlyFee(YEAR, MIN_BASE))}. Cada tramo tiene su propia base mínima. Para los autónomos societarios la base mínima es de ${n(CORP_MIN)} €.` },
    { q: `¿Y la base máxima?`, a: `${eur(MAX_BASE)} al mes en ${YEAR}, en los dos tramos más altos (Orden PJC/297/2026).` },
    { q: `¿Qué base de cotización me conviene?`, a: `La mínima de tu tramo reduce lo que pagas cada mes. Una base más alta encarece la cuota pero mejora las prestaciones y la futura pensión. Si tus ingresos son irregulares, elige con una previsión realista: la regularización corrige la diferencia igualmente.` },
    { q: `¿Cuántas veces puedo cambiar la base de cotización?`, a: `Hasta seis veces al año, desde Import@ss. Cada cambio tiene efectos el primer día del mes siguiente al bimestre en que lo pides.` },
    { q: `¿Qué pasa si cotizo por una base inferior a la que me corresponde?`, a: `Al año siguiente, con los datos de Hacienda, la Seguridad Social te reclama la diferencia hasta la base mínima del tramo que te correspondía (art. 308 de la Ley General de la Seguridad Social).` },
  ],
  sources: [SRC.LGSS, SRC.RDL13, SRC.RD2064, SRC.ORDEN_COT, SRC.IMPORTASS],
  links: [
    { href: `/cierre-de-ano-autonomos/`, label: `Lista de cierre del año, marcable` },
    { href: `/blog/regularizacion-cuota-autonomos/`, label: `Blog: regularización de la cuota de autónomos` },
    { href: `/autonomos/autonomo-societario/`, label: `Autónomo societario: cuota y base mínima` },
    { href: `/calculadora-baja-autonomo/`, label: `Calculadora de baja de autónomo (base reguladora)` },
    { href: `/tarifa-plana-autonomos/`, label: `Tarifa plana de autónomos` },
    { href: `/alta-autonomo/`, label: `Cómo darse de alta como autónomo` },
    { href: `/autonomos/pluriactividad/`, label: `Pluriactividad: cuota y devolución por exceso` },
    { href: `/autonomos/impuestos/`, label: `Qué impuestos paga un autónomo` },
  ],
  related: [`cuota-autonomos`, `calculadora-baja-autonomo`, `calculadora-autonomos`, `tarifa-plana-autonomos`],
  serviceId: `alta-autonomo`,
};

/* ------------------------------------------------------------------ */
/* Autónomo societario                                                  */
/* ------------------------------------------------------------------ */

const SOC_EXAMPLES = [15000, 30000, 60000].map((income) => ({
  income,
  r: calculateReta({ fiscalYear: YEAR, annualNetIncomeBeforeSocialSecurity: income, corporate: true }).result,
}));
const SOC_MIN_FEE = retaMonthlyFee(YEAR, CORP_MIN);

const SOCIETARIO: GuideDef = {
  slug: `autonomos/autonomo-societario`,
  title: `Autónomo societario`,
  h1: `Autónomo societario: quién lo es y cuánto paga`,
  metaTitle: `Autónomo societario ${YEAR}: quién es y cuánto paga de cuota`,
  metaDescription: `Quién es autónomo societario, cuándo cotiza en el RETA por controlar su sociedad, base mínima de ${n(CORP_MIN)} € y cuota en ${YEAR}, con ejemplos calculados.`,
  lead: `Es autónomo societario quien trabaja para una sociedad mercantil de la que tiene el control efectivo: el caso típico es el socio y administrador de su propia SL. Cotiza en el RETA, no en el Régimen General, y por sus rendimientos como cualquier autónomo, pero con una base mínima de ${n(CORP_MIN)} € al mes, lo que en ${YEAR} supone una cuota mínima de ${eur(SOC_MIN_FEE)}.`,
  publishedAt: UPDATED,
  updatedAt: MODIFIED,
  consultedAt: UPDATED,
  parent: PARENT,
  sections: [
    {
      heading: `Quién es autónomo societario`,
      body: [
        `El art. 305.2.b de la Ley General de la Seguridad Social incluye en el RETA a quien ejerce funciones de dirección y gerencia como consejero o administrador, o presta otros servicios para una sociedad de capital, a título lucrativo y de forma habitual, personal y directa, siempre que tenga el control efectivo de la sociedad, directo o indirecto. Lo tiene en todo caso si es suyo, directa o indirectamente, al menos el 50 % del capital, y se presume que lo tiene, salvo prueba en contrario:`,
      ],
      bullets: [
        `Si al menos la mitad del capital es de personas con las que convive y a las que está unido por matrimonio o parentesco hasta el segundo grado.`,
        `Si tiene al menos un tercio del capital.`,
        `Si tiene al menos una cuarta parte del capital y ejerce funciones de dirección y gerencia.`,
      ],
    },
    {
      heading: `Cuánto paga de cuota un autónomo societario`,
      body: [
        `Su tramo se calcula con las reglas de cualquier autónomo y dos diferencias: la deducción por gastos genéricos es del ${pct(RETA.genericExpensesRateCorporate)} % en lugar del ${pct(RETA.genericExpensesRate)} %, y la base no puede ser inferior a ${n(CORP_MIN)} € al mes aunque el tramo permita una más baja. El tipo es el mismo, el ${pct(RETA_RATE)} % en ${YEAR}.`,
        `Ojo con qué cuenta como rendimiento: además de lo que cobras de la sociedad, el art. 308 de la Ley General de la Seguridad Social computa los rendimientos de tu participación en ella (dividendos) cuando tu porcentaje en el capital es significativo. Nuestros ejemplos parten del rendimiento total que indiques; si cobras dividendos, súmalos (el [comparador de autónomo o sociedad limitada](/autonomo-o-sociedad-limitada/) ya los suma a tu sueldo para calcular la cuota del administrador).`,
        `Ejemplos calculados con nuestro motor fiscal, cotizando por la base mínima posible:`,
      ],
      table: {
        caption: `Cuota de autónomo societario según sus rendimientos (${YEAR}, base mínima)`,
        head: [`Rendimiento neto anual`, `Rendimiento computable al mes`, `Tramo`, `Base de cotización`, `Cuota mensual`],
        rows: SOC_EXAMPLES.map(({ income, r }) => [`${n(income)} €`, eur(r.monthlyComputableIncome), `${r.bracket}`, eur(r.contributionBase), eur(r.monthlyFee)]),
        dataset: { name: `Cuota de autónomo societario ${YEAR}`, description: `Ejemplos de tramo, base y cuota mensual de un autónomo societario calculados con el motor fiscal de Asesoría Fiscal Digital.` },
      },
    },
    {
      heading: `El IRPF del administrador`,
      body: [
        `Lo que la sociedad te paga por tu trabajo tributa en tu IRPF. Si es la retribución por el cargo de administrador o consejero, la sociedad te retiene el 35 %, o el 19 % si su cifra de negocios del último periodo fue inferior a 100.000 € (art. 101.2 de la Ley del IRPF). La sociedad, por su parte, paga el Impuesto sobre Sociedades por su beneficio.`,
        `Cómo repartir entre sueldo y dividendos para pagar menos es justo lo que calcula el comparador [autónomo o sociedad limitada](/autonomo-o-sociedad-limitada/). Si todavía no tienes la SL, mira [cómo pasar de autónomo a sociedad limitada](/autonomos/pasar-a-sociedad-limitada/).`,
      ],
    },
  ],
  faq: [
    { q: `¿Cuánto paga un autónomo societario en ${YEAR}?`, a: `Como mínimo ${eur(SOC_MIN_FEE)} al mes: la base mínima de ${n(CORP_MIN)} € por el ${pct(RETA_RATE)} %. Si sus rendimientos lo colocan en un tramo con una base mínima mayor, paga por esa base.` },
    { q: `¿Qué diferencia hay con un autónomo normal?`, a: `Cotiza en el mismo régimen y con el mismo tipo, pero tiene una base mínima propia de ${n(CORP_MIN)} € y la deducción por gastos genéricos es del ${pct(RETA.genericExpensesRateCorporate)} % en lugar del ${pct(RETA.genericExpensesRate)} %.` },
    { q: `¿Si soy socio de una SL tengo que ser autónomo?`, a: `Solo si trabajas para la sociedad o la administras de forma habitual y tienes su control efectivo, que se presume con un tercio del capital, con una cuarta parte si además diriges, o con la mitad junto a tu familia conviviente (art. 305.2.b de la Ley General de la Seguridad Social). Un socio que solo invierte no cotiza por serlo.` },
    { q: `¿La retención del administrador es del 35 %?`, a: `Sí, con carácter general; es del 19 % si la sociedad facturó menos de 100.000 € en el último periodo (art. 101.2 de la Ley del IRPF).` },
  ],
  sources: [SRC.LGSS, SRC.RDL13, SRC.ORDEN_COT, SRC.LIRPF, SRC.RIRPF],
  links: [
    { href: `/cuota-autonomos/`, label: `Calculadora de la cuota de autónomos` },
    { href: `/autonomos/base-de-cotizacion/`, label: `Base de cotización de autónomos` },
    { href: `/autonomos/pasar-a-sociedad-limitada/`, label: `Pasar de autónomo a sociedad limitada` },
    { href: `/autonomos/impuestos/`, label: `Qué impuestos paga un autónomo` },
  ],
  related: [`cuota-autonomos`, `autonomo-o-sociedad-limitada`, `calculadora-autonomos`],
  serviceId: `constitucion-sl`,
};

/* ------------------------------------------------------------------ */
/* Declaración trimestral                                               */
/* ------------------------------------------------------------------ */

const NEXT_YEAR = 2027;
const QUARTERLY = buildCalendar({ year: NEXT_YEAR, vat: true, employees: true, rentsPremises: true }).deadlines.filter((d) => [`303`, `130`, `111`, `115`].includes(d.model));
/** Una fila por trimestre y fecha: en el 4T el 111 y el 115 vencen el día 20 y el 303 y el 130 el día 30 (o el siguiente hábil). */
const QUARTER_ROWS = [...new Set(QUARTERLY.map((d) => `${d.period}|${d.date}`))].map((key) => {
  const [period, date] = key.split(`|`) as [string, string];
  const items = QUARTERLY.filter((d) => d.period === period && d.date === date);
  return [period, formatDate(date), items.map((d) => d.model).sort().join(`, `)];
});

const TRIMESTRAL: GuideDef = {
  slug: `autonomos/declaracion-trimestral`,
  title: `Declaración trimestral de autónomos`,
  h1: `Declaración trimestral de autónomos: modelos y plazos`,
  metaTitle: `Declaración trimestral de autónomos: modelos y plazos ${NEXT_YEAR}`,
  metaDescription: `Qué presenta un autónomo cada trimestre (303, 130, 111 y 115), hasta qué día, qué pasa si no has facturado y los recargos por presentar tarde.`,
  lead: `Cada trimestre, un autónomo presenta el IVA con el modelo 303 y el pago a cuenta del IRPF con el modelo 130 (el 131 si está en módulos), y además el 111 y el 115 si retiene a trabajadores, profesionales o al dueño de su local. El plazo va del 1 al 20 de abril, julio y octubre; el cuarto trimestre se presenta en enero, hasta el día 30 el 303 y el 130 y hasta el 20 el 111 y el 115. Si el último día es inhábil, pasa al siguiente.`,
  publishedAt: UPDATED,
  updatedAt: MODIFIED,
  consultedAt: UPDATED,
  parent: PARENT,
  sections: [
    {
      heading: `Qué modelos se presentan cada trimestre`,
      body: [`No todos los autónomos presentan los mismos. Esta tabla te dice cuáles te tocan; cada modelo tiene su página con calculadora: [303](/modelos/modelo-303/), [130](/modelos/modelo-130/), [131](/modelos/modelo-131/), [111](/modelos/modelo-111/) y [115](/modelos/modelo-115/).`],
      table: {
        caption: `Declaraciones trimestrales de un autónomo y quién las presenta`,
        head: [`Modelo`, `Qué declara`, `Quién lo presenta`],
        rows: [
          [`303`, `IVA cobrado menos IVA deducible del trimestre`, `Casi todos; no quien solo hace operaciones exentas o está en recargo de equivalencia`],
          [`130`, `Pago fraccionado del IRPF: el ${pct(M130)} % del beneficio acumulado`, `Estimación directa, salvo profesionales con un 70 % o más de ingresos con retención el año anterior`],
          [`131`, `Pago fraccionado del IRPF en módulos`, `Estimación objetiva (módulos)`],
          [`111`, `Retenciones a trabajadores y profesionales`, `Quien paga nóminas o facturas de profesionales con retención`],
          [`115`, `Retención del alquiler de un local`, `Quien alquila un local u oficina con retención`],
        ],
      },
    },
    {
      heading: `Plazos de las declaraciones trimestrales de ${NEXT_YEAR}`,
      body: [`Fechas de fin de plazo de cada trimestre, ya trasladadas al siguiente día hábil, sacadas del calendario de nuestro motor fiscal. No incluyen festivos autonómicos ni locales. Si domicilias el pago, el plazo para presentar con domiciliación termina antes y lo fija cada año la Agencia Tributaria en su calendario: en 2026 fue el 15 de abril, julio y octubre, y en enero (cuarto trimestre de 2025) el 27 para el 303 y el 130 y el 15 para el 111 y el 115. Las fechas de domiciliación de ${NEXT_YEAR} se confirman cuando la Agencia publica su calendario.`],
      table: {
        caption: `Fin de plazo de las declaraciones trimestrales de autónomos en ${NEXT_YEAR}`,
        head: [`Trimestre`, `Último día`, `Modelos`],
        rows: QUARTER_ROWS,
        dataset: { name: `Plazos trimestrales de autónomos ${NEXT_YEAR}`, description: `Fin de plazo de los modelos 303, 130, 111 y 115 por trimestre, según el calendario fiscal del motor de Asesoría Fiscal Digital.` },
      },
    },
    {
      heading: `Cómo preparar el trimestre sin errores`,
      body: [`Un orden que evita la mayoría de los errores:`],
      steps: [
        `Cierra el trimestre en tus libros: todas las facturas emitidas y recibidas, con su fecha de devengo, no la de cobro.`,
        `Calcula el IVA: repercutido menos deducible. Compruébalo en el simulador del [modelo 303](/modelos/modelo-303/).`,
        `Calcula el IRPF acumulado desde enero y resta retenciones y pagos anteriores en el [modelo 130](/modelos/modelo-130/).`,
        `Si has pagado nóminas, facturas de profesionales con retención o el alquiler de un local, prepara el 111 y el 115.`,
        `Presenta en la Sede electrónica de la Agencia Tributaria con certificado, DNI electrónico o Cl@ve, y guarda el justificante.`,
        `Aparta el dinero del siguiente trimestre desde ya: [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/) te dice cuánto.`,
      ],
    },
    {
      heading: `Trimestral sin facturar y recargos por presentar tarde`,
      body: [
        `El 303 se presenta aunque no hayas tenido operaciones en el trimestre (art. 71.1 del Reglamento del IVA), y el 130 también, aunque salga cero o negativo. No presentar es peor que presentar a cero.`,
        `Si presentas tarde sin que Hacienda te lo haya pedido, pagas un recargo del 1 % más otro 1 % por cada mes completo de retraso; pasados doce meses, el 15 % más intereses de demora (art. 27 de la Ley General Tributaria). Si la declaración sale a cero o a devolver, no hay recargo, pero presentarla tarde puede costar una multa fija (art. 198 de la Ley General Tributaria). Si te llega un requerimiento antes, ya puede haber sanción.`,
      ],
    },
  ],
  faq: [
    { q: `¿Qué declaraciones trimestrales presenta un autónomo?`, a: `El modelo 303 de IVA y el 130 de IRPF (131 en módulos). Si retiene a trabajadores o profesionales, el 111; si alquila un local con retención, el 115.` },
    { q: `¿Hasta cuándo se presenta el trimestral?`, a: `Hasta el día 20 de abril, julio y octubre. El cuarto trimestre, hasta el 30 de enero el 303 y el 130, y hasta el 20 de enero el 111 y el 115. Si ese día es sábado, domingo o festivo nacional, el plazo pasa al siguiente día hábil.` },
    { q: `¿Tengo que presentar el trimestral si no he facturado nada?`, a: `Sí. El 303 se presenta aunque no haya operaciones (art. 71.1 del Reglamento del IVA) y el 130 aunque salga a cero. La excepción es quien no está obligado a presentarlos, por ejemplo quien solo hace operaciones exentas de IVA.` },
    { q: `¿Qué pasa si presento tarde la declaración trimestral?`, a: `Sin requerimiento previo, un recargo del 1 % más un 1 % por mes completo de retraso, y del 15 % con intereses pasados doce meses (art. 27 de la Ley General Tributaria). Si sale a cero o a devolver, no hay recargo, pero puede haber una multa fija (art. 198).` },
  ],
  sources: [SRC.RIVA, SRC.LIVA, SRC.RIRPF, SRC.LGT, SRC.AEAT_CAL, SRC.AEAT_DOMI],
  links: [
    { href: `/modelos/modelo-390/`, label: `Modelo 390: resumen anual del IVA` },
    { href: `/calendario-fiscal/`, label: `Calendario fiscal con todos los plazos` },
    { href: `/blog/declaraciones-enero-cuarto-trimestre/`, label: `Blog: declaraciones de enero del cuarto trimestre` },
    { href: `/modelos/`, label: `Modelos de Hacienda para autónomos` },
    { href: `/autonomos/irpf/`, label: `IRPF de autónomos` },
    { href: `/autonomos/impuestos/`, label: `Qué impuestos paga un autónomo` },
    { href: `/glosario/devengo/`, label: `Qué es el devengo` },
  ],
  related: [`modelo-303`, `modelo-130`, `cuanto-reservar-para-hacienda`, `calculadora-iva`],
  serviceId: `trimestrales`,
};

/* ------------------------------------------------------------------ */
/* Pasar de autónomo a sociedad limitada                                */
/* ------------------------------------------------------------------ */

const SL_EXAMPLES = [40000, 60000, 80000, 100000].map((profit) => ({
  profit,
  r: compareAutonomoVsSl({ fiscalYear: YEAR, region: `otra`, annualProfit: profit, companyType: `micro` }).result,
}));
/** Coste anual extra de la SL que usa el comparador del motor por defecto. */
const SL_EXTRA_COSTS = AutonomoVsSlInputSchema.shape.extraCompanyCosts.parse(undefined);
/** Primer beneficio de los ejemplos con el que la SL deja más neto al titular. */
const SL_BREAKEVEN = SL_EXAMPLES.find((x) => x.r.sociedad.netToOwner > x.r.autonomo.netToOwner);

const SL: GuideDef = {
  slug: `autonomos/pasar-a-sociedad-limitada`,
  title: `Pasar de autónomo a SL`,
  h1: `Pasar de autónomo a sociedad limitada: cuándo y cómo`,
  metaTitle: `Pasar de autónomo a SL: pasos para crearla y qué cambia`,
  metaDescription: `Cómo pasar de autónomo a sociedad limitada: denominación, capital, notaría, Registro Mercantil y NIF, qué cambia en impuestos y cuándo conviene.`,
  lead: `Pasar de autónomo a sociedad limitada suele compensar cuando el beneficio es alto, porque el Impuesto sobre Sociedades tiene un tipo fijo y el IRPF sube por tramos; con beneficios bajos, los costes de la SL se comen el ahorro. Crearla lleva unos pasos fijos (denominación, capital, notaría, Registro Mercantil y NIF) y, desde la Ley 18/2022, el capital mínimo es de 1 €.`,
  publishedAt: UPDATED,
  updatedAt: MODIFIED,
  consultedAt: UPDATED,
  parent: PARENT,
  sections: [
    {
      heading: `Cifras de ejemplo: neto como autónomo y con SL`,
      body: [
        `Comparación hecha con nuestro motor fiscal para ${YEAR}: microempresa, todo el beneficio repartido entre sueldo de administrador y dividendos con el reparto que más deja al socio, ${n(SL_EXTRA_COSTS)} € al año de costes extra de la sociedad, sin hijos y con la escala autonómica supletoria. Tu caso puede ser distinto: cámbialo en [autónomo o sociedad limitada](/autonomo-o-sociedad-limitada/).`,
        `Un detalle importante: para la cuota del administrador el comparador suma al sueldo los dividendos repartidos, porque la Seguridad Social los computa en el socio con control efectivo (art. 308 de la Ley General de la Seguridad Social). El beneficio que dejas en la sociedad no cuenta hasta que lo repartes. Tómalo como orientación, no como decisión: confirma tu caso con un profesional.`,
      ],
      table: {
        caption: `Neto para el titular como autónomo y con una SL según el beneficio (${YEAR})`,
        head: [`Beneficio anual`, `Neto como autónomo`, `Neto con SL`, `Diferencia a favor de la SL`],
        rows: SL_EXAMPLES.map(({ profit, r }) => [`${n(profit)} €`, eur(r.autonomo.netToOwner), eur(r.sociedad.netToOwner), eur(r.sociedad.netToOwner - r.autonomo.netToOwner)]),
        dataset: { name: `Autónomo frente a sociedad limitada (${YEAR})`, description: `Neto anual para el titular como autónomo y como socio de una SL para varios beneficios, calculado con el motor fiscal de Asesoría Fiscal Digital.` },
      },
    },
    {
      heading: `Qué cambia en impuestos al pasar a SL`,
      body: [
        `La SL paga el Impuesto sobre Sociedades por su beneficio. En ${YEAR}, una microempresa (cifra de negocios inferior a ${n(CORP.microThreshold)} €) tributa al ${pct(CORP.micro.firstRate)} % los primeros ${n(CORP.micro.firstTranche)} € de base y al ${pct(CORP.micro.restRate)} % el resto; una entidad de nueva creación, al ${pct(CORP.newEntity)} % en el primer periodo con base positiva y el siguiente; el tipo general es el ${pct(CORP.general)} % (art. 29 de la Ley del Impuesto sobre Sociedades y su régimen transitorio).`,
        `Tú pasas a ser [autónomo societario](/autonomos/autonomo-societario/) si controlas la sociedad y trabajas en ella, con una base mínima de cotización de ${n(CORP_MIN)} €. Tu sueldo tributa en tu IRPF y los dividendos, en la base del ahorro. Además, la SL tiene costes que como autónomo no tenías: contabilidad completa, cuentas anuales en el Registro Mercantil y el Impuesto sobre Sociedades cada año.`,
      ],
    },
    {
      heading: `Cómo crear una SL paso a paso`,
      body: [`Es el orden habitual. También puede hacerse en línea a través del sistema CIRCE con el Documento Único Electrónico.`],
      steps: [
        `Pide la certificación negativa de denominación al Registro Mercantil Central: acredita que el nombre no está cogido.`,
        `Aporta el capital. Desde la Ley 18/2022 el mínimo es de 1 € (art. 4 de la Ley de Sociedades de Capital), pero mientras no llegue a 3.000 € la sociedad destina al menos el 20 % del beneficio a reserva legal y, si se liquida sin bienes suficientes, los socios responden de la diferencia hasta esa cifra.`,
        `Redacta los estatutos y firma la escritura de constitución ante notario.`,
        `Solicita el NIF provisional de la sociedad a la Agencia Tributaria.`,
        `Inscribe la sociedad en el Registro Mercantil de su domicilio y comunica la inscripción a la Agencia Tributaria para obtener el NIF definitivo.`,
        `Da de alta a la sociedad en el censo con el modelo 036 (actividad, IVA, retenciones) y date de alta como administrador en el RETA si te corresponde.`,
        `Cierra o modifica tu actividad como persona física con el [modelo 036](/modelos/modelo-036/) en el plazo de un mes. Desde la constitución, factura la sociedad.`,
      ],
    },
    {
      heading: `Qué pasa con tus clientes, bienes y facturas al crear la SL`,
      body: [
        `Los clientes, los contratos y los bienes de tu actividad no pasan solos a la SL. Si aportas bienes (un local, un vehículo, maquinaria), esa aportación tiene efectos en el IVA y en tu IRPF; conviene valorarlos antes de firmar. Las facturas que emitiste como autónomo siguen siendo tuyas: su IVA y su IRPF van en tus declaraciones, no en las de la sociedad, aunque las cobres después.`,
        `Si dejas de ejercer como persona física, cierra con la [baja de autónomo](/baja-autonomo/) en Hacienda. En la Seguridad Social, si pasas a ser autónomo societario, sigues en el RETA con las reglas de cotización de los societarios.`,
      ],
    },
  ],
  faq: [
    { q: `¿A partir de cuánto compensa pasar de autónomo a SL?`, a: `Depende del beneficio, de cuánto necesites sacar de la sociedad y de tus costes. ${SL_BREAKEVEN ? `En nuestros ejemplos de ${YEAR}, la SL ya deja más neto con ${n(SL_BREAKEVEN.profit)} € de beneficio.` : `En nuestros ejemplos de ${YEAR}, hasta ${n(SL_EXAMPLES[SL_EXAMPLES.length - 1]!.profit)} € de beneficio la SL no deja más neto.`} Calcula tu caso en el comparador autónomo o sociedad limitada.` },
    { q: `¿Cuánto capital necesito para crear una SL?`, a: `Desde 1 € (art. 4 de la Ley de Sociedades de Capital, tras la Ley 18/2022). Mientras el capital no llegue a 3.000 €, hay que dotar una reserva legal con al menos el 20 % del beneficio.` },
    { q: `¿Cuánto se tarda en crear una SL?`, a: `Depende sobre todo de la notaría y del Registro Mercantil. Por la vía telemática del CIRCE, con estatutos tipo, es más rápido que con estatutos a medida.` },
    { q: `¿Tengo que seguir pagando cuota de autónomos con una SL?`, a: `Sí, si controlas la sociedad y trabajas para ella o la administras: pasas a ser autónomo societario, con una base mínima de ${n(CORP_MIN)} € al mes.` },
  ],
  sources: [SRC.LSC, SRC.L18_2022, SRC.LIS, SRC.LGSS, SRC.RGAT, SRC.LIRPF],
  links: [
    { href: `/decisiones-autonomo-2027/`, label: `Decisiones fiscales de 2027` },
    { href: `/autonomos/autonomo-societario/`, label: `Autónomo societario: cuota y base mínima` },
    { href: `/modelos/modelo-036/`, label: `Modelo 036: alta, modificación y baja censal` },
    { href: `/baja-autonomo/`, label: `Cómo darse de baja como autónomo` },
    { href: `/autonomos/irpf/`, label: `IRPF de autónomos` },
  ],
  related: [`autonomo-o-sociedad-limitada`, `calculadora-autonomos`, `cuota-autonomos`],
  serviceId: `constitucion-sl`,
};

/* ------------------------------------------------------------------ */
/* Factura electrónica obligatoria y VeriFactu                          */
/* ------------------------------------------------------------------ */

const FACTURA_E: GuideDef = {
  slug: `factura-electronica-obligatoria`,
  title: `Factura electrónica obligatoria`,
  h1: `Factura electrónica obligatoria y VeriFactu para autónomos`,
  metaTitle: `Factura electrónica obligatoria y VeriFactu: fechas`,
  metaDescription: `Cuándo será obligatoria la factura electrónica entre empresas y autónomos, qué es VeriFactu, plazos del RD 238/2026 y el RDL 43/2026 y qué hacer hoy.`,
  lead: `Hoy un autónomo no está obligado a enviar facturas electrónicas a otras empresas. La obligación llega con el Real Decreto 238/2026: según la Agencia Tributaria, desde el 6 de octubre de 2027 para quien factura más de 8 millones de euros y desde el 6 de octubre de 2028 para el resto, que es donde están casi todos los autónomos. VeriFactu es otra cosa: los requisitos del programa con el que facturas, que tras el Real Decreto-ley 43/2026 deben cumplirse antes del 6 de octubre de 2028.`,
  publishedAt: UPDATED,
  updatedAt: MODIFIED,
  consultedAt: UPDATED,
  parent: PARENT,
  sections: [
    {
      heading: `Factura electrónica y VeriFactu: diferencias`,
      body: [`Se mezclan a menudo, pero no son lo mismo:`],
      table: {
        caption: `Factura electrónica entre empresas y VeriFactu`,
        head: [`Aspecto`, `Factura electrónica obligatoria`, `VeriFactu (sistemas de facturación)`],
        rows: [
          [`Qué exige`, `Emitir, enviar y recibir las facturas a otras empresas y profesionales en formato electrónico estructurado`, `Que el programa con el que facturas genere un registro de cada factura que no se pueda alterar, con código QR`],
          [`Norma`, `Ley 18/2022 (art. 12) y Real Decreto 238/2026`, `Real Decreto 1007/2023`],
          [`A quién`, `Empresarios y profesionales, también personas físicas, en sus facturas a otros empresarios con sede en España`, `Empresarios y profesionales que facturan con un sistema informático`],
          [`Desde cuándo`, `6 de octubre de 2027 (más de 8 millones de volumen de operaciones) y 6 de octubre de 2028 (resto), 12 y 24 meses después de la Orden HAC/1028/2026`, `Antes del 6 de octubre de 2028, según la Agencia Tributaria tras el Real Decreto-ley 43/2026`],
        ],
      },
    },
    {
      heading: `Factura electrónica entre empresas: cuándo te toca`,
      body: [
        `El Real Decreto 238/2026, de 25 de marzo, desarrolla la obligación de la Ley 18/2022. Se aplica a las facturas entre empresarios y profesionales cuando el destinatario tiene en España la sede de su actividad, un establecimiento permanente o su domicilio. Los plazos se cuentan desde la entrada en vigor de la orden ministerial que desarrolla la solución pública de facturación electrónica, la Orden HAC/1028/2026, en vigor desde el 6 de octubre de 2026 según la Agencia Tributaria: doce meses después (6 de octubre de 2027) para quien superó 8 millones de euros de volumen de operaciones el año anterior y veinticuatro meses después (6 de octubre de 2028) para el resto de empresarios y profesionales.`,
        `Con la Administración ya existe la factura electrónica (Ley 25/2013, a través de FACe). Están obligadas las sociedades y otras entidades que enumera su art. 4; un autónomo persona física puede usarla de forma voluntaria.`,
        `Las facturas a particulares no entran en esta obligación.`,
      ],
    },
    {
      heading: `VeriFactu: qué es y qué cambia`,
      body: [
        `El Reglamento de los sistemas informáticos de facturación (Real Decreto 1007/2023) obliga a que el programa con el que emites facturas registre cada una de forma íntegra, inalterable y trazable, e imprima un código QR en la factura. En la modalidad VERI*FACTU, el programa envía además cada registro a la Agencia Tributaria en el momento.`,
        `El Real Decreto-ley 43/2026 retrasó la fecha de adaptación para hacerla coincidir con el último plazo de la factura electrónica del Real Decreto 238/2026. La Agencia Tributaria indica en su nota de noviembre de 2026 que los usuarios deben tener sus sistemas adaptados antes del 6 de octubre de 2028. Hasta entonces, puedes seguir facturando como ahora.`,
        `Si emites pocas facturas, la Agencia Tributaria ofrece una aplicación gratuita VERI*FACTU con la que se accede con certificado, DNI electrónico o Cl@ve.`,
      ],
    },
    {
      heading: `Qué debe hacer un autónomo hoy con la facturación`,
      steps: [
        `Sigue facturando con los requisitos de siempre del Reglamento de facturación: numeración correlativa, datos completos, IVA y, si eres profesional, la [retención](/glosario/retencion/). Lo compruebas en la [calculadora de factura con IVA e IRPF](/calculadora-factura/).`,
        `Si cambias de programa de facturación, pregunta si ya está adaptado a VeriFactu y si podrá emitir factura electrónica estructurada.`,
        `Guarda tus facturas y lleva tus libros al día: es lo que te pedirán en cualquier comprobación.`,
      ],
      body: [`Sin prisas, pero sin dejarlo para el último mes:`],
    },
  ],
  faq: [
    { q: `¿Es obligatoria la factura electrónica para autónomos?`, a: `Todavía no. Para la mayoría de autónomos será obligatoria desde el 6 de octubre de 2028, veinticuatro meses después de la entrada en vigor de la Orden HAC/1028/2026 que desarrolla el Real Decreto 238/2026; desde el 6 de octubre de 2027 si superas 8 millones de volumen de operaciones.` },
    { q: `¿Cuándo es obligatorio VeriFactu para autónomos?`, a: `Según la Agencia Tributaria, tras el Real Decreto-ley 43/2026, los sistemas de facturación deben estar adaptados antes del 6 de octubre de 2028. Los plazos anteriores de 2027 quedaron sin efecto.` },
    { q: `¿Tengo que hacer factura electrónica a un particular?`, a: `No. La obligación del Real Decreto 238/2026 se refiere a facturas entre empresarios y profesionales.` },
    { q: `¿Vuestra app emite facturas VeriFactu?`, a: `No. Nuestra app registra las facturas que emites y recibes para calcular tus impuestos y tus libros; no es un programa de facturación.` },
  ],
  sources: [SRC.L18_2022, SRC.RD238, SRC.AEAT_ORDEN, SRC.RD1007, SRC.RDL43, SRC.AEAT_SIF, SRC.AEAT_VERIFACTU_APP, SRC.L25_2013],
  links: [
    { href: `/blog/verifactu-2027/`, label: `Blog: VeriFactu en 2027, qué plazos te afectan` },
    { href: `/glosario/factura-rectificativa/`, label: `Factura rectificativa` },
    { href: `/glosario/factura-proforma/`, label: `Factura proforma` },
    { href: `/glosario/libros-contables-obligatorios/`, label: `Libros contables obligatorios` },
    { href: `/autonomos/declaracion-trimestral/`, label: `Declaración trimestral de autónomos` },
  ],
  related: [`calculadora-factura`, `calculadora-iva`, `modelo-303`],
  serviceId: `trimestrales`,
};

/* ------------------------------------------------------------------ */
/* Gestoría online para autónomos                                       */
/* ------------------------------------------------------------------ */

const PAID = PLANS.filter((p) => p.monthly > 0);
const ADVISOR = PLANS.find((p) => p.id === `profesional`)!;

const GESTORIA: GuideDef = {
  slug: `gestoria-autonomos`,
  parent: PARENT,
  title: `Gestoría online para autónomos`,
  h1: `Gestoría online para autónomos: qué incluye y cuánto cuesta`,
  metaTitle: `Gestoría online para autónomos: qué incluye y cuánto cuesta`,
  metaDescription: `Cuánto cuesta un gestor para autónomos en 2026 según los precios publicados, qué debe incluir, qué preguntar antes de contratar y cuándo puedes hacerlo tú.`,
  lead: `Una gestoría online para autónomos que presenta los trimestrales y la renta cuesta entre 30 y 50 € al mes más IVA, según los precios publicados por las principales gestorías online que revisamos el 30 de noviembre de 2026, y muchas cobran la renta aparte o piden permanencia. Por encima de esa cifra pagas un gestor personal o contabilidad completa. Si tu caso es sencillo, también puedes presentar tú los impuestos con ayuda.`,
  publishedAt: UPDATED,
  updatedAt: MODIFIED,
  consultedAt: UPDATED,
  sections: [
    {
      heading: `Cuánto cuesta un gestor para autónomos`,
      body: [`Rangos de precios publicados por gestorías y programas online en España, consultados el 30/11/2026, en euros al mes sin IVA:`],
      table: {
        caption: `Precios de mercado de la gestión fiscal de un autónomo (30/11/2026, sin IVA)`,
        head: [`Opción`, `Qué incluye normalmente`, `Precio al mes`],
        rows: [
          [`Hacerlo tú`, `Presentas tú en la Sede de la Agencia Tributaria`, `0 €`],
          [`Programa sin presentación`, `Facturas, gastos y cálculo; los impuestos los presentas tú`, `De 5 a 30 €`],
          [`Gestoría online completa`, `Trimestrales presentados por un gestor; la renta, a menudo aparte`, `De 30 a 50 €`],
          [`Gestor personal o contabilidad completa`, `Gestor asignado, llamadas, requerimientos, más volumen`, `Más de 50 €`],
        ],
      },
    },
    {
      heading: `Qué preguntar antes de contratar`,
      bullets: [
        `¿Está incluida la declaración de la renta o se paga aparte?`,
        `¿Presentan ellos los modelos o solo te los preparan?`,
        `¿Hay permanencia o compromiso anual? ¿Qué pasa si te das de baja a mitad de año?`,
        `¿Quién presenta en tu nombre y con qué autorización? Para presentar por ti necesitan tu apoderamiento en la Agencia Tributaria (representación, art. 46 de la Ley General Tributaria) o ser colaborador social (art. 92 de la misma ley), que presenta en tu nombre con la representación que la Agencia puede pedirle que acredite (art. 46.4).`,
        `¿Cuántas facturas al trimestre entran en el precio y cuántas actividades?`,
        `¿Qué pasa si hay un error suyo y llega un recargo o una sanción?`,
      ],
      body: [`Las diferencias de precio casi siempre están en la letra pequeña:`],
    },
    {
      heading: `Qué ofrecemos nosotros`,
      body: [
        `Las calculadoras y el calendario son gratis y sin registro. Los planes de pago${PRICING_APPROVED ? `` : ` propuestos`} son ${listEs(PAID.map((p) => `${p.name} (${p.fromPrice ? `desde ` : ``}${eur(p.monthly)} al mes)`))}${PRICING_APPROVED ? `` : `, pendientes de validar: todavía no aceptamos pagos`}; los detalles y lo que está disponible hoy están en la página de precios. En los planes ${PAID.filter((p) => !p.fromPrice).map((p) => p.name).join(` y `)} presentas tú, con las cifras del 303 y el 130 ya calculadas a partir de tus facturas.`,
        `El plan ${ADVISOR.name} añade un profesional que revisa y presenta tus trimestrales con tu autorización; se contratará después de hablar con nosotros y firmar la hoja de encargo, cuando abramos la contratación. Los servicios sueltos (alta, renta, requerimientos) están en [servicios](/servicios/).`,
      ],
    },
    {
      heading: `¿Necesito gestor? Cuándo puedes presentar tú los impuestos`,
      body: [
        `Si tienes una sola actividad, pocas facturas, sin empleados ni local alquilado, presentar el 303 y el 130 tú mismo es asumible: los modelos son gratuitos y la Agencia Tributaria tiene formularios en línea. Necesitas certificado, DNI electrónico o Cl@ve. Los plazos y los modelos están en la [declaración trimestral de autónomos](/autonomos/declaracion-trimestral/).`,
        `Merece la pena un gestor cuando hay varias actividades, empleados, inversiones, operaciones con el extranjero, un requerimiento de Hacienda o la duda de si te conviene una sociedad.`,
      ],
    },
  ],
  faq: [
    { q: `¿Cuánto cobra un gestor a un autónomo?`, a: `Una gestoría online con presentación de trimestrales cuesta entre 30 y 50 € al mes más IVA según los precios publicados el 30/11/2026, y muchas cobran la renta aparte. Los programas sin presentación cuestan entre 5 y 30 € al mes.` },
    { q: `¿Es obligatorio tener gestor siendo autónomo?`, a: `No. Puedes presentar tus impuestos tú en la Sede electrónica de la Agencia Tributaria. El gestor es un servicio, no una obligación.` },
    { q: `¿Qué necesita un gestor para presentar mis impuestos?`, a: `Tu autorización: un apoderamiento en el registro de la Agencia Tributaria, o que sea colaborador social (art. 92 de la Ley General Tributaria) y presente en tu nombre con tu representación (art. 46.4).` },
    { q: `¿El gestor es un gasto deducible?`, a: `Sí, si es por tu actividad: los honorarios de la gestoría son un servicio profesional vinculado a ella.` },
  ],
  sources: [SRC.LGT, SRC.AEAT_COLAB, SRC.AEAT_COLAB_TIPOS, SRC.RIVA, SRC.RIRPF],
  links: [
    { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
    { href: `/cierre-de-ano-autonomos/`, label: `Lista de cierre del año, marcable` },
    { href: `/servicios/`, label: `Servicios fiscales y jurídicos` },
    { href: `/autonomos/declaracion-trimestral/`, label: `Declaración trimestral de autónomos` },
    { href: `/autonomos/impuestos/`, label: `Qué impuestos paga un autónomo` },
  ],
  related: [`calculadora-autonomos`, `modelo-303`, `modelo-130`],
  serviceId: `trimestrales`,
};

/* ------------------------------------------------------------------ */
/* Alta en el IAE                                                       */
/* ------------------------------------------------------------------ */

/** Fecha de las guías de la ronda P2 (alta IAE y pluriactividad) y de consulta de sus fuentes. */
const UPDATED_P2 = `2026-12-02`;

/**
 * Keyword «alta iae». No canibaliza: «darse de alta como autónomo» (los dos trámites, paso a paso) es
 * de /alta-autonomo/; «modelo 036» (casillas y plazos de cada declaración), de /modelos/modelo-036/;
 * la definición corta, de /glosario/epigrafe-iae/. Aquí: el lado de Hacienda, epígrafe y exención.
 */
const ALTA_IAE: GuideDef = {
  slug: `autonomos/alta-iae`,
  title: `Alta en el IAE`,
  h1: `Alta en el IAE: cómo darse de alta en Hacienda y elegir epígrafe`,
  metaTitle: `Alta en el IAE: epígrafe, modelo 036 y exención`,
  metaDescription: `Cómo darse de alta en el IAE siendo autónomo: alta censal con el modelo 036, cómo elegir el epígrafe, por qué no pagas el impuesto y en qué plazo.`,
  lead: `Para un autónomo, darse de alta en el IAE es darse de alta en el censo de Hacienda con el modelo 036 e indicar el epígrafe de su actividad. No paga el impuesto, porque las personas físicas están exentas, y tampoco presenta el modelo 840: el 036 hace las veces de alta en el IAE. Se presenta antes de empezar a trabajar. El alta en la Seguridad Social es un trámite aparte.`,
  publishedAt: UPDATED_P2,
  updatedAt: MODIFIED,
  consultedAt: UPDATED_P2,
  parent: PARENT,
  sections: [
    {
      heading: `Qué es el alta en el IAE`,
      body: [
        `El Impuesto sobre Actividades Económicas grava el mero ejercicio de una actividad empresarial, profesional o artística en España (art. 78 de la Ley Reguladora de las Haciendas Locales). Es un impuesto municipal, pero el censo de actividades, la llamada matrícula, lo gestiona la Agencia Tributaria (art. 91).`,
        `Quien no está exento presenta su alta en el IAE con el modelo 840. Las personas físicas sí lo están, así que su actividad queda declarada con el [modelo 036](/modelos/modelo-036/): la Agencia Tributaria indica que los exentos declaran con el 036 y no presentan el 840. Desde el 3 de febrero de 2025 ya no existe el modelo 037; todo se hace con el 036 (Orden HAC/1526/2024).`,
      ],
    },
    {
      heading: `Cómo elegir el epígrafe`,
      body: [
        `El [epígrafe del IAE](/glosario/epigrafe-iae/) es el código de tu actividad en las Tarifas del impuesto. Están ordenadas en tres secciones, y la sección importa más que el número concreto (regla 3.ª de la Instrucción del IAE):`,
      ],
      table: {
        caption: `Secciones de las Tarifas del IAE y qué suponen para un autónomo`,
        head: [`Sección`, `Qué actividades`, `Qué cambia`],
        rows: [
          [`1.ª`, `Empresariales: comercio, industria, hostelería, construcción y servicios`, `En general, sin retención de IRPF en tus facturas, con excepciones; algunas pueden tributar por módulos`],
          [`2.ª`, `Profesionales, siempre que las ejerza una persona física: abogados, arquitectos, economistas, psicólogos`, `Tus clientes empresa o autónomos te retienen el ${pct(WH)} %; el ${pct(WH_NEW)} % el año de inicio y los dos siguientes, si no ejerciste antes y se lo comunicas al pagador (art. 95.1 del Reglamento del IRPF)`],
          [`3.ª`, `Artísticas: músicos, actores, escritores, artistas plásticos`, `En general, retención como profesional (art. 95.2.a del Reglamento del IRPF); el ${pct(WH_NEW)} % si cumples los requisitos del art. 95.1.d`],
        ],
      },
    },
    {
      heading: `Qué epígrafe del IAE elegir si no aparece tu actividad o tienes varias`,
      body: [
        `Antes de presentar el 036, busca tu actividad en el buscador de actividades de la Agencia Tributaria, que además te dice qué obligaciones fiscales lleva asociadas. Si tu actividad no aparece en las Tarifas, se clasifica en el epígrafe de actividades «no clasificadas en otras partes» (n.c.o.p.) más parecido, y si no lo hay, en el de la actividad más parecida (regla 8.ª de la Instrucción).`,
        `Con carácter general, cada epígrafe faculta solo para la actividad que describe (regla 4.ª.1). Hay excepciones en la regla 4.ª.2: por ejemplo, quien tiene una actividad industrial puede vender al por menor sus propios productos. Si vas a ejercer dos actividades distintas, por ejemplo diseño gráfico y venta de láminas, declara las dos en el 036, cada una con su epígrafe. Equivocarse de sección tiene consecuencias: una actividad profesional dada de alta como empresarial lleva a facturar sin la [retención](/glosario/retencion/) que corresponde.`,
      ],
    },
    {
      heading: `Por qué un autónomo no paga el IAE`,
      body: [
        `El art. 82.1.c de la Ley Reguladora de las Haciendas Locales declara exentas a las personas físicas, residentes o no, sea cual sea su facturación. Para las sociedades la exención depende de que su importe neto de la cifra de negocios sea inferior a 1.000.000 €, y quien empieza una actividad está exento los dos primeros periodos impositivos (art. 82.1.b).`,
        `La exención no te libra de la declaración censal: el alta, los cambios y la baja de tu actividad se comunican igualmente con el 036. Si algún día constituyes una sociedad, mira [cómo pasar de autónomo a sociedad limitada](/autonomos/pasar-a-sociedad-limitada/).`,
      ],
    },
    {
      heading: `Plazos: antes de empezar y un mes para los cambios`,
      body: [`Los plazos de la declaración censal están en los arts. 9 a 11 del Reglamento general de gestión e inspección tributaria (Real Decreto 1065/2007):`],
      bullets: [
        `Alta: antes de iniciar la actividad.`,
        `Cambio de epígrafe, alta de una segunda actividad o cambio de domicilio: un mes desde el cambio, con una declaración de modificación del 036, salvo plazos especiales; por ejemplo, un nuevo sector diferenciado de actividad en el IVA se declara antes de empezar (art. 10.4.b del Real Decreto 1065/2007). Los plazos de cada caso están en la guía del [modelo 036](/modelos/modelo-036/).`,
        `Baja por cese de toda la actividad: un mes desde el cese. Los detalles están en [cómo darse de baja como autónomo](/baja-autonomo/).`,
      ],
    },
    {
      heading: `El alta en la Seguridad Social va aparte`,
      body: [
        `El 036 no te da de alta en el Régimen Especial de Trabajadores Autónomos (RETA). Esa alta se pide en Import@ss antes de empezar la actividad y nunca más de 60 días naturales antes de la fecha prevista de inicio (art. 32.3.1.º del Real Decreto 84/1996). En la misma solicitud eliges la [base de cotización](/autonomos/base-de-cotizacion/) y, si cumples los requisitos, pides la [tarifa plana](/tarifa-plana-autonomos/).`,
        `Los dos trámites, en orden, están en [cómo darse de alta como autónomo](/alta-autonomo/). Si además trabajas por cuenta ajena, cotizarás en los dos regímenes: lo explica la guía de [pluriactividad](/autonomos/pluriactividad/).`,
      ],
    },
  ],
  faq: [
    { q: `¿Cuánto cuesta darse de alta en el IAE?`, a: `Nada. El modelo 036 es gratuito y una persona física no paga el impuesto, porque está exenta (art. 82.1.c de la Ley Reguladora de las Haciendas Locales). Si te lo tramita un gestor, pagas sus honorarios.` },
    { q: `¿Tengo que presentar el modelo 840 siendo autónomo?`, a: `No. Según la Agencia Tributaria, quienes están exentos del IAE declaran su actividad con el modelo 036 y no presentan el 840. El 840 es para quien no está exento, como una sociedad que factura 1.000.000 € o más.` },
    { q: `¿Puedo darme de alta en varios epígrafes?`, a: `Sí. Con carácter general, cada epígrafe cubre solo la actividad que describe (regla 4.ª de la Instrucción del IAE), así que declaras en el 036 cada actividad que vayas a ejercer. La regla 4.ª.2 tiene excepciones, como la venta al por menor de los productos propios de una actividad industrial.` },
    { q: `¿Y si me equivoqué de epígrafe?`, a: `Presenta una declaración de modificación del 036 en el plazo de un mes. Revisa también tus facturas: el cambio de sección puede cambiar la retención que debían aplicar tus clientes.` },
    { q: `¿Darme de alta en Hacienda me hace autónomo en la Seguridad Social?`, a: `No automáticamente: son altas distintas. La Seguridad Social exige el alta en el RETA a quien ejerce una actividad por cuenta propia de forma habitual, personal y directa (art. 305.1 de la Ley General de la Seguridad Social). Si dudas de si tu actividad es habitual, consúltalo antes de empezar.` },
  ],
  sources: [SRC.TRLRHL, SRC.IAE_TARIFAS, SRC.AEAT_IAE, SRC.AEAT_IAE_CENSO, SRC.RGAT, SRC.HAC1526, SRC.RD84, SRC.LGSS_PLURI, SRC.RIRPF],
  links: [
    { href: `/tarifa-plana-autonomos/`, label: `Tarifa plana de autónomos` },
    { href: `/alta-autonomo/`, label: `Cómo darse de alta como autónomo` },
    { href: `/modelos/modelo-036/`, label: `Modelo 036: alta, modificación y baja censal` },
    { href: `/glosario/epigrafe-iae/`, label: `Qué es el epígrafe del IAE` },
    { href: `/autonomos/pluriactividad/`, label: `Pluriactividad: autónomo y asalariado a la vez` },
    { href: `/autonomos/irpf/`, label: `IRPF de autónomos` },
  ],
  related: [`calculadora-factura`, `cuota-autonomos`, `tarifa-plana-autonomos`],
  serviceId: `alta-autonomo`,
};

/* ------------------------------------------------------------------ */
/* Pluriactividad                                                       */
/* ------------------------------------------------------------------ */

const RETA_CC = RETA.rateBreakdown[`Contingencias comunes`]!;
/** Cuantía del reintegro (art. 18.8 de la Orden PJC/297/2026), desde el motor. */
const PLURI_THRESHOLD = RETA.pluriactividadRefundThreshold!;
const PLURI_EX = { fiscalYear: YEAR, retaCommonContributions: 4000, generalRegimeCommonContributions: 16000 } as const;
const PLURI_EX_R = calculatePluriactividadRefund(PLURI_EX).result;
const RG = P.generalRegime;

/**
 * Keyword «pluriactividad». La cuantía anual del reintegro y el ejemplo salen del motor
 * (`reta.pluriactividadRefundThreshold` y `calculatePluriactividadRefund`, motor 0.12.0).
 */
const PLURI: GuideDef = {
  slug: `autonomos/pluriactividad`,
  title: `Pluriactividad`,
  h1: `Pluriactividad: autónomo y asalariado a la vez`,
  metaTitle: `Pluriactividad de autónomos: cuota y devolución`,
  metaDescription: `Qué es la pluriactividad, cómo cotiza quien es autónomo y asalariado a la vez, cuándo te devuelve la Seguridad Social parte de la cuota y qué ayudas hay.`,
  lead: `Estás en pluriactividad cuando trabajas por cuenta ajena y, a la vez, como autónomo: cotizas en el Régimen General por tu nómina y en el RETA por tu actividad. La cuota de autónomos no baja por tener nómina, pero si lo que se cotiza por ti en los dos regímenes por contingencias comunes supera la cuantía fijada para ese año (${eur(PLURI_THRESHOLD)} en ${YEAR}), la Seguridad Social te devuelve de oficio la mitad del exceso, con un límite.`,
  publishedAt: UPDATED_P2,
  updatedAt: MODIFIED,
  consultedAt: UPDATED_P2,
  parent: PARENT,
  sections: [
    {
      heading: `Qué es la pluriactividad`,
      body: [
        `Es la situación de quien, por sus distintas actividades, tiene que estar de alta en dos o más regímenes de la Seguridad Social (art. 9.1.4.º del Reglamento general sobre cotización). El caso más frecuente es el de un asalariado que además factura como autónomo.`,
        `No es lo mismo que el pluriempleo, que es trabajar por cuenta ajena para dos o más empresas dentro del mismo régimen. Y si tienes dos actividades por cuenta propia, sigues con una sola alta en el RETA.`,
      ],
    },
    {
      heading: `Cuánto cotizas como autónomo si ya tienes nómina`,
      body: [
        `Tu cuota de autónomos se calcula como la de cualquier otro: un tramo según tus rendimientos netos de la actividad, una base dentro de ese tramo y el ${pct(RETA_RATE)} % sobre esa base en ${YEAR} (art. 308 de la Ley General de la Seguridad Social). Lo que ganas en tu nómina no cambia el tramo. La [base de cotización](/autonomos/base-de-cotizacion/) explica cómo elegirla y la [calculadora de la cuota de autónomos](/cuota-autonomos/) te dice cuánto pagas.`,
        `Hay un matiz que te favorece: en pluriactividad puedes elegir una base que tenga en cuenta lo que ya cotizas como asalariado, para ajustar tu cuota a la devolución que te correspondería (art. 44 del Reglamento general sobre cotización). Esa base es provisional y se regulariza al año siguiente, como la de cualquier autónomo.`,
        `El tope máximo de cotización es único dentro de un mismo régimen, pero no se reparte entre regímenes en la pluriactividad (art. 9.1.2.º del mismo reglamento). Por eso, con un buen sueldo y una actividad rentable, puedes acabar cotizando de más. Para eso está la devolución.`,
      ],
    },
    {
      heading: `La devolución por exceso de cotización`,
      body: [
        `Si estás en pluriactividad por trabajar por cuenta ajena, tienes derecho a que te devuelvan el 50 % de lo que tus cotizaciones por contingencias comunes superen la cuantía que se fija cada año, con el límite del 50 % de las cuotas por contingencias comunes que pagaste en el RETA (art. 313 de la Ley General de la Seguridad Social y art. 48 del Reglamento general sobre cotización). Se calcula así:`,
      ],
      steps: [
        `Se suma lo que se cotizó por ti por contingencias comunes en el año: en el RETA, el ${pct(RETA_CC)} % de tu base; en tu nómina, la parte de la empresa (${pct(RG.employer.commonContingencies)} %) y la tuya (${pct(RG.employee.commonContingencies)} %). Se computan las cotizaciones por contingencias comunes (art. 313 de la Ley General de la Seguridad Social).`,
        `A esa suma se le resta la cuantía del año: ${eur(PLURI_THRESHOLD)} en ${YEAR}.`,
        `Te devuelven la mitad de la diferencia.`,
        `La devolución no puede superar la mitad de lo que pagaste en el RETA por contingencias comunes.`,
      ],
    },
    {
      heading: `Cuándo y cómo te la devuelven`,
      body: [
        `No tienes que pedirla. La Tesorería General de la Seguridad Social la abona de oficio en un plazo máximo de cuatro meses desde la regularización anual de tu cotización, salvo que haya particularidades en tu cotización o necesite datos tuyos; en ese caso, más tarde (art. 313 de la Ley General de la Seguridad Social). La regularización se hace cuando la Agencia Tributaria comunica tus rendimientos reales del año.`,
        `La cuantía se actualiza cada año. La de ${YEAR} es de ${eur(PLURI_THRESHOLD)} (art. 18.8 de la Orden PJC/297/2026, consultada en el BOE el ${formatDate(UPDATED_P2)}).`,
        `Un ejemplo calculado con nuestro motor fiscal: si en ${YEAR} ingresaste ${eur(PLURI_EX.retaCommonContributions)} en el RETA por contingencias comunes y por tu nómina se cotizaron ${eur(PLURI_EX.generalRegimeCommonContributions)} por ese concepto (empresa y trabajador), el total es de ${eur(PLURI_EX_R.totalCommonContributions)}, el exceso de ${eur(PLURI_EX_R.excess)} y te devolverían ${eur(PLURI_EX_R.refund)}, la mitad del exceso, porque no llega al tope de ${eur(PLURI_EX_R.cap)}. La cifra definitiva la calcula la Seguridad Social; tus cotizaciones del año las puedes consultar en Import@ss.`,
      ],
    },
    {
      heading: `Bonificaciones en pluriactividad`,
      body: [
        `Desde 2023 la ley no prevé una rebaja general de la cuota por estar en pluriactividad: el art. 313 de la Ley General de la Seguridad Social solo regula la devolución. Sí puedes tener estas ayudas:`,
      ],
      bullets: [
        `La [tarifa plana de autónomos](/tarifa-plana-autonomos/), con los requisitos del art. 38 ter de la Ley 20/2007. Ojo: según la guía de trabajo autónomo de la Seguridad Social, si estás de alta en varios regímenes «tendrás que elegir entre los beneficios de la tarifa plana o aquellos que se otorgan en caso de pluriactividad», y los periodos con tarifa plana no se regularizan. Compara antes cuál te compensa.`,
        `Si tienes el control de una empresa emergente acogida a la Ley 28/2022 y trabajas a la vez por cuenta ajena para otro empleador, una bonificación del 100 % de la cuota correspondiente a la base mínima durante los tres primeros años, mientras dure la pluriactividad (art. 38 quinquies de la Ley 20/2007).`,
      ],
    },
    {
      heading: `Otras consecuencias de la pluriactividad`,
      body: [
        `En el IRPF, tu nómina y tu actividad se declaran juntas en la renta, que estás obligado a presentar por haber estado de alta en el RETA (art. 96.2 de la Ley del IRPF). La actividad tributa como cualquier otra: lo explica la guía del [IRPF de autónomos](/autonomos/irpf/).`,
        `Si cierras tu actividad y pides el cese de actividad, la prestación es compatible con tu sueldo siempre que la suma de la retribución media de los últimos cuatro meses y la prestación no llegue al salario mínimo interprofesional (art. 342.3 de la Ley General de la Seguridad Social).`,
        `Para empezar la actividad tienes que darte de alta en Hacienda y en el RETA igual que cualquier autónomo: el lado de Hacienda está en [alta en el IAE](/autonomos/alta-iae/).`,
      ],
    },
  ],
  faq: [
    { q: `¿Pago menos cuota de autónomos si también trabajo por cuenta ajena?`, a: `No de entrada. Tu cuota depende de tus rendimientos como autónomo. Lo que tienes es el derecho a que te devuelvan parte de lo cotizado si la suma de los dos regímenes supera la cuantía anual, y la posibilidad de elegir una base que lo tenga en cuenta (art. 44 del Reglamento general sobre cotización).` },
    { q: `¿Tengo que pedir la devolución de cuotas por pluriactividad?`, a: `No. La Seguridad Social la hace de oficio en un plazo máximo de cuatro meses desde la regularización anual, salvo que necesite datos tuyos (art. 313 de la Ley General de la Seguridad Social).` },
    { q: `¿Cuánto me devuelven?`, a: `La mitad de lo que tus cotizaciones por contingencias comunes en los dos regímenes superen la cuantía del año, con el límite de la mitad de lo que pagaste en el RETA por contingencias comunes. En ${YEAR} la cuantía es de ${eur(PLURI_THRESHOLD)} (art. 18.8 de la Orden PJC/297/2026).` },
    { q: `¿Puedo tener tarifa plana si soy asalariado?`, a: `Depende: hay que elegir entre ambos beneficios. La guía de trabajo autónomo de la Seguridad Social indica que, si estás de alta en varios regímenes, «tendrás que elegir entre los beneficios de la tarifa plana o aquellos que se otorgan en caso de pluriactividad», y los periodos con tarifa plana quedan fuera de la regularización. Comprueba cuál te compensa; los requisitos de la tarifa plana están en el art. 38 ter de la Ley 20/2007.` },
    { q: `¿Qué diferencia hay entre pluriactividad y pluriempleo?`, a: `En el pluriempleo trabajas por cuenta ajena para varias empresas, todas en el mismo régimen. En la pluriactividad cotizas en dos regímenes distintos, normalmente el General y el de autónomos (art. 9.1.4.º del Reglamento general sobre cotización).` },
  ],
  sources: [SRC.LGSS_PLURI, SRC.RD2064_PLURI, SRC.ORDEN_COT, SRC.RDL13, SRC.LETA, SRC.L28_2022, SRC.LIRPF, SRC.SS_GUIA, SRC.SS_REGULARIZACION],
  links: [
    { href: `/blog/regularizacion-cuota-autonomos/`, label: `Blog: regularización de la cuota de autónomos` },
    { href: `/autonomos/base-de-cotizacion/`, label: `Base de cotización de autónomos` },
    { href: `/tarifa-plana-autonomos/`, label: `Tarifa plana de autónomos` },
    { href: `/alta-autonomo/`, label: `Cómo darse de alta como autónomo` },
    { href: `/autonomos/alta-iae/`, label: `Alta en el IAE y epígrafe` },
    { href: `/autonomos/irpf/`, label: `IRPF de autónomos` },
  ],
  related: [`cuota-autonomos`, `tarifa-plana-autonomos`, `calculadora-autonomos`],
  serviceId: `alta-autonomo`,
};

export const SEO_GUIDES: GuideDef[] = [IRPF, TRIMESTRAL, BASE, SOCIETARIO, SL, FACTURA_E, GESTORIA, ALTA_IAE, PLURI];
