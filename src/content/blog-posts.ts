/**
 * Entradas del blog (temporada diciembre 2026 – enero 2027). Fuentes oficiales consultadas el 02/12/2026.
 * Cifras y plazos: del motor fiscal (`@cuadra/tax-engine`): parámetros de 2026, calendario (`periodDeadlines`),
 * regularización del RETA (`calculateRetaRegularization`) y reglas del RDL 43/2026 (`RDL_43_2026`).
 * Lo que no está publicado en el BOE se dice como tal. Palabras clave: DinoRANK (ES/es), 02/12/2026.
 */
import { RDL_43_2026, calculateModelo130, calculateRetaRegularization, getParams, periodDeadlines, quarterDueDate } from "@cuadra/tax-engine";
import { formatDate } from "@/lib/format";
import type { BlogPost } from "./blog";

const DAY = `2026-12-02`;
const P = getParams(2026);
const BASE_RULES = getParams(2025).irpf;
const RATE_130 = P.modelo130.rate;
const RETA_RATE = P.reta.totalRate;
const HARD_RATE = P.irpf.edsHardToJustifyRate;
const HARD_CAP = P.irpf.edsHardToJustifyCap;
const M347 = P.modelo347;
const R43 = RDL_43_2026;

/** Número en formato español con separador de miles siempre. */
function n(v: number): string {
  return new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v);
}
function eur(v: number): string {
  return `${new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} €`;
}
const pct = (v: number) => new Intl.NumberFormat(`es-ES`, { maximumFractionDigits: 2 }).format(v);

/* ------------------------------------------------------------------ */
/* Plazos de enero y febrero de 2027 (motor: periodDeadlines)           */
/* ------------------------------------------------------------------ */

/** Declaraciones del ejercicio 2026 que vencen entre enero y el 1 de marzo de 2027 (el 347), ya trasladadas al siguiente día hábil. */
export const WINTER_DEADLINES = periodDeadlines(2026, { year: 2026, vat: true, employees: true, rentsPremises: true, operations3005: true }).filter(
  (d) => d.date >= `2027-01-01` && d.date < `2027-03-02` && d.model !== `100`,
);
const due = (model: string) => {
  const d = WINTER_DEADLINES.find((x) => x.model === model);
  if (!d) throw new Error(`Plazo del modelo ${model} no encontrado en el calendario del motor`);
  return formatDate(d.date);
};
const WINTER_ROWS = WINTER_DEADLINES.map((d) => [`Modelo ${d.model}`, d.title, d.period, formatDate(d.date)]);
const WINTER_LAST = formatDate(WINTER_DEADLINES.reduce((a, d) => (d.date > a ? d.date : a), WINTER_DEADLINES[0]!.date));
const WINTER_MODELS = WINTER_DEADLINES.map((d) => d.model).join(`, `);
const dueIso = (model: string) => WINTER_DEADLINES.find((x) => x.model === model)!.date;
/** Días entre el plazo de las retenciones (111) y el del IVA (303), según el motor. */
const DAYS_111_BEFORE_303 = Math.round((Date.parse(dueIso(`303`)) - Date.parse(dueIso(`111`))) / 86_400_000);

/* ------------------------------------------------------------------ */
/* Regularización del RETA: ejemplo calculado con el motor              */
/* ------------------------------------------------------------------ */

const LOW_BRACKET = P.reta.brackets[2]!;
const REG_PROFIT = 28000;
const REG = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: LOW_BRACKET.baseMin, incomeToDate: REG_PROFIT + 5000, expensesToDate: 5000, monthsElapsed: 12 }).result;
/** Caso contrario: base alta y año flojo (devolución de oficio). */
const HIGH_BASE = 1500;
const LOW_PROFIT = 9000;
const REG_LOW = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: HIGH_BASE, incomeToDate: LOW_PROFIT + 5000, expensesToDate: 5000, monthsElapsed: 12 }).result;
/** Ejemplos calculados con el motor; la prueba unitaria vigila que sigan ilustrando lo que dice el texto. */
export const BLOG_EXAMPLES = { REG, REG_LOW };

/* ------------------------------------------------------------------ */
/* Fuentes oficiales                                                    */
/* ------------------------------------------------------------------ */

const SRC = {
  RDL43: { title: `Real Decreto-ley 43/2026, de 24 de noviembre (BOE núm. 293, de 25/11/2026)`, url: `https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24701` },
  LIRPF: { title: `Ley 35/2006, del IRPF (arts. 14, 28 y 30, y disposición adicional 67.ª)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764` },
  RIRPF: { title: `Real Decreto 439/2007, Reglamento del IRPF (arts. 7, 30 y 33)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820` },
  LIS: { title: `Ley 27/2014, del Impuesto sobre Sociedades (art. 12.3, libertad de amortización)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328` },
  LGSS: { title: `Real Decreto Legislativo 8/2015, Ley General de la Seguridad Social (art. 308)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2015-11724` },
  RD2064: { title: `Real Decreto 2064/1995, Reglamento general sobre cotización y liquidación (art. 45, cambios de base)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-1996-1579` },
  ORDEN_COT: { title: `Orden PJC/297/2026, de cotización a la Seguridad Social para 2026`, url: `https://www.boe.es/eli/es/o/2026/03/30/pjc297` },
  SS_REG: { title: `Seguridad Social (Import@ss): regularización de cuotas de autónomos`, url: `https://portal.seg-social.gob.es/wps/portal/importass/importass/Categorias/Consulta+de+pagos+y+deudas/PagosDevoluciones_/RegularizacionRETA` },
  RGAT: { title: `Real Decreto 1065/2007, Reglamento general de gestión e inspección tributaria (arts. 31 a 35, modelo 347)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2007-15984` },
  AEAT_303_PLAZO: { title: `Agencia Tributaria: plazo de presentación del modelo 303`, url: `https://sede.agenciatributaria.gob.es/Sede/iva/presentar-declaracion-iva-modelo-303/plazo-presentacion-modelo-303.html` },
  AEAT_CAL_303: { title: `Agencia Tributaria: calendario del contribuyente 2026, plazos hasta el 1 de febrero de 2027`, url: `https://sede.agenciatributaria.gob.es/Sede/ayuda/contenidos-lectura-facil/calendario-contribuyente-2026-simplificado-personas-fisicas/calendario-anual/febrero-2027/hasta-1-febrero-2027.html` },
  AEAT_DOMI: { title: `Agencia Tributaria: plazos de presentación de autoliquidaciones con domiciliación bancaria (calendario 2026)`, url: `https://sede.agenciatributaria.gob.es/Sede/ayuda/calendario-contribuyente/calendario-contribuyente-2026/plazos-presentacion-autoliquidaciones-domiciliacion-bancaria.html` },
  AEAT_390: { title: `Agencia Tributaria: manual del IVA 2026, obligados a presentar el modelo 390`, url: `https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/manual-iva-2026/capitulo-09-declaraciones-informativas-iva-379/declaracion-resumen-anual-modelo-390/obligados-presentar-declaracion.html` },
  AEAT_347: { title: `Agencia Tributaria: modelo 347, excluidos de la obligación de presentarlo`, url: `https://sede.agenciatributaria.gob.es/Sede/todas-gestiones/impuestos-tasas/declaraciones-informativas/modelo-347-decla_____racion-anual-operaciones-personas_/excluidos-obligacion-presentar-modelo-347.html` },
  AEAT_MODULOS: { title: `Agencia Tributaria: renuncia a la estimación objetiva (módulos) en el IRPF`, url: `https://sede.agenciatributaria.gob.es/Sede/empresarios-individuales-profesionales/contribuyentes-modulos/modulos-irpf/renuncia.html` },
  AEAT_SIF: { title: `Agencia Tributaria: nota informativa sobre la ampliación del plazo de adaptación de los sistemas informáticos de facturación`, url: `https://sede.agenciatributaria.gob.es/Sede/iva/sistemas-informaticos-facturacion-verifactu/nota-informativa-ampliacion-plazo-adaptacion-facturacion.html` },
  AEAT_ORDEN_FE: { title: `Agencia Tributaria: Orden HAC/1028/2026, factura electrónica entre empresarios (entrada en vigor y plazos)`, url: `https://sede.agenciatributaria.gob.es/Sede/iva/novedades-iva/novedades-normativa-2026/orden-hac-1028-2026-2-electronica.html` },
  RD1007: { title: `Real Decreto 1007/2023, Reglamento de los sistemas informáticos de facturación (VeriFactu)`, url: `https://www.boe.es/eli/es/rd/2023/12/05/1007/con` },
  RIVA: { title: `Real Decreto 1624/1992, Reglamento del IVA (art. 71, declaraciones-liquidaciones)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-1992-28925` },
  RIRPF_109: { title: `Real Decreto 439/2007, Reglamento del IRPF (art. 109, obligados al pago fraccionado)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820#a109` },
  LGT: { title: `Ley 58/2003, General Tributaria (art. 27, recargos por presentación fuera de plazo)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2003-23186` },
  LIVA: { title: `Ley 37/1992, del IVA (arts. 92 a 99, deducciones, y art. 154, recargo de equivalencia)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740` },
  RFACT: { title: `Real Decreto 1619/2012, Reglamento de facturación (arts. 6 y 7, contenido de la factura)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696` },
  CE: { title: `Constitución Española (art. 86, convalidación de los reales decretos-leyes)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-1978-31229` },
  RD238: { title: `Real Decreto 238/2026, de 25 de marzo, de factura electrónica entre empresarios y profesionales`, url: `https://www.boe.es/eli/es/rd/2026/03/25/238` },
};

const RDL_STATUS = `El Real Decreto-ley 43/2026 está en vigor desde el ${formatDate(R43.inForce)}, pero a ${formatDate(DAY)} no consta en el BOE su convalidación por el Congreso, que debe producirse en los treinta días siguientes a su promulgación; si no se convalida, queda derogado.`;

/* ------------------------------------------------------------------ */
/* 1. Cierre del año fiscal                                             */
/* ------------------------------------------------------------------ */

const CIERRE: BlogPost = {
  slug: `cierre-ano-fiscal-autonomos`,
  title: `Cierre del año fiscal`,
  h1: `Cierre del año fiscal para autónomos: qué revisar antes del 31 de diciembre`,
  metaTitle: `Cierre del año fiscal para autónomos: qué revisar en 2026`,
  metaDescription: `Cierre del año fiscal de un autónomo: qué revisar antes del 31 de diciembre de 2026, de las facturas a la base de cotización, los módulos y enero.`,
  lead: `Diciembre es el último mes en el que todavía puedes cambiar algo del año. En enero solo podrás declararlo. Esta lista recoge lo que conviene revisar antes del 31 de diciembre de 2026: tus libros, tus pagos a cuenta, tu base de cotización y, si estás en módulos, una decisión que caduca el mismo día 31.`,
  category: `cierre`,
  keyword: { term: `cierre año fiscal`, volume: 50, consultedAt: DAY },
  publishedAt: DAY,
  reviewedAt: DAY,
  consultedAt: DAY,
  sections: [
    {
      heading: `Registra y ordena las facturas de 2026`,
      body: [
        `Antes de mirar impuestos, mira papeles. Comprueba que tienes registradas todas las facturas emitidas y recibidas del año, que la numeración de tus facturas es correlativa y que no falta ninguna del primer trimestre que se quedó en el correo. Es lo que vas a necesitar en enero para el último trimestre y para los resúmenes anuales, y lo primero que te pedirían en una comprobación. Si no tienes claro qué registros debes llevar, repasa los [libros contables obligatorios](/glosario/libros-contables-obligatorios/).`,
        `Ojo con las fechas. En el IRPF, los ingresos y gastos de tu actividad se imputan con la normativa del Impuesto sobre Sociedades (art. 14.1.b de la Ley del IRPF): cuenta cuándo se devenga la operación, no cuándo cobras o pagas. Una factura de un trabajo terminado en diciembre es de 2026 aunque la cobres en febrero. Lo explicamos en la entrada del [devengo](/glosario/devengo/).`,
      ],
      bullets: [
        `Facturas emitidas: todas registradas, con fecha de operación correcta y la [retención](/glosario/retencion/) aplicada si eres profesional.`,
        `Facturas recibidas: a tu nombre y con tu NIF; los tiques sin datos del destinatario no sirven para deducir el IVA.`,
        `Cobros pendientes: anota qué clientes te deben dinero. No cambian el impuesto de 2026, pero sí tu caja de enero.`,
      ],
    },
    {
      heading: `Cuánto vas a pagar en enero y cuánto apartar`,
      body: [
        `El último trimestre del año se paga en enero, junto con los resúmenes anuales. En estimación directa, el [modelo 130](/modelos/modelo-130/) del cuarto trimestre ingresa el ${pct(RATE_130)} % del beneficio acumulado del año menos lo que ya pagaste en los tres trimestres anteriores y las retenciones que te practicaron.`,
        `Haz la cuenta ahora, con el año casi cerrado, y aparta el dinero: el IVA cobrado del trimestre ([modelo 303](/modelos/modelo-303/)) y el pago a cuenta del IRPF. La calculadora de [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/) te da la cifra con tus ingresos y gastos. Las fechas de cada modelo están en [las declaraciones de enero del cuarto trimestre](/blog/declaraciones-enero-cuarto-trimestre/).`,
      ],
    },
    {
      heading: `Gastos del año: qué revisar antes del 31 de diciembre`,
      body: [
        `Un gasto deducible reduce el beneficio de 2026 si se devenga en 2026. Si vas a comprar un equipo, calcula cuánto deduces con la [calculadora de amortización](/calculadora-amortizacion/). Eso no significa que haya que gastar por gastar: un gasto que no necesitas te cuesta su precio entero y solo reduce el impuesto en una parte. En estimación directa simplificada, además, en 2026 se aplica una deducción automática por gastos de difícil justificación del ${pct(HARD_RATE)} % del rendimiento neto, con un tope de ${n(HARD_CAP)} € (disposición adicional 67.ª de la Ley del IRPF, solo para 2026, en la redacción del Real Decreto-ley 43/2026, pendiente de convalidación; sin ella, ${pct(BASE_RULES.edsHardToJustifyRate)} % y ${n(BASE_RULES.edsHardToJustifyCap)} €).`,
        `Qué tiene sentido adelantar y qué no lo tiene lo contamos aparte en [gastos que puedes adelantar antes del 31 de diciembre](/blog/gastos-antes-fin-de-ano-autonomos/). Para saber qué es deducible y qué no, la guía de [gastos deducibles de un autónomo](/gastos-deducibles-autonomos/).`,
      ],
    },
    {
      heading: `Cuota de autónomos: cambiar la base para 2027 en diciembre`,
      body: [
        `Desde 2023 cotizas según tus rendimientos reales. Si este año has ganado bastante más o bastante menos de lo que previste, la diferencia te la regularizará la Seguridad Social cuando Hacienda le comunique tus datos (art. 308 de la Ley General de la Seguridad Social). Puedes evitar parte de la sorpresa ajustando la base para el año que viene.`,
        `Los cambios de base pedidos entre el 1 de noviembre y el 31 de diciembre tienen efectos el 1 de enero del año siguiente (art. 45 del Real Decreto 2064/1995). Si tu previsión para 2027 es distinta de la de 2026, este es el momento. Cómo funciona la regularización y qué se sabe de la cuota de 2027 está en [la regularización de la cuota de autónomos](/blog/regularizacion-cuota-autonomos/); la tabla de bases vigente, en la guía de la [base de cotización](/autonomos/base-de-cotizacion/).`,
      ],
    },
    {
      heading: `Renunciar a módulos y otras decisiones fiscales de 2027`,
      body: [
        `Si tributas por módulos, el plazo para renunciar a la estimación objetiva para 2027, o para revocar una renuncia anterior, va del ${formatDate(R43.modulos.renunciationWindow.from)} al ${formatDate(R43.modulos.renunciationWindow.to)} (disposición transitoria única del Real Decreto-ley 43/2026). Lo desarrollamos en [renunciar a módulos para 2027](/blog/renuncia-modulos-2027/).`,
        `Si estás en estimación directa, mira también las [decisiones fiscales de 2027](/decisiones-autonomo-2027/): el mismo real decreto-ley prevé un pago fraccionado del ${pct(R43.irpf.reducedRate)} % en lugar del ${pct(RATE_130)} % si tu cifra de negocios es inferior a ${n(R43.irpf.reducedRateTurnoverLimit)} €, y un régimen de IVA anual con opciones que se ejercen del ${formatDate(R43.irpf.optionWindow2027.from)} al ${formatDate(R43.irpf.optionWindow2027.to)}. No caducan en diciembre, pero conviene llegar a marzo con los números hechos. ${RDL_STATUS}`,
      ],
    },
    {
      heading: `Datos para los resúmenes anuales de enero y febrero (390, 190, 180 y 347)`,
      body: [`Entre enero y el ${WINTER_LAST} presentarás declaraciones que resumen todo el año. Tener los datos ordenados en diciembre ahorra la mitad del trabajo:`],
      bullets: [
        `Resumen anual del IVA, el [modelo 390](/modelos/modelo-390/): sale de tus cuatro modelos 303. Si alguno tiene errores, corrígelo antes.`,
        `Si practicaste retenciones a trabajadores o profesionales, el 190; si pagas el alquiler de un local con retención, el 180. Necesitas los datos de cada perceptor.`,
        `Para el [modelo 347](/modelos/modelo-347/), una lista de clientes y proveedores con los que superaste ${n(M347.threshold)} € en el año, IVA incluido. Las operaciones con retención no entran.`,
      ],
    },
    {
      heading: `Resumen: el cierre del año fiscal en seis tareas`,
      steps: [
        `Registrar todas las facturas de 2026 con su fecha correcta.`,
        `Calcular el IVA y el modelo 130 del cuarto trimestre y apartar el dinero.`,
        `Decidir los gastos que realmente necesitas antes del 31 de diciembre.`,
        `Revisar la base de cotización para 2027 (efectos el 1 de enero si la cambias en diciembre).`,
        `Si estás en módulos, decidir si renuncias o sigues antes del 31 de diciembre.`,
        `Ordenar los datos del 390, el 190, el 180 y el 347.`,
      ],
      body: [`Si solo tienes una tarde, hazlo en este orden o márcalo en la [lista de cierre de año](/cierre-de-ano-autonomos/):`],
    },
  ],
  sources: [SRC.LIRPF, SRC.RIRPF, SRC.LGSS, SRC.RD2064, SRC.RDL43, SRC.CE, SRC.AEAT_MODULOS, SRC.RGAT, SRC.AEAT_390, SRC.LIVA, SRC.RFACT],
  relatedLinks: [
    { href: `/calendario-fiscal/`, label: `Calendario fiscal con todos los plazos` },
    { href: `/autonomos/declaracion-trimestral/`, label: `Declaración trimestral de autónomos` },
    { href: `/cuanto-reservar-para-hacienda/`, label: `Cuánto reservar para Hacienda` },
    { href: `/gastos-deducibles-autonomos/`, label: `Gastos deducibles de un autónomo` },
    { href: `/cierre-de-ano-autonomos/`, label: `Lista de cierre del año, marcable` },
  ],
  relatedPosts: [`declaraciones-enero-cuarto-trimestre`, `gastos-antes-fin-de-ano-autonomos`, `regularizacion-cuota-autonomos`],
  cta: { href: `/cierre-de-ano-autonomos/`, label: `Abrir la lista de cierre`, text: `La versión de trabajo de este artículo: once comprobaciones que puedes marcar, imprimir y compartir.` },
};

/* ------------------------------------------------------------------ */
/* 2. Declaraciones de enero: cuarto trimestre de 2026                  */
/* ------------------------------------------------------------------ */

const ENERO: BlogPost = {
  slug: `declaraciones-enero-cuarto-trimestre`,
  title: `Declaraciones de enero del cuarto trimestre`,
  h1: `Cuarto trimestre de 2026: cuándo se paga el IVA y qué más vence`,
  metaTitle: `Cuándo se paga el IVA del cuarto trimestre de 2026`,
  metaDescription: `Cuándo se paga el IVA del cuarto trimestre de 2026 y qué más vence en enero: modelos 130, 390, 190 y 180, con fechas de 2027 y los errores más frecuentes.`,
  lead: `El IVA del cuarto trimestre de 2026 (modelo 303) se presenta y se paga hasta el ${due(`303`)}: el 30 de enero cae en sábado y el plazo pasa al siguiente día hábil. El mismo día vencen el pago fraccionado del IRPF (modelo 130) y el resumen anual del IVA (modelo 390). Las retenciones del trimestre (modelos 111 y 115) vencen antes, el ${due(`111`)}.`,
  category: `plazos`,
  keyword: { term: `cuándo se paga el IVA del cuarto trimestre`, volume: 170, consultedAt: DAY },
  publishedAt: DAY,
  reviewedAt: DAY,
  consultedAt: DAY,
  sections: [
    {
      heading: `Fechas de las declaraciones de enero de 2027`,
      body: [
        `Estas son las declaraciones del ejercicio 2026 que vencen entre enero y el ${WINTER_LAST}. Las fechas salen del calendario de nuestro motor fiscal, que traslada al siguiente día hábil los plazos que acaban en sábado, domingo o festivo nacional. No incluye festivos autonómicos ni locales. La Agencia Tributaria aún no ha publicado su calendario del contribuyente de 2027, pero el de 2026 ya da hasta el ${due(`303`)} para el 303 del cuarto trimestre.`,
      ],
      table: {
        caption: `Declaraciones del ejercicio 2026 que vencen entre enero y el ${WINTER_LAST}`,
        head: [`Modelo`, `Qué es`, `Periodo`, `Último día`],
        rows: WINTER_ROWS,
        dataset: { name: `Plazos de las declaraciones del ejercicio 2026 para autónomos (enero a ${WINTER_LAST})`, description: `Fin de plazo de los modelos ${WINTER_MODELS} del ejercicio 2026, según el calendario del motor de Asesoría Fiscal Digital.` },
      },
    },
    {
      heading: `Qué modelos presentas en enero según tu caso`,
      body: [`No todos los autónomos presentan todos los modelos de la tabla. Lo habitual:`],
      bullets: [
        `[Modelo 303](/modelos/modelo-303/), IVA del cuarto trimestre: casi todos los autónomos, salvo quien solo hace operaciones exentas (art. 71.1 del Reglamento del IVA) y el comerciante minorista que está solo en el recargo de equivalencia, que no liquida el IVA de esas ventas (art. 154 de la Ley del IVA).`,
        `[Modelo 130](/modelos/modelo-130/), pago fraccionado del IRPF: en estimación directa, salvo los profesionales que el año anterior tuvieron retención en al menos el 70 % de sus ingresos (art. 109.2 del Reglamento del IRPF). En módulos se presenta el [modelo 131](/modelos/modelo-131/) en el mismo plazo.`,
        `[Modelo 111](/modelos/modelo-111/) y [modelo 115](/modelos/modelo-115/): solo si practicaste retenciones (nóminas, facturas de profesionales o el alquiler de un local).`,
        `[Modelo 390](/modelos/modelo-390/), resumen anual del IVA: lo presenta quien presenta el 303, con excepciones (siguiente apartado).`,
        `Modelos 190 y 180: los resúmenes anuales del 111 y del 115. Si presentas uno trimestral, presentas su resumen.`,
        `[Modelo 347](/modelos/modelo-347/): hasta el ${due(`347`)}, si superaste ${n(M347.threshold)} € con algún cliente o proveedor.`,
      ],
    },
    {
      heading: `Exonerados del resumen anual del IVA en enero`,
      body: [
        `Según el manual del IVA de la Agencia Tributaria y la Orden EHA/3111/2009 (art. 1), del [modelo 390](/modelos/modelo-390/) están exonerados quienes liquidan por trimestres, tributan solo en territorio común y, entre las actividades por las que presentan el 303, solo tienen actividades en régimen simplificado o de arrendamiento de inmuebles urbanos (la exoneración se mantiene si además tienen otras sin obligación de presentar el 303, por ejemplo en el régimen de agricultura, ganadería y pesca o en recargo de equivalencia), y también quienes llevan los libros registro en la Sede electrónica (SII). Tampoco presentan el 390 quienes no presentan el 303: quien solo hace operaciones exentas de los arts. 20 y 26 de la Ley del IVA (art. 71.1 del Reglamento del IVA) y quien solo tiene actividades en el régimen de agricultura, ganadería y pesca o en recargo de equivalencia, que no liquidan el IVA por ellas (arts. 129 y 154 de la Ley del IVA). Los exonerados deben rellenar el apartado específico de su última autoliquidación del año. No hay exoneración si te diste de baja antes de final de año y no presentas la autoliquidación del último periodo.`,
      ],
    },
    {
      heading: `Plazo si domicilias el pago`,
      body: [
        `Si pagas por domiciliación bancaria, el plazo termina antes que el de presentación. Para el cuarto trimestre de 2025, la Agencia Tributaria fijó la domiciliación del 1 al 27 de enero. La fecha de 2027 se conocerá cuando publique su calendario; hasta entonces, no la dejes para los últimos días de enero.`,
      ],
    },
    {
      heading: `Errores frecuentes en las declaraciones de enero`,
      body: [`Los fallos más frecuentes al cerrar el cuarto trimestre:`],
      bullets: [
        `Usar la fecha de cobro en lugar de la de la factura. El IVA se devenga con la operación; una factura emitida en diciembre va al cuarto trimestre aunque la cobres en enero.`,
        `Calcular el 130 solo con el trimestre. El modelo 130 es acumulado: beneficio de enero a diciembre, menos los pagos de los tres trimestres anteriores y las retenciones de todo el año.`,
        `Olvidar que el 390 debe cuadrar con los cuatro 303. Si un trimestre tiene un error, rectifica ese 303 antes de presentar el resumen.`,
        `Confundir el 111 con el 190. Presentar el 111 del cuarto trimestre no te libra del resumen anual, que vence después.`,
        `Dejarlo para el último día. Si tu certificado digital ha caducado o falla tu acceso con Cl@ve, no tendrás margen para resolverlo.`,
        `No presentar el 303 o el 130 por no haber facturado. El 303 se presenta aunque no tengas operaciones (art. 71.1 del Reglamento del IVA), y el 130 aunque salga a cero.`,
      ],
    },
    {
      heading: `Recargos por presentar el IVA y el IRPF fuera de plazo`,
      body: [
        `Si presentas fuera de plazo sin que Hacienda te lo haya pedido, pagas un recargo que empieza en el 1 % y sube un 1 % por cada mes completo de retraso; pasados doce meses, el 15 % más intereses (art. 27 de la Ley General Tributaria). Si te llega antes un requerimiento, puede haber sanción. El detalle está en la guía de la [declaración trimestral de autónomos](/autonomos/declaracion-trimestral/).`,
      ],
    },
    {
      heading: `Cómo llegar a enero con todo listo`,
      steps: [
        `Cierra los libros de 2026 en diciembre: facturas emitidas y recibidas con su fecha de devengo. Si te falta algo, sigue el [cierre del año fiscal](/blog/cierre-ano-fiscal-autonomos/) o márcalo en la [lista de cierre de año](/cierre-de-ano-autonomos/).`,
        `Calcula el 303 del cuarto trimestre con el simulador del [modelo 303](/modelos/modelo-303/) y comprueba que la suma de los cuatro trimestres cuadra con tus libros.`,
        `Calcula el 130 acumulado con la calculadora del [modelo 130](/modelos/modelo-130/) y aparta el dinero con [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/).`,
        `Si retuviste, prepara el 111 y el 115 primero: vencen ${DAYS_111_BEFORE_303} días antes que el 303.`,
        `Descarga tus plazos personalizados en el [calendario fiscal](/calendario-fiscal/) y apúntalos en tu agenda.`,
      ],
      body: [`Un orden que funciona:`],
    },
  ],
  sources: [SRC.AEAT_303_PLAZO, SRC.AEAT_CAL_303, SRC.AEAT_DOMI, SRC.AEAT_390, SRC.RIVA, SRC.LIVA, SRC.RIRPF_109, SRC.LGT, SRC.RGAT],
  relatedLinks: [
    { href: `/autonomos/declaracion-trimestral/`, label: `Declaración trimestral de autónomos` },
    { href: `/modelos/modelo-303/`, label: `Modelo 303: simulador del IVA trimestral` },
    { href: `/modelos/modelo-390/`, label: `Modelo 390: resumen anual del IVA` },
    { href: `/calendario-fiscal/`, label: `Calendario fiscal personalizado` },
  ],
  relatedPosts: [`cierre-ano-fiscal-autonomos`, `gastos-antes-fin-de-ano-autonomos`],
  cta: { href: `/calendario-fiscal/`, label: `Ver el calendario fiscal`, text: `Consulta los plazos del cuarto trimestre y del resto del año según tu perfil.` },
};

/* ------------------------------------------------------------------ */
/* 3. Gastos antes del 31 de diciembre                                  */
/* ------------------------------------------------------------------ */

const EXAMPLE_EXPENSE = 1000;
/** Efecto de un gasto más en el 130 del cuarto trimestre, calculado con el motor (directa simplificada, con difícil justificación). */
const EX130 = { fiscalYear: 2026 as const, quarter: 4 as const, cumulativeIncome: 30000, previousPayments: 2000, includeHardToJustify: true };
const EXAMPLE_130 =
  Number(calculateModelo130({ ...EX130, cumulativeExpenses: 10000 }).result.amountToPay) -
  Number(calculateModelo130({ ...EX130, cumulativeExpenses: 10000 + EXAMPLE_EXPENSE }).result.amountToPay);
export const BLOG_EXAMPLE_130 = EXAMPLE_130;

const GASTOS: BlogPost = {
  slug: `gastos-antes-fin-de-ano-autonomos`,
  title: `Gastos antes del 31 de diciembre`,
  h1: `Gastos que puedes adelantar antes del 31 de diciembre (y los que no conviene forzar)`,
  metaTitle: `Gastos antes de fin de año para autónomos: qué adelantar`,
  metaDescription: `Qué gastos de tu actividad conviene hacer antes de fin de año, cuándo se deducen en 2026 según el devengo y qué compras no compensa forzar en diciembre.`,
  lead: `Adelantar un gasto a diciembre solo baja tus impuestos de 2026 si el gasto es necesario para tu actividad y se devenga en 2026. Pagar en diciembre algo que se presta en 2027 no lo convierte en gasto de este año, y comprar lo que no necesitas te cuesta más de lo que ahorras. Esto es lo que sí tiene sentido revisar.`,
  category: `cierre`,
  keyword: { term: `gastos deducibles antes de fin de año`, volume: null, consultedAt: DAY },
  publishedAt: DAY,
  reviewedAt: DAY,
  consultedAt: DAY,
  sections: [
    {
      heading: `La regla que decide en qué año cuenta un gasto`,
      body: [
        `En el IRPF, los rendimientos de actividades económicas se imputan conforme a la normativa del Impuesto sobre Sociedades (art. 14.1.b de la Ley del IRPF). En la práctica: el gasto cuenta en el año en que se devenga, es decir, cuando recibes el bien o el servicio, no cuando lo pagas. Lo explicamos con ejemplos en el [devengo](/glosario/devengo/).`,
        `Hay una excepción. Si no estás obligado a llevar una contabilidad ajustada al Código de Comercio, puedes optar por el criterio de cobros y pagos: imputas ingresos y gastos cuando cobras y pagas. Basta con manifestarlo en la declaración, pero el criterio debe mantenerse al menos tres años (art. 7.2 del Reglamento del IRPF). Si lo aplicas, pagar en diciembre sí adelanta el gasto, y cobrar en enero también retrasa el ingreso.`,
      ],
    },
    {
      heading: `Cuánto ahorras de verdad con un gasto en diciembre`,
      body: [
        `Un gasto deducible reduce tu beneficio, y el impuesto se paga sobre el beneficio. Si gastas ${n(EXAMPLE_EXPENSE)} €, no te ahorras ${n(EXAMPLE_EXPENSE)} €: te ahorras el porcentaje de [IRPF de autónomos](/autonomos/irpf/) que pagas por tu último tramo de beneficio. El resto sale de tu bolsillo.`,
        `Además, parte del efecto que ves en enero es solo un adelanto menor. En el modelo 130 ingresas el ${pct(RATE_130)} % del beneficio acumulado, así que ${n(EXAMPLE_EXPENSE)} € más de gasto bajan algo el pago del cuarto trimestre. Por ejemplo, con ${n(EX130.cumulativeIncome)} € de ingresos, ${n(10000)} € de gastos y ${n(EX130.previousPayments)} € ya pagados en el año, en estimación directa simplificada el 130 baja ${eur(EXAMPLE_130)}: menos que el ${pct(RATE_130)} % del gasto, porque la deducción de difícil justificación también se reduce. Si tus retenciones ya dejan el 130 a cero, no baja nada. El impuesto definitivo se calcula en la renta. Para ver el efecto real con tus cifras usa la [calculadora del autónomo](/calculadora-autonomos/), que aplica la escala del IRPF de tu comunidad.`,
      ],
    },
    {
      heading: `Gastos que sí tiene sentido adelantar en diciembre`,
      body: [`Gastos que ibas a hacer de todas formas y que, si se devengan antes del 31 de diciembre, cuentan en 2026:`],
      bullets: [
        `Equipos que necesitas reponer: ordenador, móvil, herramientas. Los elementos de inmovilizado no se deducen de golpe, sino por amortización; los elementos nuevos de escaso valor tienen libertad de amortización con un límite anual (art. 12.3.e de la Ley del Impuesto sobre Sociedades, aplicable a tu actividad por el art. 28 de la Ley del IRPF).`,
        `Formación ligada a tu actividad que empieza antes de final de año.`,
        `Servicios profesionales que ya te han prestado y aún no te han facturado: pide la factura con fecha de 2026 si el servicio es de 2026.`,
        `Reparaciones y mantenimiento de lo que usas en la actividad.`,
        `Cuotas de colegios profesionales y asociaciones, seguros de la actividad y suministros del local, si los tienes pendientes de facturar.`,
      ],
    },
    {
      heading: `Gastos que no conviene forzar antes del 31 de diciembre`,
      bullets: [
        `Pagar por adelantado servicios de 2027. La cuota anual de un programa que empieza en enero, el alquiler de enero o una campaña de publicidad que se emite en febrero se devengan en 2027, aunque los pagues hoy (salvo que apliques el criterio de cobros y pagos).`,
        `Cambiar la fecha de una factura. La fecha de la factura debe corresponder a la operación. Pedir que te pongan diciembre a algo que se hace en enero no es planificación: es una factura incorrecta.`,
        `Comprar sin necesidad. Un gasto tiene que estar vinculado a tu actividad y justificado con factura. Lo que uses también para tu vida privada tiene reglas propias, y la mayoría no son deducibles en el IRPF.`,
        `Contar dos veces lo que ya está cubierto. En estimación directa simplificada, la deducción por gastos de difícil justificación se aplica sola: en 2026 es del ${pct(HARD_RATE)} % del rendimiento neto con un tope de ${n(HARD_CAP)} € (disposición adicional 67.ª de la Ley del IRPF, en la redacción del Real Decreto-ley 43/2026). La regla general es del ${pct(BASE_RULES.edsHardToJustifyRate)} % con un tope de ${n(BASE_RULES.edsHardToJustifyCap)} €, y es la que volvería si el real decreto-ley no se convalida. ${RDL_STATUS}`,
      ],
      body: [`Estas compras parecen buena idea en diciembre y no lo son:`],
    },
    {
      heading: `Ejemplos: un ordenador el 18 de diciembre y una cuota anual de 2027`,
      body: [
        `Una diseñadora necesita cambiar el ordenador porque el actual ya no mueve sus programas. Si lo compra y lo recibe el 18 de diciembre, la compra es de 2026: amortizará el equipo desde ese momento, y el IVA de la factura entra en el 303 del cuarto trimestre. Si lo encarga el 30 de diciembre y le llega el 8 de enero, el gasto ya es de 2027, aunque lo haya pagado en diciembre.`,
        `Un fontanero recibe el 20 de diciembre una oferta para pagar ya la cuota anual de 2027 de su programa de gestión con descuento. Pagar ahora puede ser buena idea por el descuento, pero no adelanta nada en el IRPF de 2026: el servicio se presta en 2027 y es gasto de 2027, salvo que aplique el criterio de cobros y pagos.`,
      ],
    },
    {
      heading: `Cuándo se deduce el IVA de un gasto de diciembre`,
      body: [
        `El IVA soportado de una factura de diciembre se deduce, por regla general, en el 303 del cuarto trimestre, siempre que tengas la factura a tu nombre. Cómo funciona la deducción del IVA en los gastos está en la guía de [gastos deducibles de un autónomo](/gastos-deducibles-autonomos/).`,
        `Un gasto de diciembre baja el IVA que pagas en enero, pero no es dinero extra: es IVA que ya habías pagado a tu proveedor. Si el resultado del cuarto trimestre te preocupa, la calculadora de [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/) te dice cuánto apartar.`,
      ],
    },
    {
      heading: `Antes de comprar, tres preguntas`,
      steps: [
        `¿Lo necesito para la actividad y lo compraría igualmente en enero? Si la respuesta es no, no lo compres.`,
        `¿El bien o el servicio se recibe antes del 31 de diciembre? Si no, el gasto es de 2027.`,
        `¿Tengo la factura completa a mi nombre? Sin factura no hay deducción de IVA ni prueba del gasto.`,
      ],
      body: [`Si las tres respuestas son sí, adelantarlo tiene sentido. Después, cierra el resto del año con la [lista de cierre del año fiscal](/blog/cierre-ano-fiscal-autonomos/).`],
    },
  ],
  sources: [SRC.LIRPF, SRC.RIRPF, SRC.LIS, SRC.RDL43, SRC.LIVA, SRC.RFACT, SRC.CE],
  relatedLinks: [
    { href: `/gastos-deducibles-autonomos/`, label: `Gastos deducibles de un autónomo` },
    { href: `/glosario/devengo/`, label: `Qué es el devengo` },
    { href: `/glosario/estimacion-directa-simplificada/`, label: `Estimación directa simplificada` },
    { href: `/calculadora-autonomos/`, label: `Calculadora de neto de autónomo` },
    { href: `/calculadora-amortizacion/`, label: `Calculadora de amortización de un bien` },
    { href: `/cierre-de-ano-autonomos/`, label: `Lista de cierre del año, marcable` },
  ],
  relatedPosts: [`cierre-ano-fiscal-autonomos`, `declaraciones-enero-cuarto-trimestre`],
  cta: { href: `/calculadora-amortizacion/`, label: `Calcular la amortización`, text: `Calcula cuánto deduces de un ordenador, un coche o un mueble que compres este mes.` },
};

/* ------------------------------------------------------------------ */
/* 4. Regularización de la cuota de autónomos                           */
/* ------------------------------------------------------------------ */

const REGULARIZACION: BlogPost = {
  slug: `regularizacion-cuota-autonomos`,
  title: `Regularización de la cuota de autónomos`,
  h1: `Regularización de la cuota de autónomos: cómo funciona y qué se sabe de 2027`,
  metaTitle: `Regularización de la cuota de autónomos: cómo funciona`,
  metaDescription: `Cómo regulariza la Seguridad Social tu cuota de autónomos con tus rendimientos reales, plazos para pagar o cobrar y qué está publicado para 2027.`,
  lead: `La cuota de autónomos que pagas cada mes es provisional. Cuando Hacienda comunica tus rendimientos reales del año, la Seguridad Social los compara con la base por la que cotizaste: si cotizaste de menos, te reclama la diferencia; si cotizaste de más, te la devuelve (art. 308 de la Ley General de la Seguridad Social). Sobre la cuota de 2027, a ${formatDate(DAY)} todavía no hay tabla publicada en el BOE.`,
  category: `cotizacion`,
  keyword: { term: `regularización autónomos`, volume: 480, consultedAt: DAY },
  publishedAt: DAY,
  reviewedAt: DAY,
  consultedAt: DAY,
  sections: [
    {
      heading: `Por qué existe la regularización`,
      body: [
        `Desde 2023 los autónomos cotizan por sus rendimientos netos reales. Al darte de alta, y cada vez que cambias tu previsión, eliges una base dentro de la horquilla del tramo que corresponde a lo que esperas ganar. Pero lo que esperas ganar y lo que ganas casi nunca coinciden. La regularización corrige esa diferencia una vez que el año ha terminado y Hacienda conoce tus cifras.`,
        `Para fijar el tramo se toma el rendimiento neto anual de tu actividad sin restar la propia cuota, se le descuenta un ${pct(P.reta.genericExpensesRate)} % por gastos genéricos y se divide entre doce. El cálculo paso a paso está en la guía de la [base de cotización de autónomos](/autonomos/base-de-cotizacion/).`,
      ],
    },
    {
      heading: `Qué pasa si cotizaste de menos o de más`,
      body: [
        `La regularización se hace con los rendimientos anuales «una vez obtenidos y comunicados telemáticamente» por la Administración tributaria (art. 308.1.c de la Ley General de la Seguridad Social). Hay dos resultados posibles:`,
      ],
      bullets: [
        `Cotizaste por debajo de la base mínima del tramo que te correspondía: pagas la diferencia hasta el último día del mes siguiente a la notificación, sin intereses de demora ni recargo.`,
        `Cotizaste por encima de la base máxima de tu tramo real: la Tesorería te devuelve de oficio el exceso antes del 30 de abril del año siguiente a aquel en que Hacienda comunicó tus rendimientos.`,
        `Tu base estaba dentro de la horquilla de tu tramo real: no hay nada que regularizar.`,
      ],
    },
    {
      heading: `Ejemplo de regularización con cifras de 2026`,
      body: [
        `Imagina que al empezar el año previste ganar poco y elegiste la base mínima del tramo 3, ${eur(LOW_BRACKET.baseMin)} al mes. Al final, tu rendimiento neto de 2026 es de ${n(REG_PROFIT)} €. Con ese rendimiento te corresponde el tramo ${REG.expectedBracket}, cuya base mínima es de ${eur(REG.expectedBaseMin)}. La diferencia de base es de ${eur(REG.monthlyBaseGap)} al mes y, con el tipo del ${pct(RETA_RATE)} %, la regularización te reclamaría ${eur(REG.annualDifference)} por todo el año.`,
        `El caso contrario también existe. Si elegiste una base de ${eur(HIGH_BASE)} pensando en un buen año y tu rendimiento neto se queda en ${n(LOW_PROFIT)} €, te corresponde el tramo ${REG_LOW.expectedBracket}, con una base máxima de ${eur(REG_LOW.expectedBaseMax)}. Lo que cotizaste por encima de esa base, ${eur(Math.abs(REG_LOW.annualDifference))} en el año, te lo devolverían de oficio.`,
        `Las cifras salen de nuestro motor fiscal con los parámetros de cotización de 2026 (Orden PJC/297/2026). Puedes repetir la cuenta con tus datos en la calculadora de la [cuota de autónomos](/cuota-autonomos/).`,
      ],
    },
    {
      heading: `Errores que hacen más grande la regularización`,
      body: [`Estos son los descuidos que más diferencia generan al final del año:`],
      bullets: [
        `Confundir ingresos con rendimientos. El tramo se calcula con el rendimiento neto (ingresos menos gastos de la actividad), no con lo que facturas: compruébalo con la [calculadora de autónomos](/calculadora-autonomos/).`,
        `Olvidar la deducción por gastos genéricos: el ${pct(P.reta.genericExpensesRate)} % en general y el ${pct(P.reta.genericExpensesRateCorporate)} % si eres [autónomo societario](/autonomos/autonomo-societario/), que además tiene una base mínima propia de ${n(P.reta.corporateMinBase)} € al mes.`,
        `No revisar la previsión cuando el año cambia de rumbo. Un buen contrato en primavera puede subirte dos o tres tramos.`,
        `Gastar en diciembre lo que la regularización te pedirá meses después. Si sabes que vas a ganar más de lo previsto, aparta la diferencia cada mes con [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/).`,
      ],
    },
    {
      heading: `Cómo reducir la regularización: ajustar la base`,
      body: [
        `No puedes evitar que se regularice, pero sí que la diferencia sea grande. Puedes cambiar la base hasta seis veces al año y cada cambio tiene efectos según el bimestre en que lo pides; los cambios pedidos entre el 1 de noviembre y el 31 de diciembre tienen efectos el 1 de enero del año siguiente (art. 45 del Real Decreto 2064/1995). Por eso diciembre es un buen momento para ajustar tu previsión de 2027.`,
      ],
      steps: [
        `Calcula tu rendimiento neto de 2026 con tus libros cerrados.`,
        `Estima el de 2027 con prudencia: si tus ingresos suben, mejor subir la base ahora que pagar la diferencia de golpe más adelante.`,
        `Cambia la base en Import@ss antes del 31 de diciembre si quieres que el cambio valga desde enero.`,
        `Aparta cada mes la diferencia si prefieres no cambiar la base y sabes que vas a ganar más.`,
      ],
    },
    {
      heading: `Dónde consultar la regularización en Import@ss`,
      body: [
        `La Seguridad Social tiene un servicio de consulta de la regularización en Import@ss, dentro de la consulta de pagos y deudas, apartado de pagos y devoluciones. Si te sale a pagar, el plazo empieza a contar desde la notificación; si te sale a devolver, no tienes que pedir nada, porque la devolución se hace de oficio.`,
        `Como la regularización parte de los rendimientos que comunica Hacienda, lo que declares en tu renta es lo que acabará fijando tu tramo. Revisa bien el rendimiento de la actividad antes de presentarla: la [renta del autónomo](/renta-autonomo/) explica dónde va cada cifra.`,
      ],
    },
    {
      heading: `Qué está publicado sobre las bases de 2027`,
      body: [
        `Las bases y la tabla de cotización de 2026 las fija la Orden PJC/297/2026. A ${formatDate(DAY)} no se ha publicado en el BOE ninguna norma con las bases o las cuotas de autónomos para 2027, y el Real Decreto-ley 43/2026, que sí trae cambios fiscales para 2027 (pendientes de su convalidación por el Congreso), no toca la cotización.`,
        `Mientras no se publique, no damos cifras de 2027: nuestras calculadoras usan las bases de 2026 y lo indican. Cuando el BOE publique la norma de cotización de 2027, actualizaremos la [calculadora de la cuota](/cuota-autonomos/) y esta entrada.`,
      ],
    },
  ],
  sources: [SRC.LGSS, SRC.SS_REG, SRC.RD2064, SRC.ORDEN_COT, SRC.RDL43],
  relatedLinks: [
    { href: `/autonomos/base-de-cotizacion/`, label: `Base de cotización de autónomos` },
    { href: `/cuota-autonomos/`, label: `Calculadora de la cuota de autónomos` },
    { href: `/tarifa-plana-autonomos/`, label: `Tarifa plana de autónomos` },
    { href: `/autonomos/autonomo-societario/`, label: `Autónomo societario: cuota y base mínima` },
  ],
  relatedPosts: [`cierre-ano-fiscal-autonomos`, `renuncia-modulos-2027`],
  cta: { href: `/cuota-autonomos/`, label: `Calcular mi cuota`, text: `Calcula tu cuota de autónomo con el tramo que te corresponde por rendimientos netos.` },
};

/* ------------------------------------------------------------------ */
/* 5. Renuncia a módulos para 2027                                      */
/* ------------------------------------------------------------------ */

const L = R43.modulos.limits;

const MODULOS: BlogPost = {
  slug: `renuncia-modulos-2027`,
  title: `Renunciar a módulos para 2027`,
  h1: `Renunciar a módulos para 2027: plazo hasta el 31 de diciembre y cómo decidir`,
  metaTitle: `Renuncia a módulos para 2027: plazo hasta el 31/12`,
  metaDescription: `Plazo para renunciar a módulos o volver a ellos en 2027, cómo se hace con el modelo 036 o con el primer 130, cuánto dura la renuncia y qué comparar antes.`,
  lead: `Si tributas por módulos y quieres pasar a estimación directa en 2027, o volver a módulos tras una renuncia, tienes hasta el ${formatDate(R43.modulos.renunciationWindow.to)}. El Real Decreto-ley 43/2026 abrió el plazo el ${formatDate(R43.modulos.renunciationWindow.from)} y da por válidas las renuncias presentadas desde el 6 de noviembre. La renuncia obliga al menos tres años, así que conviene hacer números antes.`,
  category: `cierre`,
  keyword: { term: `renuncia a módulos`, volume: 30, consultedAt: DAY },
  publishedAt: DAY,
  reviewedAt: DAY,
  consultedAt: DAY,
  sections: [
    {
      heading: `Plazo para renunciar a módulos para 2027`,
      body: [
        `Con carácter general, la renuncia a la estimación objetiva ([régimen de módulos](/glosario/regimen-de-modulos/)) se hace en diciembre, antes del año en que debe surtir efecto (art. 33.1.a del Reglamento del IRPF). Para 2027, la disposición transitoria única del Real Decreto-ley 43/2026 fija un plazo especial: desde el día siguiente a su publicación en el BOE hasta el 31 de diciembre de 2026. Las renuncias y revocaciones presentadas entre el 6 de noviembre y la apertura de ese plazo se entienden presentadas en plazo, y la Agencia Tributaria indica que puedes modificar tu opción hasta el 31 de diciembre.`,
        `El mismo real decreto-ley prorroga para 2026 y 2027 los límites para estar en módulos: ${n(L.revenue)} € de rendimientos íntegros, ${n(L.revenueToBusinesses)} € de los obtenidos de empresarios y profesionales y ${n(L.purchases)} € de compras. ${RDL_STATUS}`,
      ],
    },
    {
      heading: `Cómo renunciar a módulos: con el 036 o con el 130`,
      body: [`Hay dos formas, según el art. 33 del Reglamento del IRPF:`],
      bullets: [
        `Expresa: con una declaración censal, el [modelo 036](/modelos/modelo-036/), dentro del plazo. Es la forma recomendable porque deja constancia de la fecha.`,
        `Tácita: presentando en plazo el pago fraccionado del primer trimestre de 2027 como estimación directa, es decir, el [modelo 130](/modelos/modelo-130/) en lugar del [modelo 131](/modelos/modelo-131/).`,
      ],
    },
    {
      heading: `Qué implica renunciar: tres años en estimación directa`,
      body: [
        `La renuncia te lleva a la [estimación directa simplificada](/glosario/estimacion-directa-simplificada/) y tiene efectos durante un mínimo de tres años. Pasado ese periodo se prorroga cada año, salvo que la revoques en el mismo plazo de diciembre (art. 33.3 del Reglamento del IRPF). La revocación también se presenta con el 036 y solo tiene efecto si cumples los requisitos para estar en módulos.`,
        `Si el año anterior a aquel en que la renuncia debía surtir efecto superaste los límites de la estimación objetiva, la renuncia se tiene por no presentada: en ese caso no es una opción, sino una exclusión.`,
        `Si además estás en el régimen simplificado del IVA, revisa también esa renuncia: la disposición transitoria del Real Decreto-ley 43/2026 abre el mismo plazo para los regímenes simplificado y agrícola del IVA.`,
      ],
    },
    {
      heading: `Módulos o estimación directa: qué comparar`,
      body: [
        `En módulos pagas según signos y parámetros de tu actividad, ganes más o menos. En estimación directa pagas sobre el beneficio real, ingresos menos gastos, y tienes que justificar cada gasto con factura y llevar libros. Lo que suele inclinar la balanza:`,
      ],
      bullets: [
        `Tu beneficio real frente al rendimiento que te asignan los módulos. Si ganas menos de lo que te imputan, la directa suele salir mejor.`,
        `Tus gastos e inversiones previstas para 2027: en directa reducen el beneficio. Antes del 31 de diciembre, repasa los [gastos que puedes adelantar](/blog/gastos-antes-fin-de-ano-autonomos/).`,
        `Los pagos a cuenta: en módulos presentas el 131; en directa, el 130 con el ${pct(RATE_130)} % del beneficio acumulado. Para 2027, el Real Decreto-ley 43/2026 prevé que baje al ${pct(R43.irpf.reducedRate)} % si tu cifra de negocios de 2025 fue inferior a ${n(R43.irpf.reducedRateTurnoverLimit)} €.`,
        `La deducción por gastos de difícil justificación de la directa simplificada: en 2026 es del ${pct(HARD_RATE)} % con un tope de ${n(HARD_CAP)} €, pero esa subida es solo para 2026 (disposición adicional 67.ª de la Ley del IRPF); la regla general es del ${pct(BASE_RULES.edsHardToJustifyRate)} % con tope de ${n(BASE_RULES.edsHardToJustifyCap)} €.`,
        `El trabajo administrativo: en directa necesitas llevar libros de ingresos, gastos y bienes de inversión.`,
      ],
    },
    {
      heading: `Fechas clave de la decisión hasta el primer trimestre de 2027`,
      body: [`Las fechas que importan si estás en módulos, según el Real Decreto-ley 43/2026 y el calendario de nuestro motor fiscal:`],
      steps: [
        `Hasta el ${formatDate(R43.modulos.renunciationWindow.to)}: renuncia o revocación con el modelo 036 para que valga en 2027.`,
        `Del ${formatDate(R43.irpf.optionWindow2027.from)} al ${formatDate(R43.irpf.optionWindow2027.to)}: opciones de 2027 que trae el mismo real decreto-ley, como el régimen de IVA anual o el método de cuota para los pagos fraccionados, si te afectan.`,
        `Hasta el ${formatDate(quarterDueDate(2027, 1))}: primer pago fraccionado de 2027. Si presentas el 130 en lugar del 131 en plazo, la renuncia queda hecha de forma tácita.`,
      ],
    },
    {
      heading: `Si empiezas la actividad en 2027`,
      body: [
        `Quien se da de alta no espera a diciembre: la renuncia se hace al presentar la declaración censal de inicio de actividad, o de forma tácita con el primer pago fraccionado de la actividad en estimación directa (art. 33.1 del Reglamento del IRPF). Si vas a empezar, decide el método antes de presentar el 036 de alta; la guía para [darse de alta como autónomo](/alta-autonomo/) explica el resto de pasos.`,
      ],
    },
    {
      heading: `Haz la comparación con tus cifras`,
      body: [
        `El asistente de [decisiones fiscales de 2027](/decisiones-autonomo-2027/) compara módulos y estimación directa con tus ingresos y gastos, y también el nuevo pago fraccionado y el IVA anual. Si dudas entre seguir como autónomo o pasar a sociedad, el comparador de [autónomo o sociedad limitada](/autonomo-o-sociedad-limitada/) hace esa otra cuenta.`,
        `Recuerda que el plazo es corto y la decisión dura tres años. Si no lo tienes claro a mediados de diciembre, consulta tu caso: es una de las decisiones con más efecto en lo que pagarás los próximos años.`,
      ],
    },
  ],
  sources: [SRC.RDL43, SRC.RIRPF, SRC.AEAT_MODULOS, SRC.LIRPF],
  relatedLinks: [
    { href: `/decisiones-autonomo-2027/`, label: `Decisiones fiscales de 2027` },
    { href: `/glosario/regimen-de-modulos/`, label: `Régimen de módulos` },
    { href: `/modelos/modelo-131/`, label: `Modelo 131: pago fraccionado en módulos` },
    { href: `/modelos/modelo-036/`, label: `Modelo 036: declaración censal` },
  ],
  relatedPosts: [`cierre-ano-fiscal-autonomos`, `regularizacion-cuota-autonomos`],
  cta: { href: `/decisiones-autonomo-2027/`, label: `Ver las decisiones de 2027`, text: `Revisa las decisiones fiscales que conviene tomar antes de fin de año para 2027.` },
};

/* ------------------------------------------------------------------ */
/* 6. VeriFactu en 2027                                                 */
/* ------------------------------------------------------------------ */

const VERIFACTU: BlogPost = {
  slug: `verifactu-2027`,
  title: `VeriFactu en 2027`,
  h1: `VeriFactu en 2027: qué plazos te afectan de verdad como autónomo`,
  metaTitle: `VeriFactu en 2027: qué fechas cambian y cuándo te afecta`,
  metaDescription: `VeriFactu no será obligatorio en 2027: la nueva fecha es el 6 de octubre de 2028. Qué cambió, cuándo llega la factura electrónica y qué hacer este año.`,
  lead: `VeriFactu no será obligatorio en 2027. Tras el Real Decreto-ley 43/2026, la Agencia Tributaria indica que los sistemas de facturación deben estar adaptados antes del 6 de octubre de 2028, la misma fecha para sociedades y autónomos. Las fechas de 2027 que circulan por internet quedaron superadas. Lo que sí empieza a contar en 2027 es la factura electrónica para las empresas más grandes.`,
  category: `facturacion`,
  keyword: { term: `verifactu 2027`, volume: 1900, consultedAt: DAY },
  publishedAt: DAY,
  reviewedAt: DAY,
  consultedAt: DAY,
  sections: [
    {
      heading: `Qué es VeriFactu, en dos frases`,
      body: [
        `El Reglamento de los sistemas informáticos de facturación (Real Decreto 1007/2023) exige que el programa con el que emites facturas registre cada una de forma que no se pueda alterar sin dejar rastro y que la factura lleve un código QR. En la modalidad VERI*FACTU, el programa envía además cada registro a la Agencia Tributaria en el momento.`,
        `Es una obligación sobre el programa con el que facturas, no un impuesto ni una declaración nueva. Si facturas con un programa o una aplicación, es ese sistema el que tiene que cumplir los requisitos.`,
      ],
    },
    {
      heading: `Por qué VeriFactu no es obligatorio en 2027`,
      body: [
        `El Real Decreto-ley 43/2026, publicado en el BOE el 25 de noviembre de 2026, modificó la disposición final cuarta del Real Decreto 1007/2023. En lugar de una fecha fija, el plazo de adaptación termina cuando vence el último plazo de la factura electrónica entre empresarios del Real Decreto 238/2026. Su preámbulo lo resume: la fecha límite de adaptación coincidirá con el transcurso del último plazo previsto.`,
        `La Agencia Tributaria lo concreta en su nota informativa: los obligados tributarios deberán tener adaptados sus sistemas antes del 6 de octubre de 2028. La nota no distingue entre sociedades y personas físicas. ${RDL_STATUS}`,
      ],
    },
    {
      heading: `Fechas de VeriFactu y de la factura electrónica`,
      body: [`VeriFactu y la factura electrónica son obligaciones distintas, pero sus calendarios ahora van juntos. Según la Agencia Tributaria:`],
      table: {
        caption: `Plazos de VeriFactu y de la factura electrónica entre empresarios`,
        head: [`Obligación`, `A quién afecta`, `Desde cuándo`],
        rows: [
          [`Orden HAC/1028/2026 (solución pública de factura electrónica)`, `Punto de partida de los plazos`, `En vigor desde el 6 de octubre de 2026`],
          [`Factura electrónica entre empresarios`, `Volumen de operaciones superior a 8 millones de euros`, `6 de octubre de 2027`],
          [`Factura electrónica entre empresarios`, `Resto de empresarios y profesionales, también autónomos`, `6 de octubre de 2028`],
          [`Sistemas de facturación adaptados (VeriFactu)`, `Todos los que facturan con un sistema informático`, `Antes del 6 de octubre de 2028`],
          [`Informar del estado de pago de las facturas electrónicas`, `Personas físicas y entidades en atribución de rentas`, `6 de octubre de 2029`],
        ],
      },
    },
    {
      heading: `Qué significa para un autónomo: dos fechas de 2028`,
      body: [
        `Si facturas menos de 8 millones de euros, que es el caso de casi todos los autónomos, en 2027 no tienes ninguna obligación nueva de VeriFactu ni de factura electrónica. Tus dos fechas son de 2028: antes del 6 de octubre, el programa de facturación adaptado; desde el 6 de octubre, emitir y recibir facturas electrónicas con tus clientes empresarios y profesionales. La obligación de informar del estado de pago llega un año después, en 2029.`,
        `Las facturas a particulares no entran en la obligación de factura electrónica entre empresarios. El detalle de esa obligación está en la guía de [factura electrónica obligatoria](/factura-electronica-obligatoria/).`,
      ],
    },
    {
      heading: `VeriFactu y factura electrónica no son lo mismo`,
      body: [
        `Se confunden porque ahora comparten fecha, pero resuelven cosas distintas. VeriFactu mira hacia dentro: cómo registra tu programa cada factura que emites, para que no se pueda borrar ni cambiar sin rastro. La factura electrónica mira hacia fuera: en qué formato envías y recibes las facturas con otras empresas, que deja de ser un PDF por correo para pasar a ser un documento estructurado.`,
        `Puedes necesitar las dos. Un autónomo que factura a empresas con un programa de facturación tendrá en 2028 un programa adaptado a VeriFactu que, además, emite factura electrónica. Uno que solo factura a particulares tendrá que fijarse en la primera, no en la segunda.`,
      ],
    },
    {
      heading: `Por qué ves fechas distintas en internet`,
      body: [
        `Muchas páginas se escribieron antes del 25 de noviembre de 2026, cuando el calendario de adaptación era otro. El Real Decreto-ley 43/2026 cambió la disposición final del Reglamento que fijaba esas fechas, así que los plazos de 2027 que aún circulan ya no son los vigentes. Comprueba siempre la fecha de publicación de lo que lees y acude a la nota de la Agencia Tributaria, que es la referencia oficial.`,
        `Hay una salvedad: el real decreto-ley tiene que ser convalidado por el Congreso. Si no lo fuera, habría que ver qué redacción queda vigente. En ese caso actualizaremos esta entrada en cuanto se publique en el BOE.`,
      ],
    },
    {
      heading: `Qué hacer en 2027`,
      steps: [
        `Sigue facturando con los requisitos de siempre: numeración correlativa, datos completos de las dos partes, IVA y, si eres profesional, la [retención](/glosario/retencion/). Puedes comprobar los importes con la [calculadora de factura con IVA e IRPF](/calculadora-factura/).`,
        `Si vas a cambiar de programa de facturación, pregunta al proveedor si está adaptado al Reglamento de los sistemas informáticos de facturación y si podrá emitir factura electrónica estructurada.`,
        `Desconfía de quien te diga que tienes que adaptarte ya con prisas: las fechas oficiales son de 2028.`,
        `Lleva tus [libros contables](/glosario/libros-contables-obligatorios/) al día y conserva las facturas. Eso no cambia con ninguna de estas normas.`,
      ],
      body: [`Sin urgencia, pero sin dejarlo para el verano de 2028:`],
    },
    {
      heading: `Nuestra app no emite facturas VeriFactu`,
      body: [
        `Nuestra app registra las facturas que emites y recibes para calcular tus impuestos y llevar tus libros. No es un programa de facturación ni emite facturas VeriFactu, así que no te la recomendamos para eso. Si emites facturas con un programa, la adaptación es cosa de ese programa.`,
        `Si un cambio de estas fechas se publica en el BOE, actualizaremos esta entrada y la guía de factura electrónica.`,
      ],
    },
  ],
  sources: [SRC.RDL43, SRC.AEAT_SIF, SRC.RD1007, SRC.RD238, SRC.AEAT_ORDEN_FE],
  relatedLinks: [
    { href: `/factura-electronica-obligatoria/`, label: `Factura electrónica obligatoria y VeriFactu` },
    { href: `/calculadora-factura/`, label: `Calculadora de factura con IVA e IRPF` },
    { href: `/glosario/factura-rectificativa/`, label: `Factura rectificativa` },
    { href: `/glosario/libros-contables-obligatorios/`, label: `Libros contables obligatorios` },
  ],
  relatedPosts: [`cierre-ano-fiscal-autonomos`, `declaraciones-enero-cuarto-trimestre`],
  cta: { href: `/factura-electronica-obligatoria/`, label: `Ver la guía de VeriFactu`, text: `Qué exige la factura electrónica, a quién y desde cuándo, con las fuentes oficiales.` },
};

/* ------------------------------------------------------------------ */
/* 7. Requerimiento de Hacienda                                         */
/* ------------------------------------------------------------------ */

const SRC_REQ = {
  LGT: { title: `Ley 58/2003, General Tributaria (arts. 66, 93, 99, 136 a 140, 203, 223 y 235)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2003-23186` },
  RGAT: { title: `Real Decreto 1065/2007, Reglamento general de gestión e inspección tributaria (arts. 87, 91 y 163)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2007-15984` },
  LPAC: { title: `Ley 39/2015, del Procedimiento Administrativo Común (arts. 14 y 43, notificaciones electrónicas)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2015-10565` },
};

const REQUERIMIENTO: BlogPost = {
  slug: `requerimiento-hacienda-autonomo`,
  title: `Requerimiento de Hacienda`,
  h1: `Requerimiento de Hacienda siendo autónomo: qué hacer y en qué plazo`,
  metaTitle: `Requerimiento de Hacienda a un autónomo: qué hacer`,
  metaDescription: `Te ha llegado un requerimiento de Hacienda: qué tipo de carta es, en qué plazo contestar, cómo pedir más tiempo y qué pasa si no le respondes.`,
  lead: `Un requerimiento no es una multa. Es la Agencia Tributaria pidiéndote papeles o una explicación, normalmente con diez días hábiles para contestar. Lo que hagas en esos diez días decide casi todo: una respuesta ordenada suele cerrar el asunto, y el silencio lo convierte en una liquidación o en una sanción.`,
  category: `plazos`,
  keyword: { term: `requerimiento hacienda`, volume: 260, consultedAt: `2026-12-05` },
  publishedAt: `2026-12-05`,
  reviewedAt: `2026-12-05`,
  consultedAt: `2026-12-05`,
  sections: [
    {
      heading: `Primero, mira qué te han enviado`,
      body: [
        `No todas las cartas de Hacienda son iguales y el título del documento te dice mucho. Las tres que más llegan a un autónomo son estas:`,
        `El requerimiento de información o de documentación te pide que aportes algo: facturas, contratos, extractos o el libro registro de ingresos y gastos. Puede referirse a tus propias declaraciones o a operaciones con terceros (artículo 93 de la Ley General Tributaria).`,
        `La comunicación de inicio de un procedimiento de comprobación limitada ya es más seria. Hacienda revisa una declaración concreta, por ejemplo el [modelo 303](/modelos/modelo-303/) de un trimestre o tu renta, y suele acompañar una lista de documentos. Si termina con una propuesta de liquidación, tienes un trámite de alegaciones antes de que sea definitiva (artículos 136 a 140).`,
        `La propuesta de liquidación o la liquidación provisional ya trae números: lo que Hacienda cree que debes pagar, con intereses. Aquí el margen es menor y conviene no dejar correr los plazos.`,
      ],
    },
    {
      heading: `El plazo: diez días hábiles desde que la abres`,
      body: [
        `El plazo habitual para atender un requerimiento es de diez días hábiles contados desde el día siguiente a la notificación; la carta lo dice expresamente. No cuentan sábados, domingos ni festivos nacionales.`,
        `Ojo con las notificaciones electrónicas. Si estás obligado a recibirlas o te diste de alta en ellas, tienes diez días naturales para abrirla en la sede o en la Dirección Electrónica Habilitada. Si no la abres, se da por notificada igualmente y el plazo de respuesta empieza a correr sin que lo sepas (artículo 43 de la Ley 39/2015). Como persona física puedes elegir el papel, salvo que ejerzas una profesión con colegiación obligatoria y actúes en ese ámbito (artículo 14).`,
        `Si necesitas más tiempo para reunir los papeles, pide la ampliación antes de que acabe el plazo. Hacienda puede concederte hasta la mitad del plazo inicial, es decir, cinco días hábiles más en un plazo de diez (artículo 91 del Reglamento de gestión e inspección). Pedirla el último día y por escrito es mejor que no pedirla.`,
      ],
    },
    {
      heading: `Cómo contestar sin complicarte`,
      steps: [
        `Lee qué te piden exactamente y de qué periodo. Contesta a eso y no a otra cosa.`,
        `Reúne los documentos y ordénalos en el mismo orden en que aparecen en el requerimiento.`,
        `Comprueba que lo que aportas cuadra con lo que declaraste. Si los [gastos deducibles](/gastos-deducibles-autonomos/) que restaste no tienen factura completa, mejor saberlo ahora.`,
        `Presenta la respuesta en la sede electrónica, en el trámite «Contestar requerimientos o presentar documentación», con el código seguro de verificación (CSV) o la referencia que aparece en la carta.`,
        `Guarda el justificante de presentación con fecha y hora.`,
      ],
      body: [
        `Una respuesta breve, completa y ordenada se tramita antes que un correo con cuarenta adjuntos sin explicar. Si un documento no existe, dilo y explica por qué; inventar o rehacer facturas a posteriori es mucho peor que reconocer un error.`,
      ],
    },
    {
      heading: `Qué pasa si no contestas`,
      body: [
        `No atender un requerimiento bien notificado es una infracción tributaria por resistencia u obstrucción (artículo 203 de la Ley General Tributaria). La multa empieza en 150 € la primera vez y sube a 300 € y a 600 € si vuelve a pasar, sin contar lo que pueda salir de la propia comprobación.`,
        `Además, Hacienda resolverá con lo que tenga. En una comprobación limitada eso suele significar que se eliminan los gastos o el IVA soportado que no has justificado y te llega una liquidación con intereses de demora. Y si de ahí sale una cuota a pagar, puede abrirse un expediente sancionador aparte.`,
        `Tampoco vale esperar a que prescriba. Hacienda tiene cuatro años para revisar cada declaración (artículo 66), contados desde el final del plazo para presentarla. Lo explicamos en [la prescripción de las deudas con Hacienda](/glosario/prescripcion-deudas-hacienda/).`,
      ],
    },
    {
      heading: `Los errores que más vemos`,
      body: [
        `El primero es contestar tarde porque la notificación estaba en la sede y nadie la miró. Si tienes notificaciones electrónicas, activa el aviso por correo y revisa la sede una vez por semana, igual que revisas el banco.`,
        `El segundo es mandar de más. Si te piden las facturas de gastos del segundo trimestre, aporta esas, no la contabilidad de todo el año. Cada papel que entregas sin que te lo pidan es una puerta abierta a nuevas preguntas.`,
        `El tercero es tratar la respuesta como un trámite. Lo que escribas queda en el expediente y se usa después en la liquidación y, si llega, en la sanción. Si reconoces un error, explica el motivo y, si puedes, corrígelo con una declaración complementaria antes de que lo haga Hacienda: el recargo es menor que la sanción.`,
        `Y el cuarto, dejar pasar el trámite de alegaciones de una propuesta de liquidación pensando que ya recurrirás después. Recurrir es posible, pero las alegaciones son la ocasión más barata de que Hacienda cambie de criterio y la que menos gente aprovecha.`,
      ],
    },
    {
      heading: `Si no estás de acuerdo con el resultado`,
      body: [
        `Si al final te llega una liquidación que no compartes, tienes un mes desde la notificación para presentar un recurso de reposición ante el mismo órgano (artículo 223) o una reclamación económico-administrativa ante el tribunal económico-administrativo (artículo 235). Son excluyentes: elige uno.`,
        `Antes de recurrir, revisa con calma si el error es tuyo. A veces lo más barato es pagar y corregir el criterio en las declaraciones siguientes, por ejemplo ajustando lo que separas cada trimestre con la calculadora de [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/).`,
      ],
      firmLine: {
        text: `Si el requerimiento se complica, hay una propuesta de liquidación o una sanción, lo lleva el área de Hacienda de Praetoria Abogados.`,
        path: `/abogado-hacienda-y-seguridad-social-en-valencia/`,
      },
    },
  ],
  sources: [SRC_REQ.LGT, SRC_REQ.RGAT, SRC_REQ.LPAC],
  relatedLinks: [
    { href: `/calendario-fiscal/`, label: `Calendario fiscal con todos los plazos` },
    { href: `/gastos-deducibles-autonomos/`, label: `Gastos deducibles de un autónomo` },
    { href: `/glosario/prescripcion-deudas-hacienda/`, label: `Prescripción de las deudas con Hacienda` },
    { href: `/autonomos/declaracion-trimestral/`, label: `Declaración trimestral de autónomos` },
  ],
  relatedPosts: [`declaraciones-enero-cuarto-trimestre`, `cierre-ano-fiscal-autonomos`],
  cta: { href: `/calendario-fiscal/`, label: `Ver tus próximos plazos`, text: `Muchos requerimientos empiezan por una declaración presentada tarde o con prisas. Tus fechas, en un calendario que puedes descargar.` },
};

export const BLOG_POSTS: BlogPost[] = [CIERRE, ENERO, GASTOS, REGULARIZACION, MODULOS, VERIFACTU, REQUERIMIENTO];
