/**
 * Glosario fiscal para autónomos (SEO-STRATEGY §3.3, cluster 8). Cada entrada abre con la definición
 * en una frase, cita el artículo que la sustenta y enlaza al pilar que la desarrolla. Solo fiscalidad
 * nacional: los términos de comercio internacional (OSS, IOSS, EORI...) son de European Commerce
 * Compliance y no entran aquí. Fuentes consultadas en el BOE el 30/11/2026.
 */
import { getParams } from "@cuadra/tax-engine";
import type { ContentSection } from "./tools";

export interface GlossaryEntry {
  slug: string;
  /** Término tal como se escribe en el H1 y en DefinedTerm. */
  term: string;
  metaTitle: string;
  metaDescription: string;
  /** Primera frase de la página; también es la descripción del DefinedTerm. */
  definition: string;
  sections: ContentSection[];
  /** Pilar que desarrolla el tema (enlace con ancla descriptiva). */
  pillar: { href: string; label: string };
  /** Otras páginas del sitio relacionadas (calculadoras, modelos, términos). */
  related: Array<{ href: string; label: string }>;
  sources: Array<{ title: string; url: string }>;
  updatedAt: string;
  /** Fecha (AAAA-MM-DD) de consulta de las fuentes si no es la general del glosario (GLOSSARY_CONSULTED). */
  consultedAt?: string;
}

export const GLOSSARY_PATH = `/glosario/`;
export const GLOSSARY_NAME = `Glosario fiscal para autónomos`;
export const GLOSSARY_UPDATED = `2026-11-30`;
export const GLOSSARY_CONSULTED = `2026-11-30`;

const P = getParams(2026);
const WH = P.irpf.professionalWithholdingRate;
const WH_NEW = P.irpf.professionalWithholdingNewRate;
const IVA = P.iva;
const M130 = P.modelo130.rate;
const HARD_RATE = P.irpf.edsHardToJustifyRate;
const HARD_CAP = P.irpf.edsHardToJustifyCap;
/** Porcentaje y tope sin la disposición adicional 67.ª (art. 30.2.ª del Reglamento del IRPF: 5 % y 2.000 €). */
const HARD_BASE = getParams(2025).irpf;
const DA67_ACTIVE = HARD_RATE !== HARD_BASE.edsHardToJustifyRate || HARD_CAP !== HARD_BASE.edsHardToJustifyCap;
const UPDATED = `2026-11-30`;

/** Importe en formato español con separador de miles (1.210; 1.050,50). */
function n(v: number): string {
  return new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v);
}

/** Ejemplos con una base de 1.000 €: la cuota de IVA y la retención salen de los tipos del motor. */
const BASE_EJ = 1000;
/** Recargo de equivalencia del tipo general, art. 161.1.º de la Ley del IVA. */
const RECARGO_GENERAL = 5.2;
const IVA_EJ = {
  cuota: (BASE_EJ * IVA.general) / 100,
  total: BASE_EJ + (BASE_EJ * IVA.general) / 100,
  divisor: new Intl.NumberFormat(`es-ES`, { minimumFractionDigits: 2 }).format(1 + IVA.general / 100),
};
const RET_EJ = {
  cuota: (BASE_EJ * WH) / 100,
  cobrar: BASE_EJ + IVA_EJ.cuota - (BASE_EJ * WH) / 100,
};

const SRC = {
  LIRPF: { title: `Ley 35/2006, del IRPF`, url: `https://www.boe.es/eli/es/l/2006/11/28/35/con` },
  RIRPF: { title: `Real Decreto 439/2007, Reglamento del IRPF`, url: `https://www.boe.es/eli/es/rd/2007/03/30/439/con` },
  LIVA: { title: `Ley 37/1992, del IVA`, url: `https://www.boe.es/eli/es/l/1992/12/28/37/con` },
  RIVA: { title: `Real Decreto 1624/1992, Reglamento del IVA`, url: `https://www.boe.es/eli/es/rd/1992/12/29/1624/con` },
  LGT: { title: `Ley 58/2003, General Tributaria`, url: `https://www.boe.es/eli/es/l/2003/12/17/58/con` },
  RF: { title: `Real Decreto 1619/2012, Reglamento de facturación`, url: `https://www.boe.es/eli/es/rd/2012/11/30/1619/con` },
  CCOM: { title: `Real Decreto de 22 de agosto de 1885, Código de Comercio`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-1885-6627` },
  PGC: { title: `Real Decreto 1514/2007, Plan General de Contabilidad`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2007-19884` },
  IAE: { title: `Real Decreto Legislativo 1175/1990, Tarifas e Instrucción del IAE`, url: `https://www.boe.es/eli/es/rdlg/1990/09/28/1175/con` },
  TRLRHL: { title: `Real Decreto Legislativo 2/2004, Ley Reguladora de las Haciendas Locales (art. 82)`, url: `https://www.boe.es/eli/es/rdlg/2004/03/05/2/con` },
  RDL43: { title: `Real Decreto-ley 43/2026, de 24 de noviembre`, url: `https://www.boe.es/eli/es/rdl/2026/11/24/43` },
  HAC1425: { title: `Orden HAC/1425/2025, de 9 de diciembre (módulos del IRPF y régimen simplificado del IVA para 2026)`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-2025-25272` },
};

const PILAR_IMPUESTOS = { href: `/autonomos/impuestos/`, label: `Qué impuestos paga un autónomo` };
const PILAR_GASTOS = { href: `/gastos-deducibles-autonomos/`, label: `Gastos deducibles de autónomos` };
const PILAR_ALTA = { href: `/alta-autonomo/`, label: `Cómo darse de alta como autónomo` };

export const GLOSSARY: GlossaryEntry[] = [
  {
    slug: `base-imponible`,
    term: `Base imponible`,
    metaTitle: `Base imponible: qué es y cómo se calcula`,
    metaDescription: `La base imponible es el importe sobre el que se aplica el tipo de un impuesto. Cómo se calcula en el IVA y en el IRPF, con un ejemplo.`,
    definition: `La base imponible es el importe sobre el que se aplica el tipo de gravamen de un impuesto para calcular la cuota.`,
    sections: [
      {
        heading: `En el IVA`,
        body: [
          `En el IVA, la base imponible es el importe total de la contraprestación de la operación, sin incluir el propio IVA (art. 78 de la Ley del IVA). Incluye, por ejemplo, los portes y los seguros que cargas en la factura, y se reduce con los descuentos concedidos después y debidamente justificados (art. 80). Con una factura de 1.000 € de base y un tipo del ${IVA.general} %, la cuota de IVA es de ${n(IVA_EJ.cuota)} € y el total, de ${n(IVA_EJ.total)} €.`,
          `Si solo tienes el total con IVA, la base se obtiene dividiendo entre ${IVA_EJ.divisor}: ${n(IVA_EJ.total)} € entre ${IVA_EJ.divisor} dan una base de ${n(BASE_EJ)} €. La [calculadora de IVA](/calculadora-iva/) lo hace con los tres tipos.`,
        ],
      },
      {
        heading: `En el IRPF`,
        body: [
          `En el IRPF, la base imponible se forma integrando y compensando las rentas del año (arts. 47 a 49 de la Ley del IRPF), separadas en base general y base del ahorro. De ella, tras las reducciones, sale la base liquidable (art. 50), a la que se aplica la escala. En la parte de actividad de un autónomo, esa renta es el [rendimiento neto](/glosario/rendimiento-neto/).`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/calculadora-iva/`, label: `Calculadora de IVA` },
      { href: `/calculadora-factura/`, label: `Calculadora de factura con IVA e IRPF` },
      { href: `/glosario/cuota-tributaria/`, label: `Cuota tributaria` },
    ],
    sources: [SRC.LIVA, SRC.LIRPF],
    updatedAt: UPDATED,
  },
  {
    slug: `cuota-tributaria`,
    term: `Cuota tributaria`,
    metaTitle: `Cuota tributaria: qué es y cómo se calcula`,
    metaDescription: `La cuota tributaria resulta de aplicar el tipo a la base de un impuesto. Diferencia entre cuota íntegra, líquida y diferencial, con ejemplo.`,
    definition: `La cuota tributaria es la cantidad que resulta de aplicar el tipo de gravamen a la base de un impuesto, o una cantidad fija, y que se reduce con deducciones y pagos a cuenta hasta llegar a lo que pagas.`,
    sections: [
      {
        heading: `Cuota íntegra, líquida y diferencial`,
        body: [
          `La Ley General Tributaria distingue tres escalones (art. 56). La cuota íntegra se obtiene aplicando el tipo de gravamen a la base liquidable, o según una cantidad fija. La cuota líquida es la íntegra tras aplicar las deducciones, bonificaciones y demás ajustes de cada impuesto. La cuota diferencial es la líquida menos las deducciones, los pagos fraccionados, las retenciones y los ingresos a cuenta: es lo que sale a pagar o a devolver.`,
        ],
      },
      {
        heading: `Un ejemplo en el IVA`,
        body: [
          `La cuota de una factura con 1.000 € de [base imponible](/glosario/base-imponible/) al ${IVA.general} % es de ${n(IVA_EJ.cuota)} €. La cuota del trimestre en el [modelo 303](/modelos/modelo-303/) es la suma de las cuotas repercutidas menos la de las cuotas soportadas deducibles.`,
        ],
      },
      {
        heading: `No es la cuota de autónomos`,
        body: [
          `Aunque se llamen igual, la cuota de autónomos es la cotización mensual a la Seguridad Social, no una cuota tributaria. Puedes calcularla en la [calculadora de cuota de autónomos](/cuota-autonomos/).`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/simulador-irpf/`, label: `Simulador de IRPF` },
      { href: `/glosario/base-imponible/`, label: `Base imponible` },
      { href: `/glosario/saldo-deudor-y-acreedor/`, label: `Saldo deudor y acreedor` },
    ],
    sources: [SRC.LGT, SRC.LIVA],
    updatedAt: UPDATED,
  },
  {
    slug: `devengo`,
    term: `Devengo`,
    metaTitle: `Devengo: qué es y cuándo se produce en IVA e IRPF`,
    metaDescription: `El devengo es el momento en que nace la obligación tributaria. Cuándo se devenga el IVA de una factura, criterio de caja y devengo del IRPF.`,
    definition: `El devengo es el momento en que se entiende realizado el hecho imponible y nace la obligación tributaria principal (art. 21 de la Ley General Tributaria).`,
    sections: [
      {
        heading: `Devengo del IVA`,
        body: [
          `En el IVA, las entregas de bienes se devengan cuando se ponen a disposición del adquirente y las prestaciones de servicios, cuando se prestan (art. 75.Uno de la Ley del IVA). En alquileres y suministros, cuando es exigible cada pago. Lo que cuenta es la fecha de la operación y no la del cobro: un servicio prestado en diciembre y cobrado en enero se declara en el cuarto trimestre.`,
        ],
      },
      {
        heading: `La excepción del criterio de caja`,
        body: [
          `Si te acoges al régimen especial del criterio de caja, el IVA se devenga al cobrar, o el 31 de diciembre del año siguiente a la operación si no has cobrado (art. 163 terdecies). Puedes aplicarlo si tu volumen de operaciones del año anterior no superó los 2.000.000 € (art. 163 decies).`,
        ],
      },
      {
        heading: `Devengo del IRPF`,
        body: [
          `El IRPF se devenga el 31 de diciembre de cada año (art. 12.2 de la Ley del IRPF). Los rendimientos de actividades económicas se imputan a cada ejercicio según las normas del Impuesto sobre Sociedades (art. 14.1.b). Los plazos para presentar cada modelo están en el [calendario fiscal](/calendario-fiscal/).`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
      { href: `/glosario/iva-devengado/`, label: `IVA devengado y deducible` },
      { href: `/calendario-fiscal/`, label: `Calendario fiscal` },
    ],
    sources: [SRC.LGT, SRC.LIVA, SRC.LIRPF],
    updatedAt: UPDATED,
  },
  {
    slug: `iva-devengado`,
    term: `IVA devengado`,
    metaTitle: `IVA devengado: qué es y diferencia con el deducible`,
    metaDescription: `IVA devengado: el que nace con tus ventas y declaras en el 303 aunque no hayas cobrado. Diferencia con el repercutido, el soportado y el deducible.`,
    definition: `El IVA devengado es el impuesto que corresponde a las ventas y servicios que has realizado en un periodo: nace en el momento del devengo de cada operación (art. 75 de la Ley del IVA) y lo declaras en el modelo 303 de ese trimestre aunque tu cliente todavía no te haya pagado.`,
    sections: [
      {
        heading: `IVA devengado, repercutido, soportado y deducible`,
        body: [`Son cuatro palabras que aparecen en cada [modelo 303](/modelos/modelo-303/). Dos miran a tus ventas y dos a tus compras:`],
        bullets: [
          `Devengado: el IVA de tus operaciones del periodo, el que debes a Hacienda. Nace cuando prestas el servicio o entregas el bien, no cuando cobras (art. 75.Uno).`,
          `Repercutido: el IVA que cargas a tu cliente en la factura (art. 88). Casi siempre coincide con el devengado.`,
          `Soportado: el IVA que te cobran tus proveedores en las facturas de compras y gastos.`,
          `Deducible: la parte del soportado que puedes restar porque el gasto está afectado a tu actividad y tienes factura (arts. 92 a 99). No todo el IVA soportado es deducible.`,
        ],
      },
      {
        heading: `Cuándo el devengado no coincide con el repercutido`,
        body: [
          `En la mayoría de facturas son la misma cifra, pero hay casos en los que devengas IVA sin repercutirlo o antes de facturar:`,
        ],
        bullets: [
          `[Inversión del sujeto pasivo](/glosario/inversion-del-sujeto-pasivo/): tu proveedor te factura sin IVA y eres tú quien declara el IVA devengado (y, si tienes derecho, lo deduces en la misma declaración).`,
          `Anticipos: si cobras por adelantado, el IVA se devenga en ese cobro por la parte cobrada (art. 75.Dos), aunque el trabajo se haga después.`,
          `Autoconsumo: si te quedas para uso particular un bien de tu negocio, devengas IVA aunque no haya factura a un cliente (art. 9.1.º).`,
        ],
      },
      {
        heading: `Ejemplo: cuánto ingresas en el 303`,
        body: [
          `Un diseñador autónomo factura ${n(2000)} € más IVA en el trimestre y paga ${n(500)} € más IVA en gastos de la actividad. Su IVA devengado es ${n((2000 * IVA.general) / 100)} € (el ${IVA.general} % de ${n(2000)} €) y su IVA deducible, ${n((500 * IVA.general) / 100)} €. En el modelo 303 ingresa la diferencia: ${n(((2000 - 500) * IVA.general) / 100)} €. Si el resultado sale negativo, lo compensa en los trimestres siguientes o, en el último del año, puede pedir la devolución.`,
          `Haz tus números con la [calculadora de IVA](/calculadora-iva/) o directamente con el simulador del [modelo 303](/modelos/modelo-303/).`,
        ],
      },
      {
        heading: `En qué trimestre se declara y si cuenta para el IRPF`,
        body: [
          `Se declara en el trimestre del devengo: una factura de diciembre cobrada en febrero va en el 303 del cuarto trimestre. La excepción es el criterio de caja, en el que el IVA se devenga al cobrar (lo explicamos en [devengo](/glosario/devengo/)).`,
          `En el IRPF en estimación directa, el IVA devengado no se suma a tus ingresos cuando lo declaras en el 303, que es lo habitual en el régimen general: lo cobras por cuenta de Hacienda y tus ingresos se anotan sin IVA. Si estás en un régimen especial en el que no declaras ese IVA, como el recargo de equivalencia, sí forma parte de tus ingresos.`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
      { href: `/calculadora-iva/`, label: `Calculadora de IVA` },
      { href: `/glosario/devengo/`, label: `Devengo` },
      { href: `/glosario/prorrata-de-iva/`, label: `Prorrata de IVA` },
    ],
    sources: [
      SRC.LIVA,
      {
        title: `Agencia Tributaria, Manual práctico de IRPF 2025: IVA devengado en estimación directa`,
        url: `https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c07-rendimientos-actividades-economicas-estimacion-directa/fase-1-determinacion-rendimiento-neto/ingresos-integros-computables/iva-devengado.html`,
      },
    ],
    updatedAt: `2026-12-08`,
    consultedAt: `2026-12-08`,
  },
  {
    slug: `saldo-deudor-y-acreedor`,
    term: `Saldo deudor y saldo acreedor`,
    metaTitle: `Saldo deudor y saldo acreedor: qué significan`,
    metaDescription: `Saldo deudor: el debe supera al haber; saldo acreedor, al revés. Qué significan en contabilidad y en tus declaraciones de IVA e IRPF.`,
    definition: `El saldo deudor es el resultado de una cuenta cuando el debe supera al haber, y el saldo acreedor, cuando el haber supera al debe.`,
    sections: [
      {
        heading: `En contabilidad`,
        body: [
          `Los gastos (grupo 6 del Plan General de Contabilidad) tienen normalmente saldo deudor y los ingresos (grupo 7), saldo acreedor; al cierre del ejercicio se saldan para obtener el resultado. Si llevas solo libros registro, como la mayoría de los autónomos, no necesitas cuadrar debe y haber, pero el término aparece en cuanto trabajas con una gestoría.`,
        ],
      },
      {
        heading: `En tus impuestos`,
        body: [
          `En las declaraciones se habla de un resultado a ingresar, que es lo que debes a Hacienda, o de un saldo a tu favor. En el IVA, si las cuotas soportadas superan a las repercutidas en un trimestre, el exceso lo compensas en las declaraciones siguientes durante cuatro años o, cuando proceda, pides su devolución (art. 99.Cinco de la Ley del IVA). En el IRPF, una cuota diferencial negativa sale a devolver (art. 56.6 de la Ley General Tributaria).`,
          `En el [modelo 303](/modelos/modelo-303/) puedes ver cómo se presenta el resultado del trimestre: a ingresar, a compensar o a devolver.`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
      { href: `/glosario/cuota-tributaria/`, label: `Cuota tributaria` },
    ],
    sources: [SRC.PGC, SRC.LIVA, SRC.LGT],
    updatedAt: UPDATED,
  },
  {
    slug: `prescripcion-deudas-hacienda`,
    term: `Prescripción de deudas con Hacienda`,
    metaTitle: `Cuándo prescriben las deudas con Hacienda: plazo y cómputo`,
    metaDescription: `A los cuatro años prescribe el derecho de Hacienda a liquidar y cobrar una deuda, y el tuyo a pedir devoluciones. Cómo se cuenta y qué lo interrumpe.`,
    definition: `La prescripción tributaria es la pérdida de un derecho por el paso del tiempo: a los cuatro años, Hacienda ya no puede liquidar ni cobrar una deuda tributaria, ni tú pedir una devolución, si el plazo no se ha interrumpido.`,
    sections: [
      {
        heading: `Qué prescribe a los cuatro años`,
        body: [`El art. 66 de la Ley General Tributaria fija un plazo de cuatro años para cuatro derechos:`],
        bullets: [
          `El de la Administración para determinar la deuda mediante liquidación.`,
          `El de la Administración para exigir el pago de las deudas liquidadas y autoliquidadas.`,
          `El tuyo para solicitar devoluciones tributarias, de ingresos indebidos y del coste de las garantías.`,
          `El tuyo para obtener esas devoluciones.`,
        ],
      },
      {
        heading: `Cuándo empieza a contar`,
        body: [
          `Para el derecho a liquidar, el plazo empieza el día siguiente a aquel en que termina el plazo reglamentario para presentar la declaración o autoliquidación (art. 67.1). Si el plazo de una declaración terminó el 20 de abril de 2026, el cómputo empieza el 21 de abril de 2026. Para el derecho a exigir el pago, empieza el día siguiente a que acabe el plazo de pago en periodo voluntario.`,
        ],
      },
      {
        heading: `Qué interrumpe el plazo`,
        body: [
          `Cualquier acción de la Administración realizada con conocimiento formal del obligado, un recurso o reclamación, o una actuación tuya dirigida a liquidar o pagar la deuda interrumpen la prescripción, y el cómputo vuelve a empezar desde cero (art. 68.1, 68.2 y 68.6). Por eso conviene revisar el expediente antes de dar una deuda por prescrita.`,
        ],
      },
      {
        heading: `Otros plazos que conviene conocer`,
        body: [
          `El derecho a comprobar bases imponibles negativas o deducciones pendientes de aplicar prescribe a los diez años (art. 66 bis de la Ley General Tributaria). Y debes conservar los justificantes durante el plazo máximo de prescripción (art. 68.1 del Reglamento del IRPF); los empresarios, además, guardan libros y documentación seis años desde el último asiento (art. 30 del Código de Comercio). Si tienes dudas sobre una notificación, mira los [servicios](/servicios/) de requerimientos y recursos.`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/glosario/libros-contables-obligatorios/`, label: `Libros contables obligatorios` },
      { href: `/baja-autonomo/`, label: `Cómo darse de baja como autónomo` },
      { href: `/servicios/`, label: `Servicios fiscales y jurídicos` },
    ],
    sources: [SRC.LGT, SRC.RIRPF, SRC.CCOM],
    updatedAt: UPDATED,
  },
  {
    slug: `libros-contables-obligatorios`,
    term: `Libros contables obligatorios`,
    metaTitle: `Libros contables obligatorios para autónomos`,
    metaDescription: `Qué libros debe llevar un autónomo: libros registro del IRPF según actividad y método, libros del IVA y Diario mercantil. Cuánto tiempo guardarlos.`,
    definition: `Los libros contables obligatorios son los registros en los que una persona que trabaja por cuenta propia debe anotar ingresos, gastos y bienes de inversión; cuáles son depende de su actividad y de su método de estimación.`,
    sections: [
      {
        heading: `Libros del IRPF en estimación directa`,
        body: [`El art. 68 del Reglamento del IRPF distingue por tipo de actividad:`],
        bullets: [
          `Actividad empresarial mercantil en modalidad normal: contabilidad ajustada al Código de Comercio, con libro Diario y libro de Inventarios y Cuentas anuales (art. 68.2 del Reglamento y art. 25 del Código de Comercio).`,
          `Actividad empresarial no mercantil o en modalidad simplificada: libro registro de ventas e ingresos, de compras y gastos y de bienes de inversión (art. 68.3 y 68.4).`,
          `Actividad profesional, en cualquier modalidad: libro registro de ingresos, de gastos, de bienes de inversión y de provisiones de fondos y suplidos (art. 68.5).`,
          `Módulos: conservar las facturas emitidas y recibidas, ordenadas por fechas y agrupadas por trimestres, y los justificantes de los módulos; con amortizaciones, libro de bienes de inversión (art. 68.6 y 68.7).`,
        ],
      },
      {
        heading: `Libros del IVA`,
        body: [
          `Además, los empresarios y profesionales llevan los libros registro del IVA: facturas expedidas, facturas recibidas, bienes de inversión y, si realizas esas operaciones, determinadas operaciones intracomunitarias (art. 62.1 del Reglamento del IVA). Los regímenes simplificado, de agricultura y de recargo de equivalencia tienen reglas propias (art. 62.2).`,
        ],
      },
      {
        heading: `Cuánto tiempo guardarlos`,
        body: [
          `Los empresarios conservan libros, correspondencia y justificantes seis años desde el último asiento (art. 30 del Código de Comercio). En el IRPF debes guardar los justificantes durante el plazo máximo de prescripción (art. 68.1 del Reglamento), que con carácter general es de [cuatro años](/glosario/prescripcion-deudas-hacienda/).`,
        ],
      },
    ],
    pillar: PILAR_GASTOS,
    related: [
      { href: `/calculadora-factura/`, label: `Calculadora de factura con IVA e IRPF` },
      { href: `/glosario/estimacion-directa-simplificada/`, label: `Estimación directa simplificada` },
      { href: `/glosario/regimen-de-modulos/`, label: `Régimen de módulos` },
    ],
    sources: [SRC.RIRPF, SRC.RIVA, SRC.CCOM, SRC.LGT],
    updatedAt: UPDATED,
  },
  {
    slug: `retencion`,
    term: `Retención`,
    metaTitle: `Retención de IRPF: qué es y quién la practica`,
    metaDescription: `La retención es el adelanto de IRPF que descuenta quien te paga. Quién está obligado a retener, cuándo y cómo se ve en una factura, con un ejemplo.`,
    definition: `La retención es la parte de un pago que quien paga descuenta y entrega a Hacienda como adelanto del IRPF de quien cobra.`,
    sections: [
      {
        heading: `La retención en las facturas de un autónomo`,
        body: [
          `Si eres profesional y tu cliente es una empresa, una entidad u otro autónomo o profesional que te paga en el ejercicio de su actividad, te retiene en cada factura el ${WH} % de la base, sin contar el IVA; un particular no retiene (art. 76.1 del Reglamento del IRPF). Durante el año de inicio de la actividad profesional y los dos siguientes, el tipo es del ${WH_NEW} % si no ejerciste actividad profesional el año anterior y se lo comunicas por escrito al pagador (art. 95.1 del Reglamento del IRPF). Las retenciones son pagos a cuenta del impuesto (art. 99 de la Ley del IRPF).`,
        ],
      },
      {
        heading: `Un ejemplo`,
        body: [
          `Una factura de ${n(BASE_EJ)} € más ${n(IVA_EJ.cuota)} € de IVA con una retención del ${WH} % (${n(RET_EJ.cuota)} €) deja un total a cobrar de ${n(RET_EJ.cobrar)} €. Tu cliente ingresa esos ${n(RET_EJ.cuota)} € en Hacienda a tu nombre, y tú los restas después en el [modelo 130](/modelos/modelo-130/) y en la declaración de la renta. Pruébalo con la [calculadora de factura con IVA e IRPF](/calculadora-factura/).`,
        ],
      },
      {
        heading: `Cuando retienes tú`,
        body: [
          `Los contribuyentes que ejercen actividades económicas están obligados a retener cuando pagan rentas sujetas a retención en el ejercicio de su actividad (art. 76.1.b del Reglamento). Es el caso de los sueldos de tus trabajadores, de los honorarios de profesionales y del alquiler de un local, donde el tipo es del ${P.retenciones.rentalRate} % sobre el importe sin IVA (art. 100). Se ingresa en los modelos 111 y 115 en los primeros 20 días naturales de abril, julio, octubre y enero (art. 108).`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/calculadora-factura/`, label: `Calculadora de factura con IVA e IRPF` },
      { href: `/modelos/modelo-130/`, label: `Modelo 130` },
      { href: `/calculadora-autonomos/`, label: `Calculadora de autónomos` },
    ],
    sources: [SRC.LIRPF, SRC.RIRPF],
    updatedAt: UPDATED,
  },
  {
    slug: `recargo-de-equivalencia`,
    term: `Recargo de equivalencia`,
    metaTitle: `Recargo de equivalencia: qué es y a quién se aplica`,
    metaDescription: `El recargo de equivalencia es el régimen del IVA de los comerciantes minoristas: tipos, requisitos y por qué no presentas el 303 por esas ventas.`,
    definition: `El recargo de equivalencia es un régimen especial del IVA para comerciantes minoristas personas físicas, en el que el IVA se paga mediante un recargo que añade el proveedor y el comerciante no liquida el impuesto por esas ventas.`,
    sections: [
      {
        heading: `Cómo funciona`,
        body: [
          `Tu proveedor te repercute el IVA y, además, el recargo (art. 154.Uno de la Ley del IVA). Tú vendes al público cobrando solo el IVA, sin añadir recargo (art. 154.Tres), y no tienes que liquidar ni ingresar el IVA de esas ventas en el modelo 303 (art. 154.Dos). A cambio, no puedes deducir el IVA que soportas en lo que uses para esa actividad. No es lo mismo que los recargos por presentar una declaración fuera de plazo.`,
        ],
      },
      {
        heading: `Tipos del recargo`,
        body: [`El recargo se calcula sobre la misma base imponible que el IVA (art. 160), con estos tipos (art. 161):`],
        table: {
          caption: `Tipos del recargo de equivalencia`,
          head: [`Compra sujeta a`, `Recargo`],
          rows: [
            [`Tipo general (${IVA.general} %)`, `${RECARGO_GENERAL.toString().replace(`.`, `,`)} %`],
            [`Tipo reducido (${IVA.reduced} %)`, `1,4 %`],
            [`Tipo superreducido (${IVA.superReduced} %)`, `0,5 %`],
            [`Labores del tabaco`, `1,75 %`],
          ],
        },
        bullets: [`Ejemplo: una compra de mercancía por ${n(BASE_EJ)} € lleva ${n(IVA_EJ.cuota)} € de IVA y ${n((BASE_EJ * RECARGO_GENERAL) / 100)} € de recargo (el ${RECARGO_GENERAL.toString().replace(`.`, `,`)} % de ${n(BASE_EJ)}), en total ${n(IVA_EJ.total + (BASE_EJ * RECARGO_GENERAL) / 100)} €.`],
      },
      {
        heading: `Quién entra`,
        body: [
          `Comerciantes minoristas que son personas físicas y entregan bienes sin transformarlos, y cuyas ventas del año anterior a consumidores finales superaron el 80 % del total, con excepciones (art. 149). Si además realizas otras actividades sujetas a IVA, el comercio minorista es un sector diferenciado (art. 148.Dos).`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
      { href: `/calculadora-iva/`, label: `Calculadora de IVA` },
      { href: `/glosario/prorrata-de-iva/`, label: `Prorrata de IVA` },
    ],
    sources: [SRC.LIVA, SRC.RIVA],
    updatedAt: UPDATED,
  },
  {
    slug: `prorrata-de-iva`,
    term: `Prorrata de IVA`,
    metaTitle: `Prorrata de IVA: qué es y cómo se calcula`,
    metaDescription: `La prorrata limita el IVA soportado que puedes deducir si haces operaciones con y sin derecho a deducir. Prorrata general y especial, con ejemplo.`,
    definition: `La prorrata de IVA es la regla que limita el IVA soportado que puedes deducir cuando realizas a la vez operaciones que dan derecho a deducir y otras que no, como las exentas (art. 102 de la Ley del IVA).`,
    sections: [
      {
        heading: `Prorrata general`,
        body: [
          `Se aplica por defecto. El porcentaje de deducción es el cociente entre el importe anual de las operaciones que dan derecho a deducir (numerador) y el de todas las operaciones, incluidas las que no dan derecho (denominador), multiplicado por 100 y redondeado a la unidad superior (art. 104.Dos).`,
          `Ejemplo: si en el año has facturado 60.000 € en operaciones que dan derecho a deducir y 40.000 € en operaciones exentas, la prorrata es del 60 %. De 1.000 € de IVA soportado deducible, puedes deducir 600 €.`,
        ],
      },
      {
        heading: `Cómo se aplica durante el año`,
        body: [
          `Durante el año se aplica el porcentaje definitivo del año anterior (art. 105.Uno), y en la última declaración del año calculas el definitivo y regularizas (art. 105.Cuatro). No se computan en el impuesto soportado las cuotas que no son deducibles por los arts. 95 y 96 (art. 104.Uno).`,
        ],
      },
      {
        heading: `Prorrata especial`,
        body: [
          `Se aplica si optas por ella en los plazos que fije el reglamento o si, en un año, lo que deduces con la general supera en un 10 % o más lo que resultaría con la especial (art. 103.Dos). Con la especial, las cuotas de bienes y servicios usados solo en operaciones con derecho a deducir se deducen íntegramente, las de los usados solo en operaciones sin derecho no se deducen, y las de uso mixto se deducen en proporción (art. 106.Uno).`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
      { href: `/calculadora-iva/`, label: `Calculadora de IVA` },
      { href: `/glosario/recargo-de-equivalencia/`, label: `Recargo de equivalencia` },
    ],
    sources: [SRC.LIVA],
    updatedAt: UPDATED,
  },
  {
    slug: `rendimiento-neto`,
    term: `Rendimiento neto`,
    metaTitle: `Rendimiento neto: qué es y cómo se calcula`,
    metaDescription: `El rendimiento neto es el beneficio fiscal de tu actividad: ingresos menos gastos deducibles. Cómo se calcula y para qué sirve en el 130 y la renta.`,
    definition: `El rendimiento neto es el beneficio fiscal de una actividad económica: los ingresos íntegros menos los gastos deducibles, calculado con las reglas del IRPF.`,
    sections: [
      {
        heading: `Cómo se calcula`,
        body: [
          `El rendimiento neto de las actividades económicas se determina según las normas del Impuesto sobre Sociedades, con las reglas especiales del art. 28 y del art. 30 de la Ley del IRPF para la estimación directa, o del art. 31 para la estimación objetiva. Los rendimientos íntegros son los que proceden de ordenar por cuenta propia medios de producción y recursos humanos para intervenir en la producción o distribución de bienes o servicios (art. 27).`,
          `Ejemplo: si facturas 30.000 € sin IVA y tus gastos deducibles, incluida la cuota de autónomos, suman 8.000 €, tu rendimiento neto antes de reducciones es de 22.000 €. En la [estimación directa simplificada](/glosario/estimacion-directa-simplificada/) se resta además el porcentaje de gastos de difícil justificación.`,
        ],
      },
      {
        heading: `Para qué sirve`,
        body: [
          `Es la base del pago fraccionado del [modelo 130](/modelos/modelo-130/), el ${M130} % del rendimiento neto acumulado del año, y la parte de actividad de tu base imponible en la renta. La cuota de autónomos se fija con tus rendimientos netos según las reglas de la Seguridad Social, que no coinciden del todo con las del IRPF: míralo en la [calculadora de cuota de autónomos](/cuota-autonomos/).`,
        ],
      },
    ],
    pillar: PILAR_GASTOS,
    related: [
      { href: `/calculadora-autonomos/`, label: `Calculadora de autónomos` },
      { href: `/modelos/modelo-130/`, label: `Modelo 130` },
      { href: `/glosario/base-imponible/`, label: `Base imponible` },
    ],
    sources: [SRC.LIRPF, SRC.RIRPF],
    updatedAt: UPDATED,
  },
  {
    slug: `estimacion-directa-simplificada`,
    term: `Estimación directa simplificada`,
    metaTitle: `Estimación directa simplificada: requisitos y límites`,
    metaDescription: `La estimación directa simplificada calcula el rendimiento neto con tabla de amortización y gastos de difícil justificación. Límite, renuncia y libros.`,
    definition: `La estimación directa simplificada es la modalidad del método de estimación directa del IRPF en la que el rendimiento neto se calcula como ingresos menos gastos con tres simplificaciones: una tabla de amortización, un porcentaje de gastos de difícil justificación y libros registro más sencillos.`,
    sections: [
      {
        heading: `Quién puede aplicarla`,
        body: [
          `Los contribuyentes cuyo importe neto de la cifra de negocios del año anterior no supera 600.000 €, que no estén en estimación objetiva y que no hayan renunciado (art. 30.1 de la Ley del IRPF y art. 28 del Reglamento). Si no ejerciste actividad el año anterior se aplica salvo renuncia, y si la iniciaste, la cifra de negocios se eleva al año (art. 28.2).`,
        ],
      },
      {
        heading: `Renuncia y exclusión`,
        body: [
          `La renuncia se hace en diciembre del año anterior y vale como mínimo tres años (art. 29.1 del Reglamento). Superar el límite te excluye desde el año siguiente, y tanto la renuncia como la exclusión te llevan a la modalidad normal durante los tres años siguientes (art. 29.2 y 29.3).`,
        ],
      },
      {
        heading: `Qué cambia en el cálculo`,
        body: [`Respecto a la modalidad normal, el art. 30 del Reglamento y el art. 68 establecen estas particularidades:`],
        bullets: [
          `Las amortizaciones son lineales, según la tabla simplificada oficial.`,
          `Las provisiones y los gastos de difícil justificación se cuantifican con un porcentaje del ${HARD_BASE.edsHardToJustifyRate} % sobre el rendimiento neto, con un máximo de ${n(HARD_BASE.edsHardToJustifyCap)} € al año.${DA67_ACTIVE ? ` Para 2026, la disposición adicional 67.ª de la Ley del IRPF, añadida por el Real Decreto-ley 43/2026, lo sube al ${HARD_RATE} % con un tope de ${n(HARD_CAP)} €, pendiente de convalidación.` : ``}`,
          `Los libros son los de ventas e ingresos, compras y gastos y bienes de inversión (art. 68.4); en actividades profesionales, los cuatro libros del art. 68.5.`,
        ],
      },
    ],
    pillar: PILAR_GASTOS,
    related: [
      { href: `/calculadora-autonomos/`, label: `Calculadora de autónomos` },
      { href: `/modelos/modelo-130/`, label: `Modelo 130` },
      { href: `/glosario/rendimiento-neto/`, label: `Rendimiento neto` },
    ],
    sources: [SRC.LIRPF, SRC.RIRPF, SRC.RDL43],
    updatedAt: UPDATED,
  },
  {
    slug: `regimen-de-modulos`,
    term: `Régimen de módulos`,
    metaTitle: `Régimen de módulos: qué es y quién puede aplicarlo`,
    metaDescription: `El régimen de módulos calcula el rendimiento neto con datos objetivos, no con tus facturas. Quién puede aplicarlo, límites hasta 2027 y pagos del 4 %.`,
    definition: `El régimen de módulos, o estimación objetiva por signos, índices o módulos, es el método del IRPF en el que el rendimiento neto se calcula a partir de datos objetivos de la actividad y no de lo que realmente se factura y se gasta.`,
    sections: [
      {
        heading: `Cómo se calcula`,
        body: [
          `El método se basa en módulos objetivos como el volumen de operaciones, el número de trabajadores, el importe de las compras, la superficie de las explotaciones o los activos fijos utilizados (art. 31.1.4.ª de la Ley del IRPF). Se aplica solo a determinadas actividades, y los módulos los aprueba cada año el Ministerio de Hacienda mediante una orden: para 2026, la Orden HAC/1425/2025.`,
        ],
      },
      {
        heading: `Límites para aplicarlo`,
        body: [
          `No puedes usarlo si determinas el rendimiento de alguna actividad por estimación directa, ni si en el año anterior superaste ciertos límites (art. 31.1.3.ª). Para los ejercicios 2016 a 2027, la disposición transitoria 32.ª fija esos límites en 250.000 € de rendimientos íntegros (125.000 € los correspondientes a operaciones facturadas a empresarios o profesionales) y 250.000 € de compras.`,
        ],
      },
      {
        heading: `Pago fraccionado y renuncia`,
        body: [
          `El pago fraccionado trimestral, que se presenta con el [modelo 131](/modelos/modelo-131/), es el 4 % del rendimiento neto, el 3 % si la actividad tiene una sola persona asalariada y el 2 % si no tiene personal (art. 101.11.b de la Ley del IRPF). Si renuncias o te excluyen, tributas por estimación directa durante los tres años siguientes (art. 31.1.5.ª). En módulos, la obligación se limita a conservar las facturas y los justificantes de los módulos, con algún libro registro en ciertos casos (art. 68.6 y 68.7 del Reglamento).`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/glosario/estimacion-directa-simplificada/`, label: `Estimación directa simplificada` },
      { href: `/glosario/libros-contables-obligatorios/`, label: `Libros contables obligatorios` },
      { href: `/autonomo-o-sociedad-limitada/`, label: `Autónomo o sociedad limitada` },
      { href: `/modelos/modelo-131/`, label: `Modelo 131: pago fraccionado en módulos` },
    ],
    sources: [SRC.LIRPF, SRC.RIRPF, SRC.RDL43, SRC.HAC1425],
    updatedAt: UPDATED,
  },
  {
    slug: `inversion-del-sujeto-pasivo`,
    term: `Inversión del sujeto pasivo`,
    metaTitle: `Inversión del sujeto pasivo: qué es y cuándo se aplica`,
    metaDescription: `En la inversión del sujeto pasivo declara el IVA quien compra, no quien vende. Casos nacionales: obras y subcontratas, chatarra, oro y móviles.`,
    definition: `La inversión del sujeto pasivo es la regla del IVA por la que no repercute el impuesto quien vende o presta el servicio, sino que lo declara y lo ingresa el empresario o profesional que lo recibe (art. 84.Uno.2.º de la Ley del IVA).`,
    sections: [
      {
        heading: `Cuándo se aplica entre empresarios establecidos en España`,
        body: [
          `Esta entrada trata solo de operaciones entre empresarios y profesionales establecidos en España. Los supuestos más habituales del art. 84.Uno.2.º son:`,
        ],
        bullets: [
          `Ejecuciones de obra, con o sin materiales, y cesiones de personal para urbanizar terrenos o construir o rehabilitar edificaciones, cuando el destinatario es el promotor, el contratista principal u otro subcontratista (letra f).`,
          `Entregas de chatarra, desechos de fundición, plástico, papel, cartón o vidrio y productos semielaborados de metales no férricos (letra c).`,
          `Entregas de oro sin elaborar o semielaborado de ley igual o superior a 325 milésimas (letra b).`,
          `Entregas de teléfonos móviles, consolas, ordenadores portátiles y tabletas, solo si el destinatario es un revendedor o si la factura supera los 10.000 € sin IVA (letra g).`,
          `Algunas entregas de inmuebles, como las efectuadas en un proceso concursal o en ejecución de una garantía (letra e).`,
        ],
      },
      {
        heading: `Cómo se factura y se declara`,
        body: [
          `El proveedor emite la factura sin IVA y con la mención «inversión del sujeto pasivo» (art. 6.1.m del Reglamento de facturación). El cliente declara el IVA devengado y, si tiene derecho, lo deduce en el mismo [modelo 303](/modelos/modelo-303/), usando esa factura como justificante siempre que la operación esté consignada en la declaración (art. 97.Uno.4.º).`,
          `Ejemplo: un electricista autónomo subcontratado por una constructora para rehabilitar un edificio factura ${n(5000)} € sin IVA con esa mención. La constructora declara ${n((5000 * IVA.general) / 100)} € de IVA devengado (el ${IVA.general} %) y, si puede deducirlo, los deduce en la misma declaración.`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/calculadora-factura/`, label: `Calculadora de factura con IVA e IRPF` },
      { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
      { href: `/glosario/factura-rectificativa/`, label: `Factura rectificativa` },
    ],
    sources: [SRC.LIVA, SRC.RF],
    updatedAt: UPDATED,
  },
  {
    slug: `factura-rectificativa`,
    term: `Factura rectificativa`,
    metaTitle: `Qué es una factura rectificativa`,
    metaDescription: `Una factura rectificativa corrige o anula una factura anterior con errores o con condiciones que cambiaron. Definición y casos, con su artículo.`,
    definition: `Una factura rectificativa es la factura que corrige o anula una factura anterior que tenía errores o cuyas condiciones cambiaron después (art. 15 del Reglamento de facturación).`,
    sections: [
      {
        heading: `Cuándo existe una factura rectificativa`,
        body: [
          `Se emite cuando la factura original no cumple algún requisito legal, cuando las cuotas de IVA repercutidas se determinaron mal o cuando se dan las circunstancias del art. 80 de la Ley del IVA que modifican la base imponible, como los descuentos posteriores o los créditos incobrables (art. 15.1 y 15.2 del Reglamento de facturación).`,
          `Calcula los importes de una factura con la [calculadora de factura con IVA e IRPF](/calculadora-factura/).`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/calculadora-factura/`, label: `Calculadora de factura con IVA e IRPF` },
      { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
      { href: `/glosario/base-imponible/`, label: `Base imponible` },
      { href: `/glosario/factura-proforma/`, label: `Factura proforma` },
    ],
    sources: [SRC.RF, SRC.LIVA],
    updatedAt: UPDATED,
  },
  {
    slug: `factura-proforma`,
    term: `Factura proforma`,
    metaTitle: `Qué es una factura proforma y qué datos lleva`,
    metaDescription: `Una factura proforma anticipa precio y condiciones antes de la venta. No es una factura a efectos fiscales ni permite deducir el IVA. Qué datos lleva.`,
    definition: `Una factura proforma es un documento con aspecto de factura que se envía antes de la operación para comunicar el precio y las condiciones. No es una factura a efectos fiscales: el Reglamento de facturación no la regula y no sirve para deducir el IVA.`,
    sections: [
      {
        heading: `Por qué no es una factura`,
        body: [
          `La obligación de facturar nace con la entrega del bien o la prestación del servicio, o con el cobro de un anticipo (art. 2.1 del Reglamento de facturación). Una proforma se emite antes y no cumple esa obligación: es una oferta o un presupuesto con formato de factura.`,
          `Por eso no tiene efectos en tus impuestos. No se anota en el libro de facturas emitidas ni en el 303, y quien la recibe no puede deducir el IVA que figure en ella, porque solo la factura original justifica esa deducción (art. 97.Uno de la Ley del IVA). Tampoco sirve para justificar un gasto en el IRPF: los gastos de una actividad se justifican, de forma prioritaria, con la factura (art. 106.4 de la Ley General Tributaria).`,
        ],
      },
      {
        heading: `Qué datos lleva`,
        body: [`Ninguna norma fija su contenido. En la práctica conviene que se parezca a la factura final para que el cliente sepa qué va a pagar, y que no se pueda confundir con ella:`],
        bullets: [
          `La palabra «proforma» bien visible en el título.`,
          `Una referencia propia, fuera de la numeración correlativa de tus facturas: esa serie es solo para facturas (art. 6.1.a del Reglamento de facturación).`,
          `Fecha de emisión y plazo de validez de la oferta.`,
          `Tus datos y los del cliente.`,
          `Descripción de los bienes o servicios, cantidades y precios.`,
          `El IVA y, si eres profesional, la retención que llevará la factura, como estimación.`,
          `Condiciones de pago y de entrega.`,
        ],
      },
      {
        heading: `Qué pasa cuando el cliente acepta o paga por adelantado`,
        body: [
          `Cuando haces la entrega o terminas el servicio, emites la factura de verdad, con su número de serie y todos los requisitos del art. 6 del Reglamento de facturación. Puedes comprobar los importes con la [calculadora de factura con IVA e IRPF](/calculadora-factura/).`,
          `Si el cliente paga un anticipo, el IVA de ese importe se devenga en el momento del cobro (art. 75.Dos de la Ley del IVA) y tienes que emitir una factura por el anticipo; la proforma no basta. Más sobre el momento en que nace el impuesto en [devengo](/glosario/devengo/).`,
          `Si cambian las condiciones antes de facturar, basta con enviar otra proforma. La [factura rectificativa](/glosario/factura-rectificativa/) solo se usa para corregir facturas ya emitidas.`,
        ],
      },
    ],
    pillar: PILAR_IMPUESTOS,
    related: [
      { href: `/calculadora-factura/`, label: `Calculadora de factura con IVA e IRPF` },
      { href: `/glosario/factura-rectificativa/`, label: `Factura rectificativa` },
      { href: `/glosario/devengo/`, label: `Devengo` },
      { href: `/factura-electronica-obligatoria/`, label: `Factura electrónica obligatoria` },
    ],
    sources: [SRC.RF, SRC.LIVA, SRC.LGT],
    updatedAt: `2026-12-02`,
    consultedAt: `2026-12-02`,
  },
  {
    slug: `epigrafe-iae`,
    term: `Epígrafe del IAE`,
    metaTitle: `Qué es el epígrafe del IAE: definición y las tres secciones`,
    metaDescription: `El epígrafe del IAE es el código que clasifica una actividad económica en las Tarifas del impuesto. Definición y las tres secciones de actividades.`,
    definition: `El epígrafe del IAE es el código con el que las Tarifas del Impuesto sobre Actividades Económicas clasifican una actividad y que se indica al darse de alta en el censo de Hacienda.`,
    sections: [
      {
        heading: `Las tres secciones de las Tarifas`,
        body: [
          `Las Tarifas clasifican las actividades en empresariales (sección 1.ª), profesionales (sección 2.ª, siempre que las ejerza una persona física) y artísticas (sección 3.ª) (regla 3.ª de la Instrucción del IAE, aprobada por el Real Decreto Legislativo 1175/1990).`,
          `Las personas físicas están exentas del impuesto (art. 82.1.c del Real Decreto Legislativo 2/2004), pero el epígrafe se indica en el alta censal con el [modelo 036](/modelos/modelo-036/), como explica la guía de [alta de autónomo](/alta-autonomo/). Cómo elegirlo y qué cambia según la sección está en [alta en el IAE](/autonomos/alta-iae/).`,
        ],
      },
    ],
    pillar: PILAR_ALTA,
    related: [
      { href: `/autonomos/alta-iae/`, label: `Alta en el IAE: elegir epígrafe y darse de alta en Hacienda` },
      { href: `/modelos/modelo-036/`, label: `Modelo 036: alta censal` },
      { href: `/glosario/retencion/`, label: `Retención` },
      { href: `/glosario/libros-contables-obligatorios/`, label: `Libros contables obligatorios` },
    ],
    sources: [SRC.IAE, SRC.TRLRHL],
    updatedAt: UPDATED,
  },
];

export function getGlossaryEntry(slug: string) {
  return GLOSSARY.find((e) => e.slug === slug);
}

/** Términos ordenados alfabéticamente (el índice los lista en ese orden, sin agrupar por letra). */
export function sortedGlossary(): GlossaryEntry[] {
  return [...GLOSSARY].sort((a, b) => a.term.localeCompare(b.term, `es`));
}

export const glossaryEntryPath = (slug: string) => `${GLOSSARY_PATH}${slug}/`;
