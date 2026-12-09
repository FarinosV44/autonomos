/**
 * Catálogo de herramientas públicas. Cada herramienta = una URL indexable + una calculadora
 * del motor fiscal (`calculatorId`) + contenido editorial propio. Ninguna herramienta existe
 * sin cálculo real detrás.
 */
import {
  calculateInvoice,
  calculateModelo111,
  calculateModelo115,
  calculateModelo131,
  calculateModelo303,
  calculateModelo390,
  calculateVat,
  checkFlatRate,
  checkModelo347,
  d,
  eur,
  calculateReta,
  calculateTemporaryDisability,
  getParams,
  TEMPORARY_DISABILITY_RULES,
} from "@cuadra/tax-engine";
import { formatDate } from "@/lib/format";
import { PRAETORIA_ALTA_Y_SOCIEDADES } from "./provider";
import { MIXED_USE_VAT } from "./vat-mixed-use";

export type FieldDef =
  | { name: string; label: string; type: "money"; help?: string; default: number; suffix?: string }
  | { name: string; label: string; type: "number"; help?: string; default: number; min?: number; max?: number; step?: number; suffix?: string }
  | { name: string; label: string; type: "select"; help?: string; default: string | number; options: Array<{ value: string | number; label: string }> }
  | { name: string; label: string; type: "boolean"; help?: string; default: boolean }
  | { name: string; label: string; type: "ages"; help?: string; default: number[] }
  | { name: string; label: string; type: "vatLines"; help?: string; default: Array<{ base: number; rate: number }> };

export type Tone = "tuyo" | "hacienda" | "ss" | "neutral";

export interface Highlight {
  path: string;
  label: string;
  tone: Tone;
  format?: "eur" | "pct" | "text" | "date" | "yesno" | "list";
  primary?: boolean;
}

/** Tabla de contenido editorial (p. ej. tipos de IVA). Con `dataset` se publica también como schema.org/Dataset. */
export interface ContentTable {
  caption: string;
  head: string[];
  rows: string[][];
  dataset?: { name: string; description: string };
}

export interface ContentSection {
  heading: string;
  body: string[];
  /** Lista no ordenada tras los párrafos. */
  bullets?: string[];
  /** Pasos numerados (no se usa HowTo: Google lo retiró en 2023). */
  steps?: string[];
  table?: ContentTable;
  /**
   * Derivación contextual a European Commerce Compliance en una sola línea (SEO-STRATEGY §6.3):
   * el nombre del despacho dentro del texto se convierte en el enlace.
   */
  sisterLine?: string;
  /**
   * Remisión al despacho que presta el servicio profesional: el nombre de Praetoria Abogados dentro del texto se
   * convierte en enlace a `path` de su web (PROFESSIONAL_PROVIDER.web). Solo cuando el lector puede necesitar un abogado.
   */
  firmLine?: { text: string; path: string };
  /**
   * Enlace propio al despacho con texto completo (`label`), a `path` de la web de Praetoria Abogados. Para servicios que
   * presta el despacho, como el alta de autónomos y la constitución de sociedades.
   */
  firmCta?: { label: string; path: string };
}

/** Pregunta frecuente; con `sister`, el nombre del despacho hermano de la respuesta enlaza a su web. */
export interface FaqItem {
  q: string;
  a: string;
  sister?: boolean;
}

export interface ToolDef {
  slug: string;
  calculatorId: string;
  category: "autonomos" | "personal" | "empresa";
  title: string;
  h1: string;
  metaTitle: string;
  metaDescription: string;
  lead: string;
  fields: FieldDef[];
  highlights: Highlight[];
  /** Texto que interpreta el resultado. */
  explanation: ContentSection[];
  example: { title: string; body: string[] };
  methodology: string[];
  faq: FaqItem[];
  related: string[];
  cta: { title: string; body: string; href: string; label: string };
  updatedAt: string;
  /** Fecha de publicación de la herramienta (yyyy-mm-dd): durante NEW_TOOL_DAYS días se marca como «Nuevo» (ver `isNewTool`). */
  addedAt?: string;
  /** Modelo de Hacienda: la página muestra sus próximos plazos desde el calendario del motor. */
  model?: "111" | "115" | "130" | "131" | "303" | "390" | "347";
}

const YEAR_FIELD: FieldDef = {
  name: "fiscalYear",
  label: "Ejercicio",
  type: "select",
  default: 2026,
  options: [
    { value: 2026, label: "2026" },
    { value: 2025, label: "2025" },
  ],
};

const REGION_FIELD: FieldDef = {
  name: "region",
  label: "Comunidad autónoma",
  type: "select",
  default: "madrid",
  help: "Cambia el tramo autonómico del IRPF. País Vasco y Navarra tienen sistema foral propio (aún no disponible).",
  options: [
    { value: "madrid", label: "Comunidad de Madrid" },
    { value: "cataluna", label: "Cataluña" },
    { value: "valencia", label: "Comunitat Valenciana" },
    { value: "andalucia", label: "Andalucía" },
    { value: "otra", label: "Otra (cálculo aproximado)" },
  ],
};

const CHILDREN_FIELD: FieldDef = {
  name: "descendantsAges",
  label: "Hijos a tu cargo (edades)",
  type: "ages",
  default: [],
  help: "Menores de 25 años que conviven contigo. Aumentan el mínimo exento.",
};

const UPDATED = "2026-11-30";

const CTA_DIGITAL = {
  title: "Haz esto con tus datos reales cada trimestre",
  body: "Registra tus facturas y Asesoría Fiscal Digital calcula el 303 y el 130 a medida que facturas, con tus plazos siempre a la vista.",
  href: "/registro/",
  label: "Crear cuenta gratis",
};

/*
 * Cifras de los textos: salen de los parámetros y del motor fiscal, nunca escritas a mano, para
 * que el contenido cambie solo cuando cambie la norma.
 */
const P = getParams(2026);
const IVA = P.iva;
const WH = { general: P.irpf.professionalWithholdingRate, reduced: P.irpf.professionalWithholdingNewRate };
const M347 = P.modelo347;
const RENTAL_RATE = P.retenciones.rentalRate;
const RENTAL_MIN = P.retenciones.rentalMinAnnual;
const CM_REDUCTION = P.retenciones.ceutaMelillaReduction;
/** La Palma (DA 57.ª LIRPF): entradas en vigor del RDL 13/2025 (2025) y del RDL 23/2026 (2026), de los parámetros del motor. */
const LP_DATE_2025 = formatDate(getParams(2025).laPalma.entryInForce);
const LP_DATE_2026 = formatDate(P.laPalma.entryInForce);
const LP_WINDOW = `4T de 2025; 3T y 4T de 2026`;
const VAT_ADD = calculateVat({ amount: 1000, rate: 21, mode: "add" }).result;
const VAT_WRONG = eur(d(VAT_ADD.total).times(100 - IVA.general).div(100));
const VAT_REFORMA = calculateVat({ amount: 2420, rate: 21, mode: "remove" }).result;
const INV_GENERAL = calculateInvoice({ amount: 1000, vatRate: 21, withholding: "professional" }).result;
const INV_NEW = calculateInvoice({ amount: 1500, vatRate: 21, withholding: "professional_new" }).result;
const M303_EX = calculateModelo303({ fiscalYear: 2026, quarter: 1, sales: [{ base: 9000, rate: 21 }], purchases: [{ base: 1500, rate: 21 }] }).result;
const M390_EX = calculateModelo390({ fiscalYear: 2026, sales: [{ base: 42000, rate: 21 }], purchases: [{ base: 7500, rate: 21 }], quarterlyResults: [1800, 1650, 1400, 2395] }).result;
const M111_EX = calculateModelo111({
  fiscalYear: 2026,
  quarter: 1,
  employeesCount: 1,
  employeesPaid: 4500,
  employeesWithheld: 360,
  professionalsCount: 2,
  professionalsPaidGeneral: 2000,
  professionalsPaidNewActivity: 800,
}).result;
const M115_EX = calculateModelo115({ fiscalYear: 2026, quarter: 1, monthlyRent: 800 }).result;
const M131 = P.modelo131;
const M131_RATE_MIN = P.modelo130.minoracion;
const M131_EX = calculateModelo131({ fiscalYear: 2026, quarter: 1, netIncome: 20000, employeeUnits: 1, previousYearNetIncome: 15000 }).result;
const M131_EX_NONE = calculateModelo131({ fiscalYear: 2026, quarter: 1, netIncome: 20000, employeeUnits: 0, previousYearNetIncome: 15000 }).result;
const M131_EX_MORE = calculateModelo131({ fiscalYear: 2026, quarter: 1, netIncome: 20000, employeeUnits: 2, previousYearNetIncome: 15000 }).result;
const FLAT_EX = checkFlatRate({ fiscalYear: 2026, timeWithoutAlta: "never", expectedNetIncome: 14000 });
const FLAT = FLAT_EX.result;
const FLAT_FEE = P.reta.flatRateMonthly;
const FLAT_SMI = FLAT.annualMinimumWage;
const FLAT_ORDINARY = FLAT.ordinaryMonthlyFee ?? 0;
const FLAT_SAVINGS_1 = FLAT.firstPeriodSavings ?? 0;
const FLAT_SAVINGS_TOTAL = FLAT.totalSavings ?? 0;
const FLAT_RETA_FEE = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 14000 }).result.monthlyFee;
const IT = TEMPORARY_DISABILITY_RULES;
const IT_MIN_BASE = Math.min(...P.reta.brackets.map((b) => b.baseMin));
const IT_MAX_BASE = Math.max(...P.reta.brackets.map((b) => b.baseMax));
const IT_DAYS = 30;
const IT_EX = calculateTemporaryDisability({ fiscalYear: 2026, contributionBase: 1000, leaveDays: IT_DAYS }).result;
const IT_EX_PROF = calculateTemporaryDisability({ fiscalYear: 2026, contributionBase: 1000, contingency: "profesional", leaveDays: IT_DAYS }).result;
const IT_EX_MIN = calculateTemporaryDisability({ fiscalYear: 2026, contributionBase: IT_MIN_BASE, leaveDays: IT_DAYS }).result;
/** 30 días al 75 %: los días 2 a 31 de una baja por accidente de trabajo. */
const IT_EX_75 = calculateTemporaryDisability({ fiscalYear: 2026, contributionBase: 1000, contingency: "profesional", leaveDays: IT_DAYS + 1 }).result;
const IT_EX_LONG = calculateTemporaryDisability({ fiscalYear: 2026, contributionBase: 1000, leaveDays: 90 }).result;
const IT_RATE = (r: typeof IT_EX, rate: number) => r.segments.find((s) => s.rate === rate)?.dailyAmount ?? 0;
const IT_TABLE_ROWS = [IT_MIN_BASE, 1000, 1500, 2000].map((b) => {
  const r = calculateTemporaryDisability({ fiscalYear: 2026, contributionBase: b, leaveDays: IT_DAYS }).result;
  return [`${n(b)} €`, `${n(r.dailyRegulatoryBase)} €`, `${n(IT_RATE(r, 60))} €`, `${n(IT_RATE(r, 75))} €`, `${n(r.totalGross)} €`];
});
const M347_EX = checkModelo347({ fiscalYear: 2026, operationType: "purchases", amountQ1: 600, amountQ2: 900, amountQ3: 750, amountQ4: 900 }).result;

/** Número en formato español con separador de miles siempre (1.210, 3.005,06). */
function n(v: number): string {
  return new Intl.NumberFormat("es-ES", { useGrouping: "always", minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v);
}

export const TOOLS: ToolDef[] = [
  {
    slug: "calculadora-autonomos",
    calculatorId: "autonomo-net-income",
    category: "autonomos",
    title: "Calculadora de autónomos",
    h1: "Cuánto ganas de verdad como autónomo",
    metaTitle: "Calculadora de autónomos 2026 con sueldo neto, cuota e IRPF",
    metaDescription: "Calcula tu sueldo neto como autónomo en 2026: cuota por ingresos reales, IRPF de tu comunidad, IVA y cuánto apartar cada mes. Gratis y sin registro.",
    lead: "Introduce lo que facturas y lo que gastas al año. Te decimos cuánto se queda la Seguridad Social, cuánto Hacienda y cuánto es tuyo.",
    fields: [
      { name: "annualRevenue", label: "Facturación anual sin IVA", type: "money", default: 36000, help: "Suma de las bases imponibles de tus facturas del año." },
      { name: "annualExpenses", label: "Gastos deducibles anuales sin IVA", type: "money", default: 4000, help: "Material, software, gestoría, alquiler de local… sin incluir la cuota de autónomos." },
      REGION_FIELD,
      { name: "withholdingShare", label: "Parte de tu facturación con retención de IRPF", type: "number", default: 0, min: 0, max: 100, suffix: "%", help: "Si eres profesional y facturas a empresas, te retienen el 15 % (7 % los primeros años)." },
      { name: "newProfessional", label: "Estoy en mis tres primeros años (retención del 7 %)", type: "boolean", default: false },
      { name: "flatRate", label: "Tengo tarifa plana (80 €/mes)", type: "boolean", default: false },
      CHILDREN_FIELD,
      { name: "age", label: "Edad", type: "number", default: 35, min: 16, max: 100 },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "netIncomeMonthly", label: "Neto al mes", tone: "tuyo", primary: true },
      { path: "socialSecurityMonthly", label: "Cuota de autónomos al mes", tone: "ss" },
      { path: "irpfAnnual", label: "IRPF del año", tone: "hacienda" },
      { path: "monthlyReserve", label: "Aparta cada mes", tone: "hacienda" },
      { path: "netIncomeAnnual", label: "Neto al año", tone: "tuyo" },
      { path: "effectiveTaxRate", label: "Cuota + IRPF sobre lo facturado", tone: "neutral", format: "pct" },
    ],
    explanation: [
      {
        heading: "Cómo leer el resultado",
        body: [
          "El neto es lo que te queda después de pagar tus gastos, la cuota de autónomos y el IRPF del año. El IVA no aparece porque no es tuyo: lo cobras a tus clientes y lo ingresas cada trimestre en el modelo 303.",
          "La cifra «Aparta cada mes» suma la cuota de autónomos y la parte del IRPF que todavía no te han retenido. Si guardas esa cantidad en una cuenta aparte, los trimestres y la renta no te pillarán sin liquidez.",
          "Lo que restas como gasto cambia el IRPF y, con él, tu neto: antes de calcular, repasa los [gastos deducibles de un autónomo](/gastos-deducibles-autonomos/) y, para ver cómo encaja cada impuesto en el año, [qué impuestos paga un autónomo](/autonomos/impuestos/). Si aún no has empezado, la guía para [darte de alta como autónomo](/alta-autonomo/) explica el alta censal con el [modelo 036](/modelos/modelo-036/).",
        ],
      },
      {
        heading: "Por qué tu cuota depende de lo que ganas",
        body: [
          "Desde 2023 los autónomos cotizan por ingresos reales. Tu rendimiento neto, menos un 7 % de gastos genéricos, se divide entre doce y se busca en una tabla de 15 tramos. Cada tramo tiene una base mínima, y la cuota es esa base por el 31,5 % (2026).",
          "Al año siguiente la Seguridad Social compara la cuota pagada con tus ingresos reales y te devuelve o te reclama la diferencia.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: diseñadora en Valencia",
      body: [
        "Lucía factura 36.000 € al año a pequeñas empresas y gasta 4.000 € en software, equipo y coworking. No tiene retenciones porque sus clientes no le aplican IRPF.",
        "Su cuota de autónomos cae en el tramo 10 y el IRPF lo paga a través del modelo 130 cada trimestre. La calculadora le dice cuánto le queda al mes y cuánto apartar para no llevarse sustos en abril, julio, octubre y enero.",
      ],
    },
    methodology: [
      "Cuota RETA: art. 308 LGSS y tabla de tramos del RDL 13/2022 (bases 2026 de la Orden PJC/297/2026).",
      "Rendimiento neto en estimación directa simplificada: ingresos menos gastos, menos la cuota, menos gastos de difícil justificación (5 % hasta 2.000 € en 2025; 10 % hasta 3.000 € en 2026 según el RDL 43/2026, pendiente de convalidación).",
      "IRPF: escala estatal (art. 63 LIRPF) y autonómica, mínimo personal y familiar y reducción del art. 32.2.3º para rentas bajas.",
    ],
    faq: [
      { q: "¿El IVA cuenta como ingreso?", a: "No. Los importes se introducen sin IVA. El IVA que cobras lo ingresas a Hacienda en el modelo 303 descontando el IVA de tus gastos." },
      { q: "¿Por qué el IRPF me sale distinto que las retenciones?", a: "Las retenciones son pagos a cuenta. En la renta se calcula el impuesto real y se resta lo retenido: sale a pagar o a devolver la diferencia." },
      { q: "¿Sirve para País Vasco o Navarra?", a: "Todavía no. Tienen haciendas forales con escalas y modelos propios." },
      { q: "¿Es un cálculo definitivo?", a: "Es una estimación con la normativa vigente y las hipótesis que se indican debajo del resultado. Las deducciones personales o autonómicas pueden cambiar el resultado final." },
    ],
    related: ["cuota-autonomos", "cuanto-facturar-autonomo", "cuanto-reservar-para-hacienda", "autonomo-o-sociedad-limitada"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "cuota-autonomos",
    calculatorId: "autonomo-social-security",
    category: "autonomos",
    title: "Calculadora de cuota de autónomos",
    h1: "Calculadora de la cuota de autónomos 2026",
    metaTitle: "Cuota de autónomos 2026 con tabla de tramos y calculadora",
    metaDescription: "Calcula tu cuota de autónomos según tus rendimientos netos: tramo, base de cotización, tarifa plana y regularización. Tabla oficial de la Seguridad Social.",
    lead: "Tu cuota depende de tu rendimiento neto. Indica cuánto prevés ganar este año (antes de restar la propia cuota) y te mostramos el tramo y lo que pagarás al mes.",
    fields: [
      { name: "annualNetIncomeBeforeSocialSecurity", label: "Rendimiento neto anual previsto", type: "money", default: 24000, help: "Ingresos menos gastos de la actividad, sin restar la cuota de autónomos." },
      { name: "flatRate", label: "Tarifa plana (primeros 12 meses)", type: "boolean", default: false },
      { name: "corporate", label: "Soy autónomo societario (administrador o socio de una SL)", type: "boolean", default: false },
      { name: "useMaxBase", label: "Quiero cotizar por la base máxima del tramo", type: "boolean", default: false, help: "Cotizar más mejora tu futura pensión y las prestaciones." },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "monthlyFee", label: "Cuota mensual", tone: "ss", primary: true },
      { path: "bracket", label: "Tramo", tone: "neutral", format: "text" },
      { path: "contributionBase", label: "Base de cotización", tone: "neutral" },
      { path: "annualFee", label: "Cuota anual", tone: "ss" },
      { path: "monthlyComputableIncome", label: "Rendimiento mensual computable", tone: "neutral" },
    ],
    explanation: [
      {
        heading: "Cómo se calcula",
        body: [
          "Se toma tu rendimiento neto anual, se resta un 7 % en concepto de gastos genéricos (3 % si eres societario) y se divide entre 12. Ese rendimiento mensual decide tu tramo.",
          "Dentro del tramo puedes elegir cualquier base entre la mínima y la máxima. La cuota es la base multiplicada por el tipo total: 31,4 % en 2025 y 31,5 % en 2026, incluido el Mecanismo de Equidad Intergeneracional.",
        ],
      },
      {
        heading: "Qué pasa si te equivocas de tramo",
        body: [
          "Nada grave: puedes cambiar de base hasta seis veces al año desde Importass. Cuando la AEAT comunique tus rendimientos reales, la Seguridad Social regularizará la diferencia, a tu favor o en contra. La tabla completa de bases y las fechas de efecto de cada cambio están en [base de cotización de autónomos](/autonomos/base-de-cotizacion/); si administras tu propia SL, mira [autónomo societario](/autonomos/autonomo-societario/).",
        ],
      },
    ],
    example: {
      title: "Ejemplo: 2.000 € netos al mes",
      body: [
        "Con 24.000 € de rendimiento neto anual, el rendimiento computable es 24.000 × 0,93 / 12 = 1.860 € al mes. Eso cae en el tramo 8 (de 1.850 a 2.030 €), con una base mínima de 1.209,15 €.",
        "La cuota mínima de ese tramo en 2026 es de 1.209,15 × 31,5 % = 380,88 € al mes.",
      ],
    },
    methodology: [
      "Arts. 308 y 305.2 LGSS; RDL 13/2022, disposición transitoria primera; Orden PJC/297/2026 de cotización.",
      "La tarifa plana de 80 €/mes se aplica durante los primeros 12 meses de alta si no estuviste de alta en los dos años anteriores (tres si ya la disfrutaste).",
    ],
    faq: [
      { q: "¿Cuál es la cuota mínima de autónomos en 2026?", a: "La base mínima del tramo 1 (653,59 €) por el 31,5 % da 205,88 € al mes, para rendimientos de hasta 670 € mensuales." },
      { q: "¿Puedo deducirme la cuota de autónomos?", a: "Sí. Es un gasto deducible en tu IRPF y reduce tu rendimiento neto." },
      { q: "¿Qué rendimiento tengo que comunicar?", a: "Una previsión del año. Se regulariza con los datos reales de la renta, así que conviene ajustarla si tus ingresos cambian mucho." },
    ],
    related: ["calculadora-autonomos", "calculadora-baja-autonomo", "cuanto-facturar-autonomo", "autonomo-o-sociedad-limitada"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "simulador-irpf",
    calculatorId: "irpf",
    category: "personal",
    title: "Simulador de IRPF",
    h1: "Simulador de IRPF y declaración de la renta",
    metaTitle: "Simulador IRPF 2026 de la renta por comunidad autónoma",
    metaDescription: "Simula tu declaración de la renta: sueldo, actividad como autónomo, ahorro y deducciones de tu comunidad. Resultado a pagar o a devolver, sin registro.",
    lead: "Combina nómina, actividad económica y ahorro. Si indicas lo que ya te han retenido, sabrás si la renta te saldrá a pagar o a devolver.",
    fields: [
      { name: "workGrossIncome", label: "Sueldo bruto anual", type: "money", default: 28000 },
      { name: "workSocialSecurity", label: "Seguridad Social pagada en nómina", type: "money", default: 1814, help: "Aparece en tus nóminas como cotizaciones del trabajador (aprox. 6,5 % del bruto)." },
      { name: "activityNetIncome", label: "Rendimiento neto como autónomo", type: "money", default: 0 },
      { name: "savingsIncome", label: "Ahorro: intereses, dividendos y ganancias", type: "money", default: 0 },
      { name: "pensionPlanContributions", label: "Aportaciones a planes de pensiones", type: "money", default: 0 },
      { name: "withholdingsAndPayments", label: "Retenciones y pagos a cuenta del año", type: "money", default: 3500, help: "Retenciones de la nómina, de tus facturas y modelos 130 pagados." },
      REGION_FIELD,
      CHILDREN_FIELD,
      { name: "age", label: "Edad", type: "number", default: 40, min: 0, max: 120 },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "result", label: "Resultado de la renta (negativo: a devolver)", tone: "hacienda", primary: true },
      { path: "totalQuota", label: "IRPF total del año", tone: "hacienda" },
      { path: "effectiveRate", label: "Tipo medio", tone: "neutral", format: "pct" },
      { path: "marginalRate", label: "Tipo marginal", tone: "neutral", format: "pct" },
      { path: "generalTaxableBase", label: "Base liquidable general", tone: "neutral" },
    ],
    explanation: [
      {
        heading: "Tipo medio y tipo marginal",
        body: [
          "El tipo medio es el porcentaje real que pagas sobre tus ingresos. El marginal es el que se aplica al último euro: sirve para saber cuánto IRPF pagará un ingreso extra o cuánto ahorrará un gasto deducible.",
          "Que subas de tramo no hace que pagues más por todo lo que ganas: el tipo más alto solo se aplica a la parte que supera el límite.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: asalariado con un proyecto como autónomo",
      body: [
        "Marta cobra 28.000 € brutos y factura 6.000 € netos como autónoma. Su empresa le ha retenido 3.500 € y no ha presentado modelos 130 porque todos sus clientes le retienen. El simulador suma ambas rentas y le muestra si debe pagar en junio.",
      ],
    },
    methodology: [
      "Arts. 19, 20, 32, 50-66, 74 y 76 LIRPF. Cuota íntegra: escala sobre la base menos escala sobre el mínimo personal y familiar (art. 63.1.2º).",
      "Escalas autonómicas 2025 de Madrid, Cataluña, Comunitat Valenciana y Andalucía según el Manual práctico de Renta de la AEAT. Para 2026 se mantienen hasta confirmar cambios.",
    ],
    faq: [
      { q: "¿Incluye deducciones autonómicas?", a: "Todavía no. Las deducciones por alquiler, nacimiento, donativos o gastos educativos pueden reducir el resultado." },
      { q: "¿Qué pasa si tengo dos pagadores?", a: "Introduce la suma de los sueldos y de las retenciones. Recuerda que con dos pagadores el límite para estar obligado a declarar baja a 15.876 € si el segundo supera 1.500 €." },
    ],
    related: ["calculadora-sueldo-neto", "calculadora-autonomos", "calculadora-alquiler"],
    cta: { title: "¿Prefieres que la revise un profesional?", body: "Preparamos y revisamos tu declaración de la renta con precio cerrado.", href: "/servicios/", label: "Ver servicios" },
    updatedAt: UPDATED,
  },
  {
    slug: "calculadora-iva",
    calculatorId: "vat",
    category: "autonomos",
    title: "Calculadora de IVA",
    h1: "Calculadora de IVA",
    metaTitle: "Calculadora de IVA 2026 para sumar o quitar el 21, 10 y 4 %",
    metaDescription: "Calcula el IVA de cualquier importe: añade o quita el 21 %, 10 % o 4 % y obtén base, cuota y total al instante. Gratis y con los tipos vigentes en España.",
    lead: "Escribe un importe y elige si quieres sumarle el IVA o quitárselo. Te damos la base imponible, la cuota de IVA y el total, redondeados a céntimos como en una factura.",
    fields: [
      { name: "amount", label: "Importe", type: "money", default: 1000, help: "Sin IVA si vas a sumarlo; con el IVA incluido si vas a quitarlo." },
      {
        name: "mode",
        label: "Qué quieres hacer",
        type: "select",
        default: "add",
        options: [
          { value: "add", label: "Sumar el IVA (el importe no lo lleva)" },
          { value: "remove", label: "Quitar el IVA (el importe ya lo incluye)" },
        ],
      },
      {
        name: "rate",
        label: "Tipo de IVA",
        type: "select",
        default: IVA.general,
        options: [
          { value: IVA.general, label: `${IVA.general} % (general)` },
          { value: IVA.reduced, label: `${IVA.reduced} % (reducido)` },
          { value: IVA.superReduced, label: `${IVA.superReduced} % (superreducido)` },
        ],
      },
    ],
    highlights: [
      { path: "vatAmount", label: "Cuota de IVA", tone: "hacienda", primary: true },
      { path: "base", label: "Base imponible (sin IVA)", tone: "neutral" },
      { path: "total", label: "Total con IVA", tone: "neutral" },
    ],
    explanation: [
      {
        heading: "Cómo sumar el IVA a un precio",
        body: [
          `Multiplica la base por el tipo y divide entre 100: 1.000 € al ${IVA.general} % llevan ${n(VAT_ADD.vatAmount)} € de IVA, y el total es ${n(VAT_ADD.total)} €. Atajo: multiplica la base por 1,${IVA.general}.`,
          "La cuota se redondea a céntimos. En una factura con varias líneas, lo correcto es calcular el IVA sobre la base total de cada tipo, no línea a línea.",
        ],
      },
      {
        heading: "Cómo quitar el IVA a un precio",
        body: [
          `Divide el total entre 1,${IVA.general} (o 1,${IVA.reduced} o 1,0${IVA.superReduced} según el tipo). Así, ${n(VAT_ADD.total)} € con IVA incluido son ${n(VAT_ADD.base)} € de base y ${n(VAT_ADD.vatAmount)} € de IVA.`,
          `Un error frecuente es restar el ${IVA.general} % al total: ${n(VAT_ADD.total)} € − ${IVA.general} % da ${n(VAT_WRONG)} €, no ${n(VAT_ADD.base)} €. El IVA se calcula sobre la base, por eso hay que dividir.`,
        ],
      },
      {
        heading: "Tipos de IVA en España",
        body: [
          "La Ley 37/1992 fija tres tipos. El general se aplica a todo lo que no tenga un tipo reducido expresamente previsto en los artículos 91.Uno y 91.Dos.",
        ],
        table: {
          caption: "Tipos de IVA vigentes (península y Baleares)",
          head: ["Tipo", "Porcentaje", "Ejemplos habituales", "Norma"],
          rows: [
            ["General", `${IVA.general} %`, "La mayoría de bienes y servicios: servicios profesionales, ropa, electrónica, reparaciones…", "Art. 90 LIVA"],
            ["Reducido", `${IVA.reduced} %`, "Hostelería y restauración, transporte de viajeros, alimentos que no tienen el superreducido, entregas de viviendas, gafas graduadas", "Art. 91.Uno LIVA"],
            ["Superreducido", `${IVA.superReduced} %`, "Pan común, leche, huevos, frutas, verduras, hortalizas, legumbres, libros y periódicos, medicamentos de uso humano", "Art. 91.Dos LIVA"],
          ],
          dataset: {
            name: "Tipos de IVA vigentes en España",
            description: "Tipos general, reducido y superreducido del Impuesto sobre el Valor Añadido (Ley 37/1992, arts. 90 y 91), con ejemplos de aplicación.",
          },
        },
        sisterLine: "Para los tipos de IVA de otros países de la UE y las ventas a consumidores de otros países, consulta European Commerce Compliance, el despacho de nuestro grupo especializado en comercio electrónico internacional.",
        bullets: [
          "Canarias no aplica IVA sino IGIC, y Ceuta y Melilla aplican IPSI, con tipos propios.",
          "Algunas operaciones están exentas (art. 20 LIVA): servicios sanitarios, enseñanza reglada, seguros y la mayoría de operaciones financieras, entre otras.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: presupuesto de una reforma con IVA incluido",
      body: [
        `Ana recibe un presupuesto de ${n(VAT_REFORMA.total)} € con IVA incluido al ${IVA.general} %. Para saber la base divide ${n(VAT_REFORMA.total)} entre 1,${IVA.general}: ${n(VAT_REFORMA.base)} € de base y ${n(VAT_REFORMA.vatAmount)} € de IVA.`,
        `Si Ana es autónoma y la obra es para su local, esos ${n(VAT_REFORMA.vatAmount)} € son IVA soportado que podrá deducirse en su modelo 303.`,
      ],
    },
    methodology: [
      "Tipos: art. 90 (general) y art. 91 (reducido y superreducido) de la Ley 37/1992 del IVA, según los parámetros fiscales del ejercicio.",
      "Al sumar: cuota = base × tipo, redondeada a céntimos. Al quitar: base = total ÷ (1 + tipo), redondeada a céntimos, y cuota = base × tipo, redondeada. Si por el redondeo base + cuota no suman exactamente el total, la calculadora lo avisa.",
    ],
    faq: [
      { q: "¿Cómo se calcula el IVA de un importe?", a: `Multiplica el importe sin IVA por el tipo (${IVA.general}, ${IVA.reduced} o ${IVA.superReduced}) y divide entre 100. Para obtener el total, suma esa cuota a la base.` },
      { q: "¿Cómo quito el IVA a un precio?", a: `Divide el precio con IVA entre 1,${IVA.general} si el tipo es el general. El resultado es la base imponible, y el IVA es esa base por el tipo.` },
      { q: "¿Qué lleva IVA reducido?", a: `El ${IVA.reduced} % se aplica, entre otros, a la hostelería y la restauración, al transporte de viajeros y a los alimentos que no tienen el ${IVA.superReduced} %. El ${IVA.superReduced} % es para alimentos básicos como el pan, la leche o la fruta, libros, periódicos y medicamentos de uso humano.` },
      { q: "¿Y el IVA trimestral que pago a Hacienda?", a: "Eso es el modelo 303: el IVA que cobras en tus facturas menos el IVA deducible de tus gastos del trimestre. Tienes un simulador en la página del modelo 303." },
    ],
    related: ["calculadora-factura", "modelo-303", "calculadora-autonomos"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "calculadora-factura",
    calculatorId: "invoice",
    category: "autonomos",
    title: "Calculadora de factura con IVA e IRPF",
    h1: "Calculadora de factura con IVA e IRPF",
    metaTitle: "Calculadora de factura con IVA e IRPF para autónomos",
    metaDescription: `Calcula tu factura de autónomo: base, IVA, retención de IRPF del ${WH.general} % o del ${WH.reduced} % y líquido a cobrar. También al revés, desde lo que quieres cobrar.`,
    lead: "Indica la base imponible o lo que quieres cobrar, el tipo de IVA y si tu cliente te retiene IRPF. Te mostramos cada línea de la factura y el importe que recibirás.",
    fields: [
      {
        name: "amountType",
        label: "Parto de",
        type: "select",
        default: "base",
        options: [
          { value: "base", label: "La base imponible (precio sin impuestos)" },
          { value: "net", label: "Lo que quiero cobrar (líquido)" },
        ],
      },
      { name: "amount", label: "Importe", type: "money", default: 1000 },
      {
        name: "vatRate",
        label: "IVA",
        type: "select",
        default: IVA.general,
        options: [
          { value: IVA.general, label: `${IVA.general} % (general)` },
          { value: IVA.reduced, label: `${IVA.reduced} % (reducido)` },
          { value: IVA.superReduced, label: `${IVA.superReduced} % (superreducido)` },
          { value: 0, label: "Exenta o sin IVA" },
        ],
      },
      {
        name: "withholding",
        label: "Retención de IRPF",
        type: "select",
        default: "professional",
        help: "Solo si eres profesional y facturas a una empresa o a otro autónomo. A particulares no se retiene.",
        options: [
          { value: "professional", label: `${WH.general} % (profesionales, tipo general)` },
          { value: "professional_new", label: `${WH.reduced} % (inicio de actividad, tres primeros años)` },
          { value: "none", label: "Sin retención" },
        ],
      },
    ],
    highlights: [
      { path: "amountToReceive", label: "Líquido a cobrar", tone: "tuyo", primary: true },
      { path: "base", label: "Base imponible", tone: "neutral" },
      { path: "vatAmount", label: "IVA (lo ingresas en el 303)", tone: "hacienda" },
      { path: "withholdingAmount", label: "Retención de IRPF (la ingresa tu cliente)", tone: "hacienda" },
      { path: "invoiceTotal", label: "Total de la factura", tone: "neutral" },
    ],
    explanation: [
      {
        heading: "Cómo se calcula una factura con IVA y retención",
        body: [
          "La base imponible es el precio de tu trabajo sin impuestos. Sobre ella se calculan dos cosas por separado: el IVA, que se suma, y la retención de IRPF, que se resta.",
          `Con 1.000 € de base, IVA del ${IVA.general} % y retención del ${WH.general} %: total de la factura ${n(INV_GENERAL.invoiceTotal)} € y líquido a cobrar ${n(INV_GENERAL.amountToReceive)} €. Tu cliente ingresa los ${n(INV_GENERAL.withholdingAmount)} € de retención en Hacienda a cuenta de tu renta.`,
        ],
        steps: [
          "Base imponible: el precio sin impuestos.",
          "IVA: base × tipo de IVA.",
          "Total de la factura: base + IVA.",
          "Retención: base × tipo de retención (nunca sobre el total con IVA).",
          "Líquido a cobrar: total de la factura − retención.",
        ],
      },
      {
        heading: "¿Cuándo se aplica retención de IRPF?",
        body: [
          `Cuando eres profesional (actividades de la sección segunda de las tarifas del IAE: diseño, consultoría, abogacía, informática…) y tu cliente es una empresa o un autónomo. El tipo general es del ${WH.general} %. Puedes aplicar el ${WH.reduced} % «en el período impositivo de inicio de actividades y en los dos siguientes, siempre y cuando no hubieran ejercido actividad profesional alguna en el año anterior» a la fecha de inicio, comunicándoselo por escrito a tu cliente (art. 95.1 del Reglamento del IRPF, que desarrolla el art. 101.5.a de la Ley).`,
          "Si facturas a particulares o tu actividad es empresarial (comercio, hostelería, oficios que no son profesionales), la factura no lleva retención.",
          "La entrada del glosario sobre la [retención](/glosario/retencion/) resume cómo funciona y dónde la recuperas.",
        ],
      },
      {
        heading: "Qué debe incluir la factura",
        body: ["El Reglamento de facturación (Real Decreto 1619/2012, art. 6) exige, entre otros datos:"],
        bullets: [
          "Número y, en su caso, serie, y fecha de expedición.",
          "Nombre y apellidos o razón social, NIF y domicilio tuyos y de tu cliente.",
          "Descripción de la operación, base imponible, tipo de IVA y cuota.",
          "Si está exenta, la referencia al artículo de la Ley del IVA que lo justifica.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: diseñador que empieza su actividad",
      body: [
        `Carlos se dio de alta este año y diseña una web para una agencia por 1.500 € de base. Aplica el ${WH.reduced} % de retención por inicio de actividad.`,
        `Su factura: ${n(INV_NEW.base)} € de base, ${n(INV_NEW.vatAmount)} € de IVA (${IVA.general} %), total ${n(INV_NEW.invoiceTotal)} €, retención de ${n(INV_NEW.withholdingAmount)} € y líquido a cobrar ${n(INV_NEW.amountToReceive)} €.`,
      ],
    },
    methodology: [
      "IVA: base imponible (art. 78 LIVA) por el tipo vigente (arts. 90 y 91 LIVA).",
      `Retención: art. 101.5.a) de la Ley del IRPF y art. 95.1 de su Reglamento, ${WH.general} % con carácter general y ${WH.reduced} % en el periodo de inicio y los dos siguientes, sobre la base imponible.`,
      "Cada cuota se redondea a céntimos. Si partes del líquido, la base se obtiene dividiendo entre (1 + IVA − retención) y puede haber un céntimo de diferencia por redondeo.",
    ],
    faq: [
      { q: "¿La retención se calcula sobre el total con IVA?", a: "No. La retención de IRPF se calcula siempre sobre la base imponible, sin IVA." },
      { q: "¿Tengo que poner retención si facturo a un particular?", a: "No. Los particulares no están obligados a retener, así que la factura va sin retención." },
      { q: "¿Qué hago con el IVA que cobro?", a: "No es tuyo: lo declaras e ingresas cada trimestre en el modelo 303, restando el IVA deducible de tus gastos." },
      { q: "¿Y si casi todos mis clientes me retienen?", a: "Si tu actividad es profesional y en el año anterior al menos el 70 % de sus ingresos tuvo retención, no tienes que presentar el modelo 130 (art. 109.2 del Reglamento del IRPF). La excepción no vale para actividades empresariales." },
    ],
    related: ["calculadora-iva", "modelo-303", "modelo-130", "calculadora-autonomos"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "modelo-303",
    calculatorId: "modelo-303",
    category: "autonomos",
    title: "Simulador del modelo 303",
    h1: "Modelo 303: simulador del IVA trimestral",
    metaTitle: "Modelo 303: qué es, plazos y simulador del IVA trimestral",
    metaDescription:
      "Calcula tu modelo 303: IVA repercutido por tipos, IVA soportado deducible, compensaciones y resultado. Plazos de cada trimestre, quién lo presenta y casos.",
    lead: "Añade las bases imponibles de tus facturas emitidas y de tus gastos con IVA. Te decimos si el 303 sale a ingresar, a compensar o a devolver.",
    model: "303",
    fields: [
      { name: "sales", label: "Facturas emitidas (bases por tipo)", type: "vatLines", default: [{ base: 9000, rate: 21 }] },
      { name: "purchases", label: "Gastos con IVA deducible (bases por tipo)", type: "vatLines", default: [{ base: 1500, rate: 21 }] },
      { name: "investmentVat", label: "IVA de bienes de inversión (cuota)", type: "money", default: 0, help: "Ordenadores, vehículos u otros bienes de más de 3.005,06 € que vas a usar más de un año." },
      { name: "previousCompensation", label: "IVA a compensar de trimestres anteriores", type: "money", default: 0 },
      { name: "quarter", label: "Trimestre", type: "select", default: 1, options: [1, 2, 3, 4].map((q) => ({ value: q, label: `${q}T` })) },
      { name: "requestRefund", label: "Solicitar devolución si sale negativo (solo 4T)", type: "boolean", default: false },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "finalResult", label: "Resultado del 303", tone: "hacienda", primary: true },
      { path: "totalOutputVat", label: "IVA repercutido", tone: "neutral" },
      { path: "totalInputVat", label: "IVA soportado deducible", tone: "tuyo" },
      { path: "dueDate", label: "Último día para presentar", tone: "neutral", format: "date" },
    ],
    explanation: [
      {
        heading: "Qué es el modelo 303",
        body: [
          "El modelo 303 es la autoliquidación del IVA. Cada trimestre declaras el IVA que has cobrado en tus facturas (IVA repercutido o devengado) y restas el IVA deducible que has pagado en los gastos de tu actividad (IVA soportado). La diferencia es lo que ingresas o, si sale negativa, lo que compensas más adelante.",
          `Cuando facturas 1.000 € + ${IVA.general} % de IVA, cobras ${n(VAT_ADD.total)} €, pero ${n(VAT_ADD.vatAmount)} € son de Hacienda. El IVA no es un coste ni un ingreso tuyo: solo pasa por tu cuenta.`,
          "Para ver el IVA dentro del conjunto de tus impuestos, consulta [qué impuestos paga un autónomo](/autonomos/impuestos/). Y para saber qué IVA de tus compras puedes deducir en el trimestre, repasa los [gastos deducibles de un autónomo](/gastos-deducibles-autonomos/).",
        ],
      },
      {
        heading: "Quién tiene que presentarlo",
        body: [
          "Todos los autónomos y sociedades que realizan operaciones sujetas a IVA, aunque en el trimestre no hayan facturado nada (se presenta sin actividad).",
        ],
        bullets: [
          "No lo presentan quienes solo hacen operaciones exentas sin derecho a deducción, como muchos servicios sanitarios o la enseñanza reglada.",
          "Las grandes empresas, las inscritas en el REDEME y los grupos de IVA lo presentan cada mes en lugar de cada trimestre.",
          "Quien tributa en recargo de equivalencia (comercio minorista) no presenta 303 por esas ventas: el recargo se lo cobra su proveedor.",
        ],
      },
      {
        heading: "Cómo se calcula, paso a paso",
        body: ["El simulador sigue el mismo orden que el formulario de la Agencia Tributaria:"],
        steps: [
          "Suma las bases imponibles de tus facturas emitidas en el trimestre, separadas por tipo de IVA, y calcula la cuota de cada tipo.",
          "Suma el IVA deducible de tus facturas recibidas: gastos corrientes y, aparte, bienes de inversión.",
          "Resta: IVA devengado menos IVA deducible. Es el resultado del régimen general.",
          "Si sale positivo y tienes cuotas pendientes de compensar de trimestres anteriores, puedes aplicarlas.",
          "El resultado final sale a ingresar, a compensar o, solo en el último periodo del año, a devolver.",
        ],
      },
      {
        heading: "Qué pasa si sale negativo",
        body: [
          "Si en un trimestre has soportado más IVA del que has repercutido, el 303 sale a compensar: ese saldo se resta en los trimestres siguientes. En el cuarto trimestre puedes elegir entre seguir compensando el año siguiente o pedir la devolución.",
          "El cuarto trimestre se presenta junto con el resumen anual, el modelo 390, salvo que estés exonerado de él.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: consultor en el primer trimestre",
      body: [
        `Javier factura 9.000 € de base en el 1T (${n(M303_EX.totalOutputVat)} € de IVA) y compra un software y material por 1.500 € de base (${n(M303_EX.totalInputVat)} € de IVA). Su 303 sale a ingresar ${n(M303_EX.finalResult)} €.`,
      ],
    },
    methodology: [
      `Arts. 90-92 y 99 LIVA. Tipos: ${IVA.general} %, ${IVA.reduced} % y ${IVA.superReduced} %. Plazos: art. 71 del Reglamento del IVA (días 1 a 20 del mes siguiente al trimestre; el cuarto trimestre, hasta el 30 de enero).`,
      "El calendario traslada el vencimiento al siguiente día hábil si cae en sábado, domingo o festivo nacional.",
    ],
    faq: [
      { q: "¿Qué pasa si no presento el 303 a tiempo?", a: "Si lo presentas tarde sin requerimiento, pagas un recargo del 1 % más un 1 % adicional por cada mes completo de retraso (hasta el 15 %, y después intereses). Con requerimiento de Hacienda, puede haber sanción." },
      { q: "¿Tengo que presentarlo aunque no haya facturado?", a: "Sí, si estás dado de alta en IVA. Se presenta sin actividad (resultado cero)." },
      { q: "¿Puedo deducir el IVA de la gasolina o el móvil?", a: `El combustible sigue el tratamiento del vehículo: para un turismo se presume afecto el 50 % salvo excepciones (arts. 95.Tres.2.ª y 95.Cuatro de la Ley del IVA). ${MIXED_USE_VAT}` },
      { q: "¿Qué pasa si vendo a clientes de otros países de la UE?", a: "Los servicios a empresas de otros países de la UE van sin IVA español y se informan en el modelo 349. Si vendes productos a consumidores de otros países por encima del umbral europeo, el IVA se liquida en el país de destino (régimen OSS): ese caso lo lleva European Commerce Compliance, el despacho de nuestro grupo.", sister: true },
    ],
    related: ["calculadora-iva", "modelo-390", "modelo-130", "calculadora-factura"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "modelo-130",
    calculatorId: "modelo-130",
    category: "autonomos",
    title: "Calculadora del modelo 130",
    h1: "Calculadora del modelo 130",
    metaTitle: "Modelo 130: qué es, plazos y calculadora casilla a casilla",
    metaDescription: "Calcula tu modelo 130 del trimestre casilla a casilla: rendimiento, 20 %, retenciones y minoración. Plazos, quién lo presenta y qué pasa si sale negativo.",
    lead: "El 130 es un adelanto del IRPF: el 20 % de tu beneficio acumulado del año, menos lo que ya pagaste en trimestres anteriores y lo que te retuvieron.",
    fields: [
      { name: "quarter", label: "Trimestre", type: "select", default: 2, options: [1, 2, 3, 4].map((q) => ({ value: q, label: `${q}T` })) },
      { name: "cumulativeIncome", label: "Ingresos acumulados del año", type: "money", default: 18000, help: "Del 1 de enero al último día del trimestre, sin IVA." },
      { name: "cumulativeExpenses", label: "Gastos acumulados (incluida la cuota de autónomos)", type: "money", default: 5000 },
      { name: "previousPayments", label: "Pagado en 130 de trimestres anteriores", type: "money", default: 1200 },
      { name: "cumulativeWithholdings", label: "Retenciones acumuladas del año", type: "money", default: 0 },
      { name: "previousNegativeResults", label: "Resultados negativos pendientes (casilla 15)", type: "money", default: 0 },
      { name: "previousYearNetIncome", label: "Rendimiento neto del año pasado", type: "money", default: 20000, help: "Si fue de 12.000 € o menos, puedes restar hasta 100 € por trimestre." },
      { name: "ceutaMelilla", label: "Mi actividad está en Ceuta o Melilla con derecho a la deducción del art. 68.4", type: "boolean", default: false, help: `El 20 % se reduce un ${P.modelo130.ceutaMelillaReduction} % (art. 110.2 del Reglamento del IRPF): se aplica el 8 %.` },
      { name: "laPalma", label: `Resido en La Palma y mi actividad está allí, con derecho a la deducción (${LP_WINDOW})`, type: "boolean", default: false, help: `Disposición adicional 57.ª de la Ley del IRPF: el 20 % se reduce un ${P.modelo130.ceutaMelillaReduction} % (8 %) en el 4T de 2025 y en el 3T y el 4T de 2026. No se acumula con Ceuta y Melilla.` },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "amountToPay", label: "A ingresar este trimestre", tone: "hacienda", primary: true },
      { path: "boxes.03", label: "Rendimiento neto acumulado (casilla 03)", tone: "neutral" },
      { path: "boxes.04", label: "Pago sobre el rendimiento (casilla 04)", tone: "neutral" },
      { path: "rate", label: "Porcentaje aplicado", tone: "neutral", format: "pct" },
      { path: "dueDate", label: "Último día para presentar", tone: "neutral", format: "date" },
    ],
    explanation: [
      {
        heading: "Por qué se usan datos acumulados",
        body: [
          "El 130 no mira solo el trimestre: calcula el 20 % de todo lo ganado desde enero y resta lo que ya adelantaste. Así, si un trimestre va peor, el siguiente pagarás menos o nada.",
          "Si tu actividad es profesional y al menos el 70 % de sus ingresos del año anterior tuvo retención (lo típico de quien factura a empresas), no estás obligado a presentar el 130 (art. 109.2 del Reglamento del IRPF). Esta excepción es solo para actividades profesionales, no para las empresariales.",
          "Los gastos del trimestre reducen el beneficio sobre el que se aplica el 20 %: repasa cuáles son los [gastos deducibles de un autónomo](/gastos-deducibles-autonomos/). Si tributas por módulos (estimación objetiva) no presentas el 130 sino el [modelo 131](/modelos/modelo-131/), que se calcula con el rendimiento de los módulos y no con tus facturas; la diferencia entre ambos métodos está en el glosario: [estimación directa simplificada](/glosario/estimacion-directa-simplificada/) y [régimen de módulos](/glosario/regimen-de-modulos/).",
        ],
      },
      {
        heading: "Ceuta, Melilla y La Palma: el 8 % en lugar del 20 %",
        body: [
          `Si tu actividad tiene derecho a la deducción del art. 68.4 de la Ley del IRPF (Ceuta y Melilla), el porcentaje del 130 se reduce un ${P.modelo130.ceutaMelillaReduction} %: el 8 % del rendimiento neto acumulado (art. 110.2 del Reglamento del IRPF). Es la casilla 04 del impreso.`,
          `La Palma recibe el mismo trato por la disposición adicional 57.ª de la Ley del IRPF, pero solo en los pagos fraccionados cuyo plazo de presentación no había empezado al entrar en vigor el real decreto-ley del año: el Real Decreto-ley 13/2025 (en vigor el ${LP_DATE_2025}) alcanza al 4T de 2025 y el Real Decreto-ley 23/2026 (en vigor el ${LP_DATE_2026}) alcanza al 3T y al 4T de 2026. Los pagos de los trimestres anteriores no se rehacen: en la casilla 05 va la suma de las casillas 07 positivas de los trimestres anteriores (calculadas al 20 %), y si con el 8 % sale un resultado negativo, no hay nada que ingresar.`,
          "La reducción no se acumula con la de Ceuta y Melilla. Si solo una parte de tus actividades tiene derecho a la deducción, calcula el resto aparte: la calculadora aplica un único porcentaje.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: segundo trimestre",
      body: [
        "Hasta junio Pablo ha facturado 18.000 € y ha gastado 5.000 € (incluida la cuota). El 20 % de 13.000 € son 2.600 €. Como en el 1T pagó 1.200 €, en el 2T ingresa 1.400 €.",
      ],
    },
    methodology: [
      "Art. 99.6 LIRPF y arts. 109-112 RIRPF. Minoración del art. 110.3.c): 100, 75, 50 o 25 € por trimestre según el rendimiento del año anterior (hasta 9.000, 10.000, 11.000 o 12.000 €).",
      "Por prudencia no se incluye la provisión de gastos de difícil justificación en los pagos fraccionados; se aplica en la renta anual.",
      `Art. 110.1.a) y 110.2 del Reglamento del IRPF (Real Decreto 439/2007): el 20 % del rendimiento neto acumulado, reducido un ${P.modelo130.ceutaMelillaReduction} % en las actividades con derecho a la deducción del art. 68.4 de la Ley del IRPF. Disposición adicional 57.ª de la Ley del IRPF (Real Decreto-ley 13/2025 y Real Decreto-ley 23/2026, texto del BOE consultado el 30/11/2026): las referencias a Ceuta y Melilla del art. 68.4 y del art. 101 de la Ley y de su desarrollo reglamentario se entienden hechas también a La Palma, y para los pagos fraccionados solo cuentan los que no habían empezado a presentarse al entrar en vigor el real decreto-ley (4T de 2025; 3T y 4T de 2026). Las instrucciones del modelo 130 de la AEAT coinciden.`,
    ],
    faq: [
      { q: "¿Qué pasa si el resultado es negativo?", a: "Se presenta con resultado cero y el importe negativo puede restarse en los trimestres siguientes del mismo año (casilla 15)." },
      { q: "¿Pago menos en el 130 si vivo en La Palma, Ceuta o Melilla?", a: `Sí, si tu actividad tiene derecho a la deducción del art. 68.4 de la Ley del IRPF: el 130 se calcula con el 8 % del rendimiento neto acumulado en lugar del 20 %. En La Palma la reducción se aplica en el 4T de 2025 y en el 3T y el 4T de 2026 (disposición adicional 57.ª de la Ley del IRPF); en los trimestres anteriores se paga con el 20 %.` },
      { q: "¿Cambia el 130 en 2027?", a: "El RDL 43/2026 prevé reducir el porcentaje al 19 % para quienes facturaron menos de 250.000 € y crear un método opcional de tipo medio. Está pendiente de convalidación: lo aplicaremos cuando sea definitivo." },
    ],
    related: ["modelo-131", "modelo-303", "calculadora-autonomos", "cuanto-reservar-para-hacienda"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
    model: "130",
  },
  {
    slug: "modelo-390",
    calculatorId: "modelo-390",
    category: "autonomos",
    title: "Calculadora del modelo 390",
    h1: "Modelo 390: resumen anual del IVA con calculadora",
    metaTitle: "Modelo 390: resumen anual del IVA, plazo y calculadora",
    metaDescription: "Qué es el modelo 390, quién está exonerado y su plazo. Calcula el resumen anual del IVA con las bases del año y comprueba que cuadra con tus 303.",
    lead: "Suma las bases de tus facturas emitidas y recibidas de todo el año, por tipo de IVA. Te damos las cifras del resumen anual y el plazo para presentarlo.",
    model: "390",
    fields: [
      { name: "sales", label: "Facturas emitidas del año (bases por tipo)", type: "vatLines", default: [{ base: 42000, rate: 21 }], help: "La suma de las bases de tus cuatro 303 del año." },
      { name: "purchases", label: "Gastos del año con IVA deducible (bases por tipo)", type: "vatLines", default: [{ base: 7500, rate: 21 }] },
      { name: "investmentVat", label: "IVA de bienes de inversión del año (cuota)", type: "money", default: 0 },
      { name: "previousCompensation", label: "IVA a compensar de años anteriores aplicado", type: "money", default: 0 },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "finalResult", label: "Resultado de las liquidaciones del año", tone: "hacienda", primary: true },
      { path: "totalOutputVat", label: "IVA devengado del año", tone: "neutral" },
      { path: "totalInputVat", label: "IVA deducible del año", tone: "tuyo" },
      { path: "dueDate", label: "Último día para presentar", tone: "neutral", format: "date" },
    ],
    explanation: [
      {
        heading: "Qué es el modelo 390",
        body: [
          "El 390 es la declaración resumen anual del IVA. Recoge en un solo documento lo que has declarado en los cuatro modelos 303 del año: bases y cuotas por tipo, IVA deducible y resultado.",
          "Es informativo: con el 390 no se paga ni se devuelve nada. Si el último trimestre sale a ingresar, se paga en el 303 del cuarto trimestre, que se presenta en el mismo plazo.",
        ],
      },
      {
        heading: "Quién está obligado y quién está exonerado",
        body: ["Lo presenta, con carácter general, quien presenta el 303. No tienen que presentarlo:"],
        bullets: [
          "Quienes tienen periodo de liquidación trimestral, tributan solo en territorio común y realizan actividades en régimen simplificado del IVA y/o de arrendamiento de bienes inmuebles urbanos, aunque además tengan otras sin obligación de presentar el 303 (Orden EHA/3111/2009, art. 1). A cambio, rellenan el apartado de información anual del 303 del cuarto trimestre.",
          "Quienes llevan los libros registro del IVA a través de la Sede electrónica de la AEAT (SII).",
        ],
      },
      {
        heading: "Cómo presentar el modelo 390 paso a paso",
        body: ["Se presenta solo por internet, en la Sede electrónica de la Agencia Tributaria (procedimiento G412), identificándote con certificado electrónico, DNI electrónico o Cl@ve. Así se hace con el formulario en línea:"],
        steps: [
          "Ten a mano tus cuatro modelos 303 del año y tus libros de facturas emitidas y recibidas.",
          "Entra en la Sede de la Agencia Tributaria, en IVA, modelo 390, y elige la presentación del ejercicio. Si llevas los libros con un programa, puedes importar el fichero; si no, rellena el formulario en línea.",
          "Revisa la identificación, el régimen y la actividad. Las bases y cuotas del año van por tipo de IVA: las mismas cifras que has sumado en tus 303.",
          "Pasa al resultado. Debe coincidir con la suma de tus 303 antes de compensaciones; si no cuadra, busca la factura que falta antes de presentar.",
          "Valida el formulario, corrige los avisos y firma el envío. Descarga el justificante con su código seguro de verificación.",
        ],
      },
      {
        heading: "Cómo comprobar que cuadra con tus 303",
        body: [
          "La suma de los resultados de tus cuatro 303 (antes de compensaciones) debe coincidir con el resultado anual del 390. Si no cuadra, lo habitual es que falte una factura en algún trimestre o que haya que presentar una autoliquidación rectificativa.",
          "Nuestra API y el servidor MCP aceptan además los resultados de cada 303 y te dicen la diferencia exacta.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: diseñadora con cuatro trimestres a ingresar",
      body: [
        `Elena facturó 42.000 € de base al ${IVA.general} % y tuvo 7.500 € de gastos con IVA deducible. Su 390 recoge ${n(M390_EX.totalOutputVat)} € de IVA devengado, ${n(M390_EX.totalInputVat)} € deducibles y un resultado anual de ${n(M390_EX.generalRegimeResult)} €, que coincide con la suma de sus cuatro 303.`,
      ],
    },
    methodology: [
      "Art. 164.Uno.6.º de la Ley 37/1992 (obligación de presentar declaración resumen anual) y art. 71.7 del Reglamento del IVA (RD 1624/1992).",
      "Plazo: del 1 al 30 de enero del año siguiente, con traslado al siguiente día hábil si el 30 cae en sábado, domingo o festivo nacional (calendario fiscal del motor).",
    ],
    faq: [
      { q: "¿Cuándo se presenta el modelo 390?", a: "Del 1 al 30 de enero del año siguiente, en el mismo plazo que el 303 del cuarto trimestre. Si el 30 de enero es inhábil, el plazo pasa al siguiente día hábil." },
      { q: "¿Se paga algo con el 390?", a: "No. Es una declaración informativa. El pago o la devolución del último trimestre se hacen con el 303 del cuarto trimestre." },
      { q: "¿Dónde se presenta el modelo 390?", a: "En la Sede electrónica de la Agencia Tributaria, con certificado electrónico, DNI electrónico o Cl@ve: con el formulario en línea o importando un fichero. La AEAT ofrece también un simulador para prepararlo." },
      { q: "¿Qué pasa si no presento el 390?", a: "Es una declaración obligatoria para quien no está exonerado. Presentarla fuera de plazo sin requerimiento tiene una sanción reducida; con requerimiento, mayor." },
      { q: "¿Desaparece el 390 en 2027?", a: "El RDL 43/2026 crea un régimen de declaración anual del IVA para pequeños empresarios personas físicas desde 2027. Está pendiente de convalidación y no afecta al 390 del ejercicio 2026, que se presenta en enero de 2027." },
    ],
    related: ["modelo-303", "modelo-347", "calculadora-iva"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "modelo-347",
    calculatorId: "modelo-347",
    category: "autonomos",
    title: "Comprobador del modelo 347",
    h1: "Modelo 347: comprueba si tienes que declarar a un cliente o proveedor",
    metaTitle: "Modelo 347: quién lo presenta, plazo y comprobador",
    metaDescription: `Comprueba si un cliente o proveedor va en el modelo 347: umbral de ${n(M347.threshold)} € con IVA, clave A o B, cobros en efectivo, exclusiones y plazo de febrero.`,
    lead: `Indica lo que has facturado o comprado a un mismo cliente o proveedor en cada trimestre, IVA incluido. Te decimos si supera los ${n(M347.threshold)} € del año y cómo se declara.`,
    model: "347",
    fields: [
      {
        name: "operationType",
        label: "Este tercero es",
        type: "select",
        default: "sales",
        options: [
          { value: "sales", label: "Un cliente (ventas, clave B)" },
          { value: "purchases", label: "Un proveedor (compras, clave A)" },
        ],
      },
      { name: "amountQ1", label: "Primer trimestre (IVA incluido)", type: "money", default: 900 },
      { name: "amountQ2", label: "Segundo trimestre (IVA incluido)", type: "money", default: 1200 },
      { name: "amountQ3", label: "Tercer trimestre (IVA incluido)", type: "money", default: 600 },
      { name: "amountQ4", label: "Cuarto trimestre (IVA incluido)", type: "money", default: 1000 },
      { name: "withholdingApplied", label: "Estas facturas llevan retención de IRPF", type: "boolean", default: false, help: "Por ejemplo, facturas de un profesional a una empresa: ya se declaran en el modelo 190." },
      { name: "cashReceived", label: "Cobrado en efectivo de este cliente en el año", type: "money", default: 0 },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "mustDeclare", label: "¿Hay que incluirlo en el 347?", tone: "hacienda", format: "yesno", primary: true },
      { path: "decision", label: "Motivo", tone: "neutral", format: "text" },
      { path: "annualAmount", label: "Total del año con este tercero", tone: "neutral" },
      { path: "key", label: "Clave", tone: "neutral", format: "text" },
      { path: "dueDate", label: "Último día para presentar", tone: "neutral", format: "date" },
    ],
    explanation: [
      {
        heading: "Qué es el modelo 347",
        body: [
          `El 347 es la declaración anual de operaciones con terceras personas. Informa a Hacienda de los clientes y proveedores con los que, en conjunto, has superado ${n(M347.threshold)} € en el año, IVA incluido. Hacienda cruza tu declaración con la de la otra parte para detectar facturas que no cuadran.`,
          "Es informativa: no se paga nada. Se declara el total anual de cada tercero desglosado por trimestres.",
        ],
      },
      {
        heading: "Quién lo presenta y quién no",
        body: ["Lo presentan autónomos, profesionales y empresas que hayan tenido operaciones por encima del umbral con al menos un tercero. No están obligados:"],
        bullets: [
          "Quienes llevan los libros registro del IVA por el SII.",
          "Quienes no han superado el umbral con ningún cliente ni proveedor.",
          "Quienes tributan en estimación objetiva (módulos) y a la vez en el régimen simplificado o de recargo de equivalencia del IVA, por esas actividades. Ojo: los acogidos al régimen simplificado sí deben declarar las compras de bienes y servicios que anotan en el libro registro de facturas recibidas (art. 32.b del RD 1065/2007 y art. 40.1 del Reglamento del IVA).",
          "Quienes no tienen en España la sede de su actividad ni un establecimiento permanente.",
        ],
      },
      {
        heading: "Qué operaciones no se incluyen",
        body: ["El comprobador ya excluye las operaciones con retención. Tampoco se declaran, entre otras:"],
        bullets: [
          "Las operaciones con retención de IRPF, que ya se informan en el modelo 190 o en el 180.",
          "Las entregas y adquisiciones intracomunitarias, que van en el modelo 349, y las importaciones y exportaciones.",
          "Las operaciones por las que no se tiene que expedir factura y las realizadas al margen de la actividad.",
        ],
      },
      {
        heading: "Cobros en efectivo",
        body: [
          `Si has cobrado de un mismo cliente más de ${n(M347.cashThreshold)} € en efectivo en el año, ese importe se declara también en el 347, aparte del total de operaciones.`,
        ],
      },
    ],
    example: {
      title: "Ejemplo: proveedor de material de oficina",
      body: [
        `Roberto compra material a la misma papelería durante todo el año: 600, 900, 750 y 900 € con IVA en cada trimestre. En total, ${n(M347_EX.annualAmount)} €. ${M347_EX.mustDeclare ? "Supera el umbral, así que la incluye en su 347 con la clave A." : "No supera el umbral, así que no la incluye."}`,
      ],
    },
    methodology: [
      `Arts. 31 a 35 del Reglamento general aprobado por el Real Decreto 1065/2007: umbral de ${n(M347.threshold)} € por persona o entidad y año, con el IVA incluido, y cobros en metálico de más de ${n(M347.cashThreshold)} €.`,
      "Plazo: durante el mes de febrero del año siguiente; si el último día es inhábil, pasa al siguiente día hábil (calendario fiscal del motor).",
    ],
    faq: [
      { q: "¿Cuándo se presenta el modelo 347?", a: "Durante el mes de febrero del año siguiente al de las operaciones. Si el último día de febrero es inhábil, el plazo se amplía al siguiente día hábil." },
      { q: "¿El umbral es con IVA o sin IVA?", a: `Con IVA. Se suma todo lo facturado o comprado a la misma persona o empresa en el año y se compara con ${n(M347.threshold)} €.` },
      { q: "¿Tengo que incluir a un cliente que me retiene IRPF?", a: "No. Las operaciones con retención ya se declaran en otros modelos, así que se excluyen del 347." },
      { q: "¿Qué es la clave A y la clave B?", a: "La clave A corresponde a las compras y gastos (adquisiciones de bienes y servicios) y la clave B a las ventas e ingresos (entregas de bienes y prestaciones de servicios)." },
    ],
    related: ["modelo-390", "modelo-303", "calculadora-factura"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "modelo-111",
    calculatorId: "modelo-111",
    category: "autonomos",
    title: "Calculadora del modelo 111",
    h1: "Modelo 111: retenciones de trabajadores y profesionales",
    metaTitle: "Modelo 111: qué es, plazos y calculadora de retenciones",
    metaDescription: `Calcula el modelo 111 casilla a casilla: retenciones de nóminas y de profesionales al ${WH.general} % o ${WH.reduced} %. Quién lo presenta, plazos y un caso resuelto.`,
    lead: "Indica lo que has pagado en el trimestre a tus trabajadores y a los profesionales que te facturan con retención. Te damos las casillas del 111, lo que tienes que ingresar y el plazo.",
    model: "111",
    fields: [
      { name: "quarter", label: "Trimestre", type: "select", default: 1, options: [1, 2, 3, 4].map((q) => ({ value: q, label: `${q}T` })) },
      { name: "employeesCount", label: "Trabajadores a los que has pagado (casilla 01)", type: "number", default: 1, min: 0, step: 1 },
      { name: "employeesPaid", label: "Importe íntegro pagado a trabajadores (casilla 02)", type: "money", default: 4500, help: "El bruto de las nóminas del trimestre, antes de restar la retención." },
      { name: "employeesWithheld", label: "Retenciones de IRPF de las nóminas (casilla 03)", type: "money", default: 360, help: "Es la suma de lo retenido en cada nómina: lo calcula tu programa de nóminas, no esta calculadora." },
      { name: "professionalsCount", label: "Profesionales a los que has pagado con retención (casilla 07)", type: "number", default: 2, min: 0, step: 1 },
      { name: "professionalsPaidGeneral", label: `Facturas de profesionales con retención del ${WH.general} % (base sin IVA)`, type: "money", default: 2000, help: "Suma de las bases imponibles de las facturas del trimestre." },
      { name: "professionalsPaidNewActivity", label: `Facturas con retención del ${WH.reduced} % (base sin IVA)`, type: "money", default: 800, help: "Profesionales en inicio de actividad que te lo han comunicado por escrito y otros supuestos del art. 95.1 del Reglamento: recaudadores municipales, mediadores de seguros con auxiliares externos, delegados comerciales de Loterías y algunos artistas y técnicos." },
      { name: "ceutaMelilla", label: "Las rentas tienen derecho a la deducción de Ceuta y Melilla", type: "boolean", default: false, help: `Deducción del art. 68.4 de la Ley del IRPF: los tipos se reducen un ${CM_REDUCTION} %.` },
      { name: "laPalma", label: "Los profesionales residen en La Palma con derecho a la deducción", type: "boolean", default: false, help: `Disposición adicional 57.ª de la Ley del IRPF: los tipos de las facturas se reducen un ${CM_REDUCTION} % solo en lo pagado desde el ${LP_DATE_2025} (2025) o desde el ${LP_DATE_2026} (2026). No se acumula con Ceuta y Melilla.` },
      { name: "generalPaidBeforeLaPalma", label: "La Palma: base del tipo general pagada antes de la entrada en vigor", type: "money", default: 0, help: `Solo en el trimestre que contiene esa fecha (4T de 2025, 3T de 2026): la parte de las facturas del tipo general pagada antes mantiene el tipo normal. En los demás trimestres no se usa.` },
      { name: "newActivityPaidBeforeLaPalma", label: "La Palma: base del tipo reducido del 7 % pagada antes de la entrada en vigor", type: "money", default: 0, help: "Igual que el campo anterior, para las facturas con retención del 7 %." },
      { name: "previousResult", label: "Resultado de la autoliquidación anterior (solo complementaria)", type: "money", default: 0, help: "Déjalo en 0 salvo que corrijas un 111 ya presentado." },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "amountToPay", label: "A ingresar en el 111", tone: "hacienda", primary: true },
      { path: "boxes.03", label: "Retenciones de nóminas (casilla 03)", tone: "neutral" },
      { path: "boxes.09", label: "Retenciones de profesionales (casilla 09)", tone: "neutral" },
      { path: "dueDate", label: "Último día para presentar", tone: "neutral", format: "date" },
    ],
    explanation: [
      {
        heading: "Qué es el modelo 111",
        body: [
          "El modelo 111 es la autoliquidación en la que ingresas en Hacienda las retenciones de IRPF que has practicado al pagar nóminas y facturas de profesionales. Ese dinero no es tuyo: lo retienes al pagar y lo ingresas por cuenta de quien lo cobra, que lo descontará de su declaración de la renta.",
          "No lo confundas con las retenciones que te practican a ti tus clientes: esas las recuperas en tu renta y cuentan en tu modelo 130, no en el 111. Para el concepto, consulta [retención](/glosario/retencion/) en el glosario.",
        ],
      },
      {
        heading: "Quién está obligado a presentarlo",
        body: [
          "Están obligados a retener, y por tanto a presentar el 111, las personas jurídicas y los contribuyentes que ejercen actividades económicas cuando pagan rentas sujetas a retención en el ejercicio de su actividad (art. 76.1 del Reglamento del IRPF). En la práctica, un autónomo lo presenta en dos casos:",
        ],
        bullets: [
          "Tienes trabajadores contratados: retienes IRPF en cada nómina.",
          "Pagas a profesionales (abogado, gestor, traductor, diseñador, fisioterapeuta...) que te facturan con retención: retienes el 15 % de la base de la factura, o el 7 % en los casos que prevé el art. 95.1 del Reglamento (el profesional que acaba de empezar y te lo comunica por escrito, entre otros, como verás más abajo).",
        ],
      },
      {
        heading: "Quién no lo presenta",
        body: ["No tienes que presentar el 111 si en el periodo no has pagado rentas sujetas a retención. Tampoco retienes a empresarios, a sociedades ni a quien no está obligado a facturar con retención."],
        bullets: [
          "Si has pagado rentas sujetas pero, por su cuantía, no has retenido nada, presentas el 111 con resultado negativo (a ingresar cero): art. 108.1 del Reglamento del IRPF.",
          "Si en el trimestre no has pagado ninguna renta sujeta a retención, no se presenta ninguna declaración negativa.",
          "Si dejas de tener trabajadores y de pagar a profesionales, comunica la baja de la obligación con el modelo 036 en lugar de seguir presentando 111 vacíos.",
        ],
      },
      {
        heading: "Tipos de retención más habituales",
        body: ["Los tipos de las facturas de profesionales son fijos. El de las nóminas depende de cada trabajador."],
        table: {
          caption: "Tipos de retención del IRPF en las rentas que se declaran en el 111",
          head: ["Renta", "Tipo", "Norma"],
          rows: [
            ["Factura de un profesional (tipo general)", `${WH.general} % de la base`, "Art. 95.1 del Reglamento del IRPF"],
            ["Factura de un profesional que inicia su actividad (año de inicio y los dos siguientes, sin actividad profesional el año anterior, con comunicación firmada al pagador)", `${WH.reduced} % de la base`, "Art. 95.1 del Reglamento del IRPF"],
            ["Recaudadores municipales, mediadores de seguros con auxiliares externos y delegados comerciales de Loterías y Apuestas del Estado", `${WH.reduced} % de la base`, "Art. 95.1 del Reglamento del IRPF"],
            ["Actividades de los grupos 851, 852, 853, 861, 862, 864 y 869 del IAE, agrupaciones 01, 02, 03 y 05, y artistas y técnicos de las artes escénicas, audiovisuales y musicales, si en el año anterior rindieron menos de 15.000 € y más del 75 % de sus rendimientos, con comunicación firmada", `${WH.reduced} % de la base`, "Art. 95.1 del Reglamento del IRPF"],
            ["Rentas con derecho a la deducción del art. 68.4 de la Ley del IRPF (Ceuta y Melilla)", `Los tipos anteriores, reducidos un ${CM_REDUCTION} %`, "Art. 95.1 del Reglamento del IRPF"],
            [`Rentas de profesionales residentes en La Palma, satisfechas desde el ${LP_DATE_2025} (2025) o el ${LP_DATE_2026} (2026)`,`Los tipos anteriores, reducidos un ${CM_REDUCTION} %`, "Disposición adicional 57.ª de la Ley del IRPF"],
            ["Nómina de un trabajador", "Variable (según sueldo y circunstancias personales)", "Arts. 80 y siguientes del Reglamento del IRPF"],
          ],
        },
      },
      {
        heading: "Las casillas del modelo 111",
        body: ["La calculadora rellena las casillas de dinero y de trabajadores y profesionales que usa un autónomo con empleados o colaboradores:"],
        table: {
          caption: "Casillas principales del modelo 111",
          head: ["Casilla", "Qué lleva"],
          rows: [
            ["01", "Número de perceptores de rendimientos del trabajo (dinerarios)"],
            ["02", "Importe íntegro de las percepciones dinerarias del trabajo"],
            ["03", "Importe de las retenciones sobre esos rendimientos"],
            ["07", "Número de perceptores de actividades económicas (profesionales)"],
            ["08", "Importe íntegro de las contraprestaciones dinerarias"],
            ["09", "Importe de las retenciones sobre esas contraprestaciones"],
            ["28", "Suma de retenciones e ingresos a cuenta de todos los apartados"],
            ["29", "Solo en una complementaria: resultado de las autoliquidaciones anteriores del mismo periodo"],
            ["30", "Resultado de la autoliquidación: lo que ingresas"],
          ],
        },
      },
      {
        heading: "El resumen anual: modelo 190",
        body: [
          "Además del 111 de cada trimestre, presentas en enero el modelo 190, el resumen anual de las retenciones del año, con la relación de cada trabajador y profesional y lo que le has retenido. También tienes que darles un certificado de las retenciones practicadas antes de que empiece la campaña de la renta (art. 108 del Reglamento del IRPF).",
        ],
      },
    ],
    example: {
      title: "Ejemplo: estudio de diseño con un empleado y dos colaboradores",
      body: [
        `En el primer trimestre, Carla paga ${n(4500)} € brutos a su empleado, con ${n(M111_EX.boxes["03"])} € de retención en las nóminas. Además paga ${n(2000)} € de base a una traductora con retención del ${WH.general} % y ${n(800)} € a un fotógrafo que acaba de darse de alta, con retención del ${WH.reduced} %.`,
        `Casilla 03: ${n(M111_EX.boxes["03"])} €. Casilla 09: ${n(M111_EX.boxes["09"])} €. Casilla 28 y casilla 30: ${n(M111_EX.amountToPay)} €, que ingresa hasta el ${formatDate(M111_EX.dueDate)}.`,
      ],
    },
    methodology: [
      "Arts. 75, 76, 95 y 108 del Reglamento del IRPF (Real Decreto 439/2007) y art. 101 de la Ley del IRPF. Casillas según las instrucciones del modelo 111 de la Agencia Tributaria.",
      "Plazo: los veinte primeros días naturales de abril, julio, octubre y enero, trasladado al siguiente día hábil si cae en sábado, domingo o festivo nacional (calendario fiscal del motor). El resumen anual 190 se presenta en enero.",
      "El motor no calcula la retención de las nóminas: suma el importe que le indicas. Sí aplica los tipos de las facturas de profesionales, que salen de los parámetros del ejercicio, sobre el total de las bases que indicas: la casilla 09 de tu 111 debe coincidir con la suma de lo retenido en cada factura.",
      `La Palma: disposición adicional 57.ª de la Ley del IRPF, en la redacción del Real Decreto-ley 13/2025 (en vigor el ${LP_DATE_2025}) y del Real Decreto-ley 23/2026 (en vigor el ${LP_DATE_2026}), texto del BOE consultado el 30/11/2026. Las referencias a Ceuta y Melilla del art. 101 de la Ley y de su desarrollo reglamentario (art. 95.1 del Reglamento) se entienden hechas también a La Palma, pero en el ejercicio solo para el tipo de retención de los rendimientos satisfechos desde esa fecha. La calculadora reduce los tipos de las facturas de profesionales con residencia en la isla; en el trimestre que contiene la fecha, aplica el tipo normal a la base que indiques como pagada antes. La retención de las nóminas es la que calcula tu programa de nóminas (art. 82 del Reglamento del IRPF): en La Palma se regulariza en las primeras nóminas satisfechas desde la fecha, o a opción del pagador desde el mes siguiente.`,
    ],
    faq: [
      { q: "¿Cuándo se presenta el modelo 111?", a: "Cada trimestre, durante los veinte primeros días naturales de abril, julio, octubre y enero. Si el día 20 es sábado, domingo o festivo, el plazo pasa al siguiente día hábil. Las grandes empresas lo presentan cada mes." },
      { q: "¿Qué retención tengo que aplicar a un profesional?", a: `El ${WH.general} % sobre la base de la factura, sin IVA. El ${WH.reduced} % si el profesional inicia su actividad (en el año de inicio y en los dos siguientes, si no ejerció actividad profesional el año anterior) y te lo ha comunicado por escrito, y también en otros supuestos del art. 95.1 del Reglamento del IRPF (recaudadores municipales, mediadores de seguros con auxiliares, delegados comerciales de Loterías y ciertas actividades y artistas con rendimientos bajos). En Ceuta y Melilla los tipos se reducen un ${CM_REDUCTION} % cuando hay derecho a la deducción del art. 68.4 de la Ley del IRPF.` },
      { q: "¿Y si el profesional vive en La Palma?", a: `Si tiene su residencia habitual y efectiva en La Palma y su actividad se realiza allí, tiene derecho a la deducción del art. 68.4 de la Ley del IRPF y la retención se reduce un ${CM_REDUCTION} % (el ${WH.general} % pasa a ${n((WH.general * (100 - CM_REDUCTION)) / 100)} % y el ${WH.reduced} % a ${n((WH.reduced * (100 - CM_REDUCTION)) / 100)} %), pero solo en lo que le pagas desde el ${LP_DATE_2025} en 2025 o desde el ${LP_DATE_2026} en 2026 (disposición adicional 57.ª de la Ley del IRPF). Lo pagado antes mantiene el tipo normal.` },
      { q: "¿Tengo que retener a un autónomo que no es profesional?", a: "No. La retención de las facturas se aplica a rendimientos de actividades profesionales. A un empresario (por ejemplo, un comercio o un transportista) no se le retiene salvo supuestos especiales." },
      { q: "¿Qué hago si me he equivocado en un 111 ya presentado?", a: "Si el resultado correcto es mayor, presentas una autoliquidación complementaria con todos los datos corregidos y el resultado anterior en la casilla 29. Si es menor, se pide la rectificación." },
      { q: "¿Qué pasa si no presento el 111 a tiempo?", a: "Presentarlo fuera de plazo sin requerimiento lleva un recargo del 1 % más un 1 % por cada mes completo de retraso, hasta el 15 %; con requerimiento de Hacienda hay sanción. Además, tu trabajador o profesional puede ver que no se ha ingresado su retención." },
    ],
    related: ["modelo-130", "calculadora-factura", "modelo-115", "modelo-347"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "modelo-115",
    calculatorId: "modelo-115",
    category: "autonomos",
    title: "Calculadora del modelo 115",
    h1: "Modelo 115: retención del alquiler de tu local",
    metaTitle: "Modelo 115: retención del alquiler, plazos y calculadora",
    metaDescription: `Calcula el modelo 115: la retención del ${RENTAL_RATE} % sobre el alquiler de tu local sin IVA. Quién lo presenta, cuándo no se retiene, plazos y el resumen anual 180.`,
    lead: "Indica la renta mensual de tu local sin IVA. Te decimos si tienes que retener, cuánto ingresar en el trimestre y cuándo vence el plazo.",
    model: "115",
    fields: [
      { name: "quarter", label: "Trimestre", type: "select", default: 1, options: [1, 2, 3, 4].map((q) => ({ value: q, label: `${q}T` })) },
      { name: "monthlyRent", label: "Renta mensual sin IVA", type: "money", default: 800, help: "Incluye los demás conceptos que te repercuta el arrendador (comunidad, IBI...), pero no el IVA." },
      {
        name: "monthsInQuarter",
        label: "Meses de alquiler pagados en el trimestre",
        type: "select",
        default: 3,
        options: [1, 2, 3].map((m) => ({ value: m, label: m === 1 ? "1 mes" : `${m} meses` })),
      },
      { name: "landlords", label: "Arrendadores a los que pagas (casilla 01)", type: "number", default: 1, min: 1, step: 1, help: "Si el local es de varios propietarios, indica cuántos." },
      {
        name: "exemption",
        label: "¿Se da alguno de estos supuestos sin retención?",
        type: "select",
        default: "none",
        help: `Aparte del límite de ${n(RENTAL_MIN)} € al año por arrendador, que la calculadora ya aplica.`,
        options: [
          { value: "none", label: "No, retengo" },
          { value: "iae_861", label: "El arrendador acredita una actividad de alquiler (epígrafe 861) con cuota distinta de cero" },
          { value: "housing_employees", label: "Es una vivienda que alquila mi empresa para sus empleados" },
        ],
      },
      { name: "ceutaMelilla", label: "El inmueble está en Ceuta o Melilla", type: "boolean", default: false, help: `Si da derecho a la deducción del art. 68.4 de la Ley del IRPF, el tipo se reduce un ${CM_REDUCTION} %.` },
      { name: "laPalma", label: "El inmueble y el arrendador están en La Palma, con derecho a la deducción", type: "boolean", default: false, help: `Disposición adicional 57.ª de la Ley del IRPF: el tipo se reduce un ${CM_REDUCTION} % solo en lo pagado desde el ${LP_DATE_2025} (2025) o desde el ${LP_DATE_2026} (2026). No se acumula con Ceuta y Melilla.` },
      {
        name: "monthsPaidBeforeLaPalma",
        label: "La Palma: mensualidades pagadas antes de la entrada en vigor",
        type: "select",
        default: 0,
        options: [0, 1, 2, 3].map((m) => ({ value: m, label: m === 1 ? "1 mes" : `${m} meses` })),
        help: "Solo en el trimestre que contiene esa fecha (4T de 2025, 3T de 2026): esas mensualidades mantienen el tipo normal. En los demás trimestres no se usa.",
      },
      { name: "previousResult", label: "Resultado de la autoliquidación anterior (solo complementaria)", type: "money", default: 0, help: "Déjalo en 0 salvo que corrijas un 115 ya presentado." },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "amountToPay", label: "A ingresar en el 115", tone: "hacienda", primary: true },
      { path: "boxes.02", label: "Base de la retención (casilla 02)", tone: "neutral" },
      { path: "withholdingRate", label: "Tipo de retención", tone: "neutral", format: "pct" },
      { path: "dueDate", label: "Último día para presentar", tone: "neutral", format: "date" },
    ],
    explanation: [
      {
        heading: "Qué es el modelo 115",
        body: [
          `El modelo 115 es la autoliquidación con la que ingresas la retención de IRPF del ${RENTAL_RATE} % sobre el alquiler de un inmueble urbano que utilizas para tu actividad. Retienes el ${RENTAL_RATE} % de lo que pagas al propietario, ingresas ese importe en Hacienda y le pagas el resto: él lo descuenta después de su declaración de la renta.`,
          "La base es todo lo que le pagas al arrendador por el alquiler, sin el IVA (art. 100 del Reglamento del IRPF). Si te repercute además la comunidad o el IBI, forman parte de la base.",
        ],
      },
      {
        heading: "Quién tiene que presentarlo",
        body: [
          "Tiene que retener y presentar el 115 el autónomo (y cualquier empresa) que paga el alquiler de un local, una oficina u otro inmueble urbano afecto a su actividad a un arrendador residente en España, persona física o entidad. Es el inquilino, no el propietario, quien lo presenta.",
        ],
        bullets: [
          "Si el arrendador es una persona física que declara el alquiler en su renta, la retención es el adelanto de ese IRPF.",
          "Si el arrendador no es residente en España, la retención no va en el 115.",
          "Si alquilas una vivienda para vivir en ella y no para tu actividad, no eres retenedor.",
        ],
      },
      {
        heading: "Cuándo no se retiene",
        body: ["El Reglamento del IRPF (art. 75.3.g) enumera los alquileres de inmuebles urbanos en los que no hay obligación de retener:"],
        bullets: [
          `Cuando la renta que pagas a un mismo arrendador no supera los ${n(RENTAL_MIN)} euros anuales.`,
          "Cuando alquilas una vivienda a nombre de la empresa para sus empleados.",
          "Cuando el arrendador ejerce una actividad de arrendamiento en el epígrafe 861 del IAE (o en otro epígrafe que le faculte para alquilar inmuebles urbanos) y, aplicando las reglas del IAE al valor catastral de sus inmuebles, su cuota no sale cero. Tiene que acreditártelo y te conviene guardar la acreditación.",
        ],
      },
      {
        heading: "Las casillas del modelo 115",
        body: ["El impreso es de los más cortos de la Agencia Tributaria:"],
        table: {
          caption: "Casillas del modelo 115",
          head: ["Casilla", "Qué lleva"],
          rows: [
            ["01", "Número de perceptores (arrendadores)"],
            ["02", "Base de las retenciones: lo pagado al arrendador sin IVA"],
            ["03", `Retenciones e ingresos a cuenta (${RENTAL_RATE} % de la casilla 02)`],
            ["04", "Solo en una complementaria: resultado de la autoliquidación anterior del mismo periodo"],
            ["05", "Resultado a ingresar"],
          ],
        },
      },
      {
        heading: "El resumen anual: modelo 180",
        body: [
          "En enero presentas el modelo 180, el resumen anual de las retenciones por alquiler del año, con los datos de cada arrendador y de cada inmueble. Los importes tienen que coincidir con la suma de tus cuatro 115.",
        ],
      },
      {
        heading: "Qué ocurre en tu IVA y en tu IRPF",
        body: [
          "El alquiler del local es un gasto deducible de tu actividad, como otros [gastos deducibles de un autónomo](/gastos-deducibles-autonomos/). El IVA de la factura del arrendador (si lo lleva) es IVA soportado deducible en tu 303; la retención del 115 no afecta a ese IVA, porque se calcula sobre la base sin IVA. Si el arrendador te factura con retención, lo que le transfieres es la factura menos esa retención.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: autónoma con un local de 800 € al mes",
      body: [
        `Marta paga ${n(800)} € al mes por el local de su estudio, más IVA. En el primer trimestre la base de la retención es de ${n(M115_EX.boxes["02"])} € (sin IVA). La retención del ${RENTAL_RATE} % es de ${n(M115_EX.boxes["03"])} €, que ingresa en el 115 hasta el ${formatDate(M115_EX.dueDate)}.`,
        `En la factura del propietario, Marta le paga la renta más el IVA, menos la retención de ${n(M115_EX.monthlyWithholding)} € cada mes, y esa retención se la ingresa ella a Hacienda con el 115.`,
      ],
    },
    methodology: [
      `Art. 101.8 de la Ley del IRPF y arts. 75.2.a), 75.3.g), 76 y 100 del Reglamento del IRPF (Real Decreto 439/2007): ${RENTAL_RATE} % sobre todos los conceptos que se satisfagan al arrendador, excluido el IVA. El tipo se reduce un ${CM_REDUCTION} % en los inmuebles con derecho a la deducción del art. 68.4 de la Ley del IRPF (Ceuta y Melilla).`,
      `La Palma: disposición adicional 57.ª de la Ley del IRPF, en la redacción del Real Decreto-ley 13/2025 (en vigor el ${LP_DATE_2025}) y del Real Decreto-ley 23/2026 (en vigor el ${LP_DATE_2026}), texto del BOE consultado el 30/11/2026. Las referencias a Ceuta y Melilla del art. 101.8 de la Ley y del art. 100 del Reglamento se entienden hechas también a La Palma, pero en el ejercicio solo para el tipo de retención de los alquileres satisfechos desde esa fecha, con arrendador residente en la isla e inmueble situado en ella. En el trimestre que contiene la fecha, las mensualidades que indiques como pagadas antes mantienen el ${RENTAL_RATE} %.`,
      "Plazo (Orden de 20 de noviembre de 2000, que aprueba los modelos 115 y 180): los veinte primeros días naturales de abril, julio, octubre y enero, trasladado al siguiente día hábil si cae en sábado, domingo o festivo nacional (calendario fiscal del motor).",
      "Las casillas 01 a 05 corresponden al impreso oficial del 115; la AEAT no publica en su sede una descripción casilla a casilla, por lo que las hemos contrastado con las guías de uso habitual.",
    ],
    faq: [
      { q: "¿Cuándo se presenta el modelo 115?", a: "Cada trimestre, durante los veinte primeros días naturales de abril, julio, octubre y enero. Si el día 20 es sábado, domingo o festivo, el plazo pasa al siguiente día hábil." },
      { q: "¿Se retiene sobre la renta con IVA o sin IVA?", a: `Sin IVA. La retención del ${RENTAL_RATE} % se calcula sobre todo lo que pagas al arrendador por el alquiler, salvo el IVA.` },
      { q: "¿Y si el propietario es una empresa?", a: "También se retiene si es una sociedad residente en España, salvo en los supuestos sin retención del art. 75.3.g del Reglamento del IRPF. Pídele que acredite, si es el caso, que su actividad de alquiler está en el epígrafe 861 del IAE." },
      { q: `¿Se presenta el 115 si el alquiler es inferior a ${n(RENTAL_MIN)} € al año?`, a: `No hay obligación de retener cuando lo que pagas a un mismo arrendador no supera ${n(RENTAL_MIN)} € en el año, así que no se presenta.` },
      { q: "¿Y si el local está en La Palma?", a: `Si el arrendador reside en La Palma, el inmueble está en la isla y tiene derecho a la deducción del art. 68.4 de la Ley del IRPF, la retención se reduce un ${CM_REDUCTION} % (del ${RENTAL_RATE} % al ${n((RENTAL_RATE * (100 - CM_REDUCTION)) / 100)} %), pero solo en los alquileres que pagas desde el ${LP_DATE_2025} en 2025 o desde el ${LP_DATE_2026} en 2026 (disposición adicional 57.ª de la Ley del IRPF). Lo pagado antes mantiene el ${RENTAL_RATE} %.` },
      { q: "¿Qué es el modelo 180?", a: "Es el resumen anual de las retenciones del modelo 115: se presenta en enero e incluye los datos de cada arrendador e inmueble." },
    ],
    related: ["modelo-111", "modelo-303", "modelo-347", "calculadora-factura"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "modelo-131",
    calculatorId: "modelo-131",
    category: "autonomos",
    title: "Calculadora del modelo 131",
    h1: "Modelo 131: pago fraccionado del IRPF en módulos",
    metaTitle: "Modelo 131: pago fraccionado en módulos y calculadora",
    metaDescription: `Calcula el modelo 131 del trimestre: el ${M131.rateNoEmployees} %, ${M131.rateOneEmployee} % o ${M131.rateMoreThanOne} % del rendimiento de módulos según tu personal asalariado. Casillas, plazos y resultado negativo.`,
    lead: "Indica el rendimiento neto de módulos y las unidades de personal asalariado. Te decimos el pago fraccionado del trimestre, lo que restan las retenciones y la minoración, y cuándo vence.",
    model: "131",
    fields: [
      { name: "quarter", label: "Trimestre", type: "select", default: 1, options: [1, 2, 3, 4].map((q) => ({ value: q, label: `${q}T` })) },
      {
        name: "netIncome",
        label: "Rendimiento neto de módulos (casilla 01)",
        type: "money",
        default: 20000,
        help: "El rendimiento neto anual que resulta de aplicar los módulos con los datos-base del 1 de enero, con las reducciones generales de la orden de módulos. No lo dividas entre cuatro.",
      },
      {
        name: "employeeUnits",
        label: "Unidades de personal asalariado",
        type: "number",
        default: 1,
        min: 0,
        step: 0.01,
        help: `0 si no tienes asalariados (${M131.rateNoEmployees} %); de 0,01 a 1 (${M131.rateOneEmployee} %); más de 1 (${M131.rateMoreThanOne} %). La AEAT lo cuenta por horas anuales respecto al convenio colectivo.`,
      },
      { name: "withholdings", label: "Retenciones e ingresos a cuenta del trimestre (casilla 08)", type: "money", default: 0, help: "Solo las que te hayan practicado tus clientes sobre las ventas de la actividad." },
      {
        name: "previousYearNetIncome",
        label: "Rendimiento neto del año pasado",
        type: "money",
        default: 15000,
        help: `Si fue de ${n(M131_RATE_MIN[M131_RATE_MIN.length - 1][0])} € o menos, o no tenías actividad (pon 0), restas de ${M131_RATE_MIN[M131_RATE_MIN.length - 1][1]} a ${M131_RATE_MIN[0][1]} € en cada pago (casilla 09).`,
      },
      { name: "previousNegativeResults", label: "Resultados negativos pendientes (casilla 11)", type: "money", default: 0, help: "Importe «a deducir» de trimestres anteriores del mismo año que todavía no has restado." },
      { name: "ceutaMelilla", label: "Mi actividad está en Ceuta o Melilla con derecho a la deducción del art. 68.4", type: "boolean", default: false, help: `Los porcentajes se reducen un ${M131.ceutaMelillaReduction} %.` },
      { name: "laPalma", label: "Resido en La Palma y mi actividad está allí, con derecho a la deducción (4T de 2025; 3T y 4T de 2026)", type: "boolean", default: false, help: `Disposición adicional 57.ª de la Ley del IRPF: los porcentajes se reducen un ${M131.ceutaMelillaReduction} % en el 4T de 2025 y en el 3T y el 4T de 2026.` },
      { name: "minorationUsedInModelo130", label: "Minoración ya aplicada en el modelo 130 del trimestre", type: "money", default: 0, help: "Solo si presentas también el 130: la minoración es única entre los dos modelos." },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "amountToPay", label: "A ingresar este trimestre", tone: "hacienda", primary: true },
      { path: "rate", label: "Porcentaje aplicado", tone: "neutral", format: "pct" },
      { path: "boxes.02", label: "Pago según módulos (casilla 02)", tone: "neutral" },
      { path: "boxes.09", label: "Minoración (casilla 09)", tone: "neutral" },
      { path: "dueDate", label: "Último día para presentar", tone: "neutral", format: "date" },
    ],
    explanation: [
      {
        heading: "Qué es el modelo 131",
        body: [
          "El modelo 131 es la autoliquidación con la que adelantas cada trimestre el IRPF de tu actividad si tributas por estimación objetiva, el [régimen de módulos](/glosario/regimen-de-modulos/). Es el equivalente del [modelo 130](/modelos/modelo-130/), que presentan quienes tributan en estimación directa, pero no depende de lo que facturas ni de lo que gastas: se calcula con el rendimiento que resulta de aplicar los módulos.",
          "Lo que ingresas con el 131 es un pago a cuenta: en la declaración de la renta se calcula el impuesto del año y se resta lo adelantado. Para ver cómo encajan los pagos fraccionados con el resto de impuestos, consulta [qué impuestos paga un autónomo](/autonomos/impuestos/).",
        ],
      },
      {
        heading: "Quién tiene que presentarlo",
        body: [
          "Lo presentan los contribuyentes del IRPF que ejercen actividades económicas, incluidas las agrícolas, ganaderas y forestales, y determinan su rendimiento neto por estimación objetiva (art. 4 de la Orden EHA/672/2007 y art. 109 del Reglamento del IRPF).",
          "Las actividades agrícolas, ganaderas y forestales no están obligadas a pagar el pago fraccionado si en el año natural anterior al menos el 70 % de sus ingresos, sin contar subvenciones ni indemnizaciones, tuvo retención o ingreso a cuenta (art. 109.3 y 109.4 del Reglamento).",
          "Si dejas los módulos, por renuncia o por exclusión, pasas a estimación directa y a presentar el 130. Los cambios de régimen se comunican a Hacienda con la declaración censal, el [modelo 036](/modelos/modelo-036/).",
        ],
      },
      {
        heading: `Cuánto se paga: el ${M131.rateNoEmployees} %, el ${M131.rateOneEmployee} % o el ${M131.rateMoreThanOne} %`,
        body: [
          "El pago fraccionado de cada trimestre es un porcentaje del rendimiento neto que resulta de aplicar los módulos con los datos-base del primer día del año (o del inicio de la actividad). El porcentaje depende de las unidades del módulo de personal asalariado (art. 110.1.b del Reglamento del IRPF y casilla 02 del modelo):",
        ],
        table: {
          caption: "Porcentaje del modelo 131 según el personal asalariado",
          head: ["Unidades del módulo personal asalariado", "Porcentaje de la casilla 01"],
          rows: [
            ["0 (sin personal asalariado)", `${M131.rateNoEmployees} %`],
            ["De 0,01 a 1 (una persona asalariada)", `${M131.rateOneEmployee} %`],
            ["1,01 o más", `${M131.rateMoreThanOne} %`],
          ],
        },
        bullets: [
          "La misma cifra sirve para los cuatro trimestres: no se divide entre cuatro ni se acumula. El resultado de cada trimestre es el mismo salvo por las retenciones, la minoración y los negativos que restes.",
          `Si no puede determinarse ningún dato-base, el pago es el ${M131.rateNoDataBase} % de las ventas o ingresos del trimestre.`,
          `En actividades agrícolas, ganaderas, forestales o pesqueras es el ${M131.rateAgricultural} % de los ingresos del trimestre, sin subvenciones de capital ni indemnizaciones.`,
          `Puedes aplicar un porcentaje superior al que te corresponde, nunca uno inferior (art. 110.4). Con derecho a la deducción del art. 68.4 de la Ley del IRPF (Ceuta y Melilla), los porcentajes se reducen un ${M131.ceutaMelillaReduction} %. La misma reducción se aplica a los residentes en La Palma (disposición adicional 57.ª de la Ley del IRPF), pero solo en los pagos fraccionados cuyo plazo no había empezado al entrar en vigor el Real Decreto-ley 23/2026: el 3T y el 4T de 2026.`,
        ],
      },
      {
        heading: "Qué se resta del pago",
        body: ["Del importe de la casilla 02 (y de las 04 y 06, si las usas) se restan, por este orden en el impreso:"],
        bullets: [
          "Las retenciones e ingresos a cuenta que te hayan practicado en el trimestre sobre las ventas de la actividad (casilla 08, art. 110.3.b.1.º). Si superan el pago del trimestre, la diferencia se puede deducir en los siguientes pagos del mismo año.",
          `La minoración por rendimientos bajos (casilla 09, art. 110.3.c): ${M131_RATE_MIN.map(([limit, amount]) => `${amount} € si el rendimiento neto de actividades del año anterior fue de hasta ${n(limit)} €`).join("; ")}. Si no tuviste actividad el año anterior, se considera cero. Es una minoración única por pago: si también presentas el [modelo 130](/modelos/modelo-130/) del trimestre, la casilla 13 del 130 y la 09 del 131 no pueden sumar más que su importe.`,
          "Los resultados negativos de trimestres anteriores del mismo ejercicio que todavía no hayas aplicado (casilla 11), sin que la casilla 11 supere la 10.",
        ],
      },
      {
        heading: "Las casillas del modelo 131",
        body: ["La Agencia Tributaria divide el impreso en cuatro apartados:"],
        table: {
          caption: "Casillas del modelo 131",
          head: ["Casilla", "Qué lleva"],
          rows: [
            ["01", "Apartado I: suma de los rendimientos netos a efectos del pago fraccionado de las actividades en módulos"],
            ["02", "Pago fraccionado del trimestre: el porcentaje que corresponde aplicado a cada actividad"],
            ["03 y 04", `Apartado II: ventas o ingresos del trimestre sin datos-base y su ${M131.rateNoDataBase} %`],
            ["05 y 06", `Apartado III: ingresos del trimestre de actividades agrícolas, ganaderas o forestales y su ${M131.rateAgricultural} % (con reducción del ${M131.youngFarmerReduction} % para jóvenes agricultores y asalariados agrarios)`],
            ["07", "Suma de las casillas 02, 04 y 06"],
            ["08", "Retenciones e ingresos a cuenta del trimestre"],
            ["09", "Minoración por rendimientos netos del año anterior"],
            ["10", "Casilla 07 menos casilla 08 menos casilla 09"],
            ["11", "Resultados negativos anteriores del mismo ejercicio"],
            ["12", "Deducción por adquisición de vivienda habitual con financiación ajena (régimen transitorio)"],
            ["13", "Casilla 10 menos casilla 11 menos casilla 12"],
            ["14", "Solo en una complementaria: resultado a ingresar de las autoliquidaciones anteriores del mismo periodo"],
            ["15", "Resultado: casilla 13 menos casilla 14"],
          ],
        },
      },
      {
        heading: "Qué pasa si el resultado es negativo",
        body: [
          "Si la casilla 15 sale negativa en el primer, segundo o tercer trimestre, marcas «A deducir» y esa cantidad se resta en los siguientes pagos fraccionados del mismo año a través de la casilla 11. Si sale negativa en el cuarto trimestre, o cero, se presenta como negativa: no hay que ingresar nada y el exceso se regulariza en la renta.",
          "La casilla 15 positiva se ingresa. Una complementaria solo sirve para corregir un resultado a ingresar que quedó por debajo de lo debido.",
        ],
      },
      {
        heading: "Módulos no es «no llevar cuentas»",
        body: [
          "En módulos no restas tus gastos reales para calcular el rendimiento: el rendimiento sale de los módulos del ejercicio, que fija cada año una orden del Ministerio de Hacienda. Por eso los [gastos deducibles de un autónomo](/gastos-deducibles-autonomos/) pesan en estimación directa y mucho menos aquí. Si tus gastos son altos y tus módulos también, compara los dos métodos antes de que acabe el año, porque la renuncia a módulos tiene plazos y efecto durante varios años.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: peluquería con una persona contratada",
      body: [
        `Elena tributa por módulos y, con los datos-base del 1 de enero, el rendimiento neto de su actividad a efectos del pago fraccionado es de ${n(M131_EX.boxes["01"])} €. Tiene una persona asalariada a jornada completa (1 unidad), así que le corresponde el ${M131_EX.rate} %. Su rendimiento del año anterior fue de ${n(15000)} €, por encima del tope de la minoración.`,
        `En el primer trimestre ingresa ${n(M131_EX.boxes["02"])} € (el ${M131_EX.rate} % de ${n(M131_EX.boxes["01"])} €) en el 131, hasta el ${formatDate(M131_EX.dueDate)}. Los cuatro trimestres paga lo mismo si no cambian los datos-base. Con más de una persona asalariada habría pagado ${n(M131_EX_MORE.boxes["02"])} € y sin asalariados, ${n(M131_EX_NONE.boxes["02"])} €.`,
      ],
    },
    methodology: [
      "Arts. 99.7 y 101.11.b) de la Ley del IRPF (4 %, 3 % con una sola persona asalariada y 2 % sin personal) y arts. 109 a 111 del Reglamento del IRPF (Real Decreto 439/2007), texto consolidado del BOE consultado el 30/11/2026. El art. 110.1.b) fija el 4 % del rendimiento neto de módulos, el 3 % con una sola persona asalariada y el 2 % sin personal; el 110.1.c) el 2 % de los ingresos en actividades agrícolas, ganaderas, forestales o pesqueras; el 110.2, la reducción del 60 % de los porcentajes para Ceuta y Melilla; el 110.3, las deducciones; y el 110.4, la posibilidad de aplicar porcentajes superiores.",
      "Casillas, intervalos de unidades de personal asalariado y trato de los resultados negativos: instrucciones del modelo 131 de la Agencia Tributaria (Orden EHA/672/2007, de 19 de marzo, que aprueba los modelos 130 y 131).",
      "Plazo (art. 111 del Reglamento): del 1 al 20 de abril, julio y octubre, y del 1 al 30 de enero del año siguiente para el cuarto trimestre, trasladado al siguiente día hábil si cae en sábado, domingo o festivo nacional (calendario fiscal del motor).",
      "La Palma: disposición adicional 57.ª de la Ley del IRPF, en la redacción del Real Decreto-ley 23/2026, de 8 de septiembre. Las referencias a Ceuta y Melilla del art. 101 de la Ley y de su desarrollo se entienden hechas también a La Palma, y para los pagos fraccionados de 2026 solo cuentan los que no habían empezado a presentarse al entrar en vigor el real decreto-ley (3T y 4T). Las instrucciones del modelo 131 de la AEAT coinciden.",
      "El rendimiento neto de módulos (casilla 01) no lo calcula el motor: depende de la orden anual de módulos (para 2026, la Orden HAC/1425/2025) y de tus signos, índices y datos-base. Se introduce ya calculado.",
    ],
    faq: [
      { q: "¿Cuándo se presenta el modelo 131?", a: "Del 1 al 20 de abril, julio y octubre para los tres primeros trimestres, y del 1 al 30 de enero del año siguiente para el cuarto. Si el último día cae en sábado, domingo o festivo, pasa al siguiente día hábil." },
      { q: "¿Qué porcentaje se aplica en el modelo 131?", a: `El ${M131.rateMoreThanOne} % del rendimiento neto de módulos con más de una unidad de personal asalariado, el ${M131.rateOneEmployee} % con una sola persona y el ${M131.rateNoEmployees} % si no tienes personal asalariado (art. 110.1.b del Reglamento del IRPF).` },
      { q: "¿Se divide el rendimiento entre cuatro?", a: `No. El porcentaje se aplica a la cifra anual de rendimiento neto de módulos con los datos-base del 1 de enero, y esa misma cifra sirve cada trimestre. Un ${M131.rateOneEmployee} % sobre ${n(M131_EX.boxes["01"])} € son ${n(M131_EX.boxes["02"])} € en cada uno de los cuatro pagos.` },
      { q: "¿Tengo que presentarlo si no he facturado nada en el trimestre?", a: "El 131 no se calcula con lo que facturas, sino con los módulos, así que el pago sale igual. Si el resultado es cero o negativo, se presenta como declaración negativa; no es una obligación que desaparezca mientras sigas en módulos." },
      { q: "¿Qué diferencia hay con el modelo 130?", a: "El [modelo 130](/modelos/modelo-130/) es el pago fraccionado de quienes tributan en estimación directa y se calcula con el beneficio real acumulado del año (el 20 %); el 131, el de quienes tributan en módulos, con el rendimiento que resulta de los módulos." },
      { q: "¿Cambian los porcentajes en 2027?", a: "No hemos visto ningún cambio en los porcentajes de módulos (art. 101.11.b de la Ley del IRPF y art. 110.1.b del Reglamento) en el texto consolidado del BOE actualizado el 25/11/2026, que sí modifica a partir de 2027 el porcentaje de la estimación directa. Si cambian, el motor los actualizará con una nueva versión." },
    ],
    related: ["modelo-130", "modelo-303", "calculadora-autonomos", "cuanto-reservar-para-hacienda"],
    cta: { title: "¿Módulos o estimación directa?", body: "Revisamos con tus cifras reales qué método te conviene y qué plazos tienes para cambiar.", href: "/servicios/", label: "Ver servicios" },
    updatedAt: UPDATED,
  },
  {
    slug: "tarifa-plana-autonomos",
    calculatorId: "flat-rate",
    category: "autonomos",
    title: "Comprobador de la tarifa plana",
    h1: "Tarifa plana de autónomos: comprueba si puedes pedirla",
    metaTitle: "Tarifa plana de autónomos 2026: requisitos y comprobador",
    metaDescription: `Comprueba si puedes pedir la tarifa plana de autónomos: años sin alta, segundo año según el SMI, plazos y cuánto ahorras frente a la cuota ordinaria.`,
    lead: `La tarifa plana es una cuota reducida de ${FLAT_FEE} € al mes durante los primeros 12 meses (la cifra de 2026, pendiente de confirmar, se explica más abajo). Responde unas preguntas y te decimos si cumples los requisitos, si puedes prorrogarla y cuánto ahorras.`,
    fields: [
      {
        name: "timeWithoutAlta",
        label: "¿Cuánto tiempo llevas sin estar de alta como autónomo?",
        type: "select",
        default: "never",
        help: "Se cuenta desde la fecha de efectos de tu última baja en el RETA hasta la fecha en que vas a darte de alta de nuevo.",
        options: [
          { value: "never", label: "Nunca he sido autónomo" },
          { value: "under_2y", label: "Menos de 2 años desde mi última baja" },
          { value: "2_to_3y", label: "Entre 2 y 3 años desde mi última baja" },
          { value: "3y_or_more", label: "3 años o más desde mi última baja" },
        ],
      },
      { name: "previouslyEnjoyed", label: "En mi alta anterior disfruté de la tarifa plana", type: "boolean", default: false, help: "Si ya la disfrutaste, tienen que pasar 3 años desde la baja, no 2." },
      { name: "familyMember", label: "Me incorporo como familiar de un autónomo (hasta segundo grado)", type: "boolean", default: false, help: "Parientes por consanguinidad o afinidad hasta el segundo grado, o por adopción, que se incorporan al RETA." },
      { name: "specialGroup", label: "Tengo discapacidad del 33 % o más, o soy víctima de violencia de género o de terrorismo", type: "boolean", default: false },
      { name: "expectedNetIncome", label: "Rendimientos netos previstos al año como autónomo", type: "money", default: 14000, help: "Es lo que prevés ganar después de gastos. Se compara con el SMI anual para el segundo periodo y sirve para calcular tu cuota ordinaria." },
      {
        name: "fiscalYear",
        label: "Año del alta",
        type: "select",
        default: 2026,
        options: [
          { value: 2026, label: "2026" },
          { value: 2025, label: "2025" },
        ],
      },
    ],
    highlights: [
      { path: "eligible", label: "¿Puedes pedir la tarifa plana?", tone: "tuyo", format: "yesno", primary: true },
      { path: "reasons", label: "Por qué", tone: "neutral", format: "list" },
      { path: "firstPeriodMonthlyFee", label: "Cuota reducida al mes (sin MEI)", tone: "neutral" },
      { path: "ordinaryMonthlyFee", label: "Cuota ordinaria con tus rendimientos (sin MEI)", tone: "neutral" },
      { path: "totalSavings", label: "Ahorro total estimado", tone: "tuyo" },
      { path: "totalMonths", label: "Meses con cuota reducida", tone: "neutral", format: "text" },
    ],
    explanation: [
      {
        heading: "Qué es la tarifa plana",
        body: [
          "La tarifa plana es la cuota reducida por inicio de actividad que regula el art. 38 ter de la Ley 20/2007 del Estatuto del trabajo autónomo. Sustituye a la cuota normal durante los primeros 12 meses naturales completos desde el alta en el RETA y exime de cotizar por cese de actividad y por formación profesional.",
          "Durante esos meses la cuota no se regulariza con tus rendimientos reales y las prestaciones se calculan con la base mínima del tramo inferior de la tabla general (art. 38 ter, apartados 5 y 6).",
        ],
      },
      {
        heading: "Requisitos",
        body: ["La ley pide estar en alguno de estos dos casos y no estar excluido:"],
        bullets: [
          "Causar alta inicial en el RETA, o no haber estado de alta en los dos años inmediatamente anteriores, contados desde la fecha de efectos del alta. Dicho de otro modo: entre la fecha de efectos de tu última baja y la de tu nueva alta tienen que haber pasado al menos dos años.",
          "Si ya disfrutaste de las reducciones en tu alta anterior, el periodo de baja exigido pasa a ser de tres años (apartado 4).",
          "No ser familiar de un autónomo hasta el segundo grado de consanguinidad o afinidad, o por adopción, que se incorpora al RETA, ni miembro de un instituto de vida consagrada de la Iglesia Católica incluido en el RETA (apartado 11).",
          "Pedirla al darte de alta: la solicitud se hace en el momento del alta en el RETA (apartado 3).",
        ],
      },
      {
        heading: "¿Cuánto cuesta la tarifa plana?",
        body: [
          `La cuota reducida es de ${FLAT_FEE} € al mes. Esa cifra se fijó en la disposición transitoria quinta del Real Decreto-ley 13/2022 para las altas de 2023 a 2025. Para 2026 en adelante esa norma remite a la Ley de Presupuestos Generales del Estado, y no hay presupuestos nuevos aprobados: muchas guías siguen hablando de ${FLAT_FEE} € y la web de la Seguridad Social describe esa cuota para las altas de 2023 a 2025 sin indicar la de 2026, así que no hemos podido confirmar en una norma publicada la cifra de las altas de 2026. Compruébala en la Seguridad Social cuando te des de alta.`,
          `A esa cuota se suma el Mecanismo de Equidad Intergeneracional (MEI), que no está bonificado (art. 127 bis de la Ley General de la Seguridad Social). Por eso las cifras de esta página, tanto la cuota reducida como la ordinaria con la que se comparan, no incluyen el MEI: tu pago mensual real es la cuota reducida más el MEI.`,
        ],
      },
      {
        heading: "El segundo año: la prórroga de 12 meses",
        body: [
          `Pasados los 12 primeros meses, puedes pedir otros 12 meses con cuota reducida si tus rendimientos económicos netos anuales son inferiores al salario mínimo interprofesional anual que corresponda a ese periodo. Ese SMI es el de los años que abarca el segundo periodo, que para un alta de 2026 empieza en 2027 y todavía no se conoce: como referencia, el SMI de 2026 (${n(P.generalRegime.smiMonthly14)} € al mes en 14 pagas) son ${n(FLAT_SMI)} € al año.`,
          `Los rendimientos se miden como en el cálculo de tu cuota (art. 308.1.c de la Ley General de la Seguridad Social): el importe previsto menos la deducción del ${P.reta.genericExpensesRate} % por gastos genéricos. Por eso la calculadora compara con el SMI el ${100 - P.reta.genericExpensesRate} % de lo que indicas.`,
          "Hay que pedirla antes de que empiece ese segundo periodo, con una declaración de que tus rendimientos previstos serán inferiores al SMI. Si el segundo periodo abarca dos años naturales, el requisito se mira en cada uno. Si después superas el SMI, la Seguridad Social regulariza la cuota reducida de ese año.",
        ],
      },
      {
        heading: "Discapacidad, violencia de género y terrorismo",
        body: [
          "Si tienes un grado de discapacidad igual o superior al 33 %, o eres víctima de violencia de género o de terrorismo, el primer periodo es de 24 meses y el segundo de 36 (apartado 10). Según la disposición transitoria quinta del RDL 13/2022, la cuota es de 80 € hasta cumplir los primeros 24 meses y de 160 € a partir del mes 25.",
        ],
      },
      {
        heading: "Qué pasa cuando termina",
        body: [
          "Terminado el máximo de meses con cuota reducida, cotizas por la base y el tipo que te correspondan por tus rendimientos reales, con todas las contingencias, desde el primer día del mes siguiente (apartado 8). Si te das de baja antes de terminar, pierdes el derecho al resto de la reducción (apartado 4).",
          "Tener trabajadores no te quita la tarifa plana (apartado 7).",
        ],
      },
    ],
    example: {
      title: "Ejemplo: diseñadora que se da de alta por primera vez",
      body: [
        `Lucía nunca ha sido autónoma y prevé ganar ${n(14000)} € al año como diseñadora freelance. Cumple los requisitos: cotiza ${n(FLAT.firstPeriodMonthlyFee ?? 0)} € al mes (más el MEI) durante ${FLAT.firstPeriodMonths} meses en vez de los ${n(FLAT_ORDINARY)} € de la cuota ordinaria sin MEI (${n(FLAT_RETA_FEE)} € con MEI), un ahorro de ${n(FLAT_SAVINGS_1)} €.`,
        `Como sus rendimientos previstos (${n(14000)} €) son inferiores al SMI anual de referencia (${n(FLAT_SMI)} €), puede pedir otros ${FLAT.extensionMonths} meses si lo siguen siendo respecto al SMI de esos años. En total ahorra unos ${n(FLAT_SAVINGS_TOTAL)} € en ${FLAT.totalMonths} meses.`,
      ],
    },
    methodology: [
      "Art. 38 ter de la Ley 20/2007, del Estatuto del trabajo autónomo (texto consolidado, en vigor desde el 1 de enero de 2023 según el RDL 13/2022 y el RDL 14/2022) y disposición transitoria quinta del Real Decreto-ley 13/2022 (cuantía para 2023-2025).",
      `Cuota ordinaria de comparación: la que resulta en el sistema de cotización por ingresos reales con tus rendimientos previstos (tramo y base mínima del tramo, tipo total ${n(P.reta.totalRate)} %), sin el MEI. SMI de referencia: el de 2026, ${n(P.generalRegime.smiMonthly14)} € por 14 pagas.`,
      "No comprobamos si estás al corriente de pago con la Seguridad Social: ese requisito no figura en el art. 38 ter y no lo hemos verificado en otra norma. Tampoco modelamos las bonificaciones autonómicas ni locales.",
    ],
    faq: [
      { q: "¿Cuánto es la tarifa plana de autónomos en 2026?", a: `${FLAT_FEE} € al mes durante los primeros 12 meses, según las guías especializadas. La norma que la fija (RDL 13/2022) cubre las altas hasta 2025 y desde 2026 remite a la Ley de Presupuestos: no hemos podido confirmar la cifra de las altas de 2026 en una norma publicada.` },
      { q: "¿Cuántos años tengo que estar sin alta para volver a pedirla?", a: "Dos años sin estar de alta, contados desde la fecha de efectos de tu última baja hasta la fecha de efectos de la nueva alta (art. 38 ter). Si ya disfrutaste de la tarifa plana en tu alta anterior, tres años de baja." },
      { q: "¿Puedo tener la tarifa plana dos años?", a: `Sí, si tus rendimientos económicos netos anuales son inferiores al SMI anual de los años del segundo periodo (como referencia, ${n(FLAT_SMI)} € el de 2026). Hay que pedir el segundo periodo antes de que empiece.` },
      { q: "¿La cuota de la tarifa plana incluye el MEI?", a: "No. El Mecanismo de Equidad Intergeneracional no está bonificado y se paga además de la cuota reducida; esta página compara las cuotas sin MEI para no mezclar conceptos." },
      { q: "¿Se pierde la tarifa plana si contrato a un trabajador?", a: "No. El art. 38 ter.7 dice que se aplica aunque el autónomo emplee a trabajadores por cuenta ajena." },
      { q: "¿Y si me doy de baja antes de terminar los 12 meses?", a: "El derecho a la reducción se extingue con la baja. Para volver a acogerte tendrás que dejar pasar de nuevo los años de baja exigidos: tres si ya la disfrutaste." },
      { q: "¿La tarifa plana afecta a mis prestaciones?", a: "Mientras la disfrutas, las prestaciones se calculan como si cotizaras por la base mínima del tramo inferior de la tabla general (art. 38 ter.5). Cuánto cobrarías de baja con esa base te lo dice la [calculadora de baja de autónomo](/calculadora-baja-autonomo/)." },
    ],
    related: ["cuota-autonomos", "calculadora-baja-autonomo", "calculadora-autonomos", "modelo-130", "calculadora-factura"],
    cta: { title: "¿Te vas a dar de alta?", body: "Te explicamos el alta paso a paso: el 036 en Hacienda y el RETA en la Seguridad Social.", href: "/alta-autonomo/", label: "Guía del alta de autónomo" },
    updatedAt: UPDATED,
  },
  {
    slug: "calculadora-baja-autonomo",
    calculatorId: "temporary-disability",
    category: "autonomos",
    title: "Calculadora de baja de autónomo",
    h1: "Calculadora de baja de autónomo: base reguladora y prestación por incapacidad temporal",
    metaTitle: "Calculadora de baja de autónomo y base reguladora 2026",
    metaDescription: "Calcula cuánto cobras de baja médica como autónomo: base reguladora diaria, tramos del 60 % y del 75 % y la cuota que sigues pagando. Con fuentes del BOE.",
    lead: "Calcula la base reguladora de tu baja médica como autónomo y cuánto vas a cobrar por incapacidad temporal: los días sin prestación, los tramos del 60 % y del 75 %, la media al mes y la cuota de autónomos que sigues pagando mientras estás de baja.",
    addedAt: "2026-12-08",
    fields: [
      {
        name: "contingency",
        label: "Causa de la baja",
        type: "select",
        default: "enfermedad_comun",
        options: [
          { value: "enfermedad_comun", label: "Enfermedad común" },
          { value: "accidente_no_laboral", label: "Accidente no laboral" },
          { value: "profesional", label: "Accidente de trabajo o enfermedad profesional" },
        ],
      },
      {
        name: "contributionBase",
        label: "Base de cotización mensual de referencia",
        type: "money",
        default: 1000,
        help: `La del mes anterior al mes previo a la baja: para una baja en diciembre, la de octubre. La base mínima del RETA en 2026 es de ${n(IT_MIN_BASE)} € y la máxima, de ${n(IT_MAX_BASE)} €.`,
      },
      { name: "leaveDays", label: "Días de baja", type: "number", default: IT_DAYS, min: 1, max: IT.maxDays, suffix: "días", help: `Días naturales, contando el de la baja médica como el primero. Máximo ${IT.maxDays} (${IT.ordinaryMaxDays} días prorrogables otros ${IT.maxDays - IT.ordinaryMaxDays}).` },
      { name: "contributionPeriodMet", label: "Tengo al menos 180 días cotizados en los últimos 5 años", type: "boolean", default: true, help: "Solo se exige si la baja es por enfermedad común." },
      { name: "flatRate", label: "Pago la tarifa plana", type: "boolean", default: false, help: "Cambia la cuota que sigues pagando durante la baja, no la prestación." },
      { ...YEAR_FIELD, label: "Año de la base de cotización" },
    ],
    highlights: [
      { path: "totalGross", label: "Prestación bruta por toda la baja", tone: "tuyo", primary: true },
      { path: "segmentLines", label: "Desglose por tramos", tone: "neutral", format: "list" },
      { path: "dailyRegulatoryBase", label: "Base reguladora diaria", tone: "neutral" },
      { path: "averageMonthly", label: "Media al mes (30 días)", tone: "tuyo" },
      { path: "unpaidDays", label: "Días sin prestación", tone: "neutral", format: "text" },
      { path: "estimatedSelfPaidContribution", label: "Cuota de autónomos a tu cargo (hasta el día 60)", tone: "ss" },
      { path: "contributionPaidByMutuaDays", label: "Días con la cuota a cargo de la mutua", tone: "neutral", format: "text" },
      { path: "grossMinusContribution", label: "Prestación menos tu cuota", tone: "tuyo" },
      { path: "reasons", label: "Qué se ha aplicado", tone: "neutral", format: "list" },
    ],
    explanation: [
      {
        heading: "Cómo se calcula la base reguladora de un autónomo",
        body: [
          `La base reguladora diaria es tu base de cotización al RETA dividida entre ${IT.baseDivisor}, sea cual sea la causa de la baja. La base que cuenta es la del mes inmediatamente anterior al mes previo al de la baja: si te dan la baja en diciembre, la de octubre (art. 318.h de la Ley General de la Seguridad Social, añadido por el Real Decreto-ley 31/2026 y en vigor desde el 21 de octubre de 2026). Si te diste de alta en el RETA el mes anterior al de la baja, se usa la base de ese mes; si fue en el mismo mes, la de ese mes.`,
          `Con una base de ${n(1000)} € al mes, la base reguladora es de ${n(IT_EX.dailyRegulatoryBase)} € al día. Por eso la base reguladora sale de la [base de cotización](/autonomos/base-de-cotizacion/) que eliges: cotizar por la base mínima abarata la [cuota de autónomos](/cuota-autonomos/), pero también la prestación si te pones enfermo.`,
          "Es una regla nueva: para bajas que empezaron antes del 21 de octubre de 2026 la calculadora no indica de qué mes es la base.",
        ],
      },
      {
        heading: "Cuánto cobra un autónomo de baja: los tramos",
        body: [
          `Si la baja es por enfermedad común o por un accidente no laboral, los tres primeros días no se cobran; del día 4 al 20, ambos inclusive, cobras el ${IT.common[1]!.rate} % de la base reguladora, y desde el día 21, el ${IT.common[2]!.rate} %. Si es por un accidente de trabajo o una enfermedad profesional, el ${IT.professional[1]!.rate} % desde el día siguiente al de la baja (arts. 10 y 11 del Real Decreto 1273/2003). La cobertura de estas contingencias profesionales es obligatoria para los autónomos (art. 316 de la Ley General de la Seguridad Social).`,
        ],
        table: {
          caption: "Porcentaje de la base reguladora según el día de baja",
          head: ["Día de baja", "Enfermedad común o accidente no laboral", "Accidente de trabajo o enfermedad profesional"],
          rows: [
            ["Día 1 (el de la baja)", "Sin prestación", "Sin prestación"],
            ["Días 2 y 3", "Sin prestación", `${IT.professional[1]!.rate} %`],
            ["Días 4 a 20", `${IT.common[1]!.rate} %`, `${IT.professional[1]!.rate} %`],
            ["Desde el día 21", `${IT.common[2]!.rate} %`, `${IT.professional[1]!.rate} %`],
          ],
        },
      },
      {
        heading: "¿Cuánto es el 75 % de la base reguladora?",
        body: [
          `Divide tu base de cotización mensual entre ${IT.baseDivisor} y multiplica por 0,75. Con ${n(1000)} € de base: ${n(1000)} ÷ ${IT.baseDivisor} = ${n(IT_EX.dailyRegulatoryBase)} € al día, y el 75 % son ${n(IT_RATE(IT_EX, 75))} € al día (el 60 %, ${n(IT_RATE(IT_EX, 60))} €). La tabla resume varias bases para una baja de ${IT_DAYS} días por enfermedad común, calculadas con nuestro motor fiscal:`,
        ],
        table: {
          caption: `Base reguladora y prestación diaria según la base de cotización (${IT_DAYS} días de baja por enfermedad común)`,
          head: ["Base de cotización mensual", "Base reguladora diaria", "60 % al día", "75 % al día", `Total ${IT_DAYS} días`],
          rows: IT_TABLE_ROWS,
          dataset: { name: "Base reguladora y prestación por incapacidad temporal de autónomos", description: "Base reguladora diaria y prestación por incapacidad temporal de un autónomo del RETA para varias bases de cotización, calculadas con el motor fiscal de Asesoría Fiscal Digital." },
        },
      },
      {
        heading: "Requisitos para cobrar la baja",
        bullets: [
          `Por enfermedad común, haber cotizado ${IT.minContributionDays} días en los ${IT.contributionLookbackYears} años anteriores a la baja. Por accidente, laboral o no, o por enfermedad profesional no se exige un periodo mínimo (art. 172 de la Ley General de la Seguridad Social).`,
          "Estar al corriente en el pago de las cuotas a la Seguridad Social (art. 12 del Real Decreto 1273/2003).",
          "Tener la baja médica: la prestación dura mientras estás impedido para trabajar, hasta 365 días prorrogables otros 180 (art. 169 de la Ley General de la Seguridad Social).",
        ],
        body: ["Para cobrar la prestación por incapacidad temporal como autónomo necesitas:"],
      },
      {
        heading: "La cuota de autónomos mientras estás de baja",
        body: [
          `Sigues de alta y sigues pagando la cuota los primeros ${IT.selfPaidContributionDays} días de baja. Si tienes derecho a la prestación, pasados ${IT.selfPaidContributionDays} días desde la baja médica el pago de las cuotas corresponde a la mutua o, en su caso, al Servicio Público de Empleo Estatal (art. 309.2 de la Ley General de la Seguridad Social); sin derecho a la prestación, las sigues pagando tú. La calculadora estima la cuota a tu cargo a prorrata por días; el cargo real va por meses.`,
        ],
      },
      {
        heading: "Cómo tributa la prestación",
        body: [
          "La prestación por incapacidad temporal tributa en tu IRPF como rendimiento del trabajo, no como ingreso de tu actividad (art. 17.2.a.1.ª de la Ley del IRPF): no la incluyas en tus facturas ni en el [modelo 130](/modelos/modelo-130/). La calculadora da la cuantía bruta y no calcula ese impuesto.",
        ],
      },
      {
        heading: "Baja médica no es darse de baja como autónomo",
        body: [
          "Esta calculadora es para la baja médica (incapacidad temporal): sigues siendo autónomo y cobras una prestación mientras no puedes trabajar. Si lo que quieres es cerrar tu actividad, darte de baja en Hacienda y en el RETA, eso es otro trámite y está en la guía de [cómo darse de baja como autónomo](/baja-autonomo/).",
        ],
      },
    ],
    example: {
      title: "Ejemplo: un mes de baja por gripe",
      body: [
        `Marta es diseñadora y cotiza por una base de ${n(1000)} € al mes. Coge una gripe y está ${IT_DAYS} días de baja. Su base reguladora es de ${n(IT_EX.dailyRegulatoryBase)} € al día: no cobra los tres primeros días, cobra ${n(IT_EX.segments[1]!.amount)} € por los días 4 a 20 (${IT_EX.segments[1]!.days} × ${n(IT_EX.segments[1]!.dailyAmount)} €) y ${n(IT_EX.segments[2]!.amount)} € por los días 21 a ${IT_DAYS} (${IT_EX.segments[2]!.days} × ${n(IT_EX.segments[2]!.dailyAmount)} €): ${n(IT_EX.totalGross)} € brutos en total. Sigue pagando su cuota de autónomos ese mes.`,
        `Si la baja fuera por un accidente de trabajo, cobraría el 75 % desde el segundo día: ${n(IT_EX_PROF.totalGross)} €. Y si la baja por enfermedad durase 90 días, cobraría ${n(IT_EX_LONG.totalGross)} € y la mutua pagaría su cuota desde el día ${IT.selfPaidContributionDays + 1}.`,
      ],
    },
    methodology: [
      "Base reguladora: art. 318.h de la Ley General de la Seguridad Social (Real Decreto Legislativo 8/2015), añadido por el art. 1.13 del Real Decreto-ley 31/2026, de 20 de octubre (BOE de 21/10/2026, convalidado el 18/11/2026).",
      "Porcentajes y nacimiento del derecho: arts. 10 y 11 del Real Decreto 1273/2003. Carencia: art. 172 LGSS. Duración: arts. 169.1.a y 174.1 LGSS. Cuotas durante la baja: art. 309.2 LGSS. IRPF: art. 17.2.a.1.ª de la Ley 35/2006.",
      "La base reguladora diaria y el importe de cada día se redondean al céntimo. La cuota a tu cargo se estima con la base indicada y el tipo del año (o la tarifa plana), a prorrata por días.",
      "No calculamos recaídas, situaciones especiales de incapacidad temporal, pluriactividad, el IRPF de la prestación ni la prestación por cese de actividad.",
    ],
    faq: [
      { q: "¿Cuánto es el 75 % de la base reguladora?", a: `Tu base de cotización mensual entre ${IT.baseDivisor}, por 0,75. Con una base de ${n(1000)} €, ${n(IT_RATE(IT_EX, 75))} € al día; en un mes de 30 días, ${n(IT_EX_75.totalGross)} €. Un autónomo cobra el 75 % desde el día 21 de baja si es por enfermedad común o accidente no laboral, y desde el día siguiente al de la baja si es por accidente de trabajo o enfermedad profesional.` },
      { q: "¿Cuánto cobra un autónomo de baja?", a: `Depende de su base de cotización y de los días de baja. Con la base mínima de 2026 (${n(IT_MIN_BASE)} €), un mes de baja por enfermedad común son ${n(IT_EX_MIN.totalGross)} € brutos; con ${n(1000)} € de base, ${n(IT_EX.totalGross)} €. Los meses siguientes, al 75 % todos los días, cobra más.` },
      { q: "¿Cuánto es la base reguladora de 1.000 euros?", a: `${n(IT_EX.dailyRegulatoryBase)} € al día (${n(1000)} ÷ ${IT.baseDivisor}). El 60 % son ${n(IT_RATE(IT_EX, 60))} € al día y el 75 %, ${n(IT_RATE(IT_EX, 75))} €.` },
      { q: "¿Qué base de cotización se usa para la baja?", a: "La del mes inmediatamente anterior al mes previo a la baja (una baja en diciembre usa la base de octubre), dividida entre 30. Es la regla del art. 318.h de la Ley General de la Seguridad Social desde el 21 de octubre de 2026." },
      { q: "¿Tengo que seguir pagando la cuota de autónomos estando de baja?", a: `Sí, los primeros ${IT.selfPaidContributionDays} días. Si tienes derecho a la prestación, a partir del día ${IT.selfPaidContributionDays + 1} la paga la mutua o, en su caso, el SEPE (art. 309.2 de la Ley General de la Seguridad Social), y tú sigues de alta.` },
      { q: "¿Necesito tener cotizado un tiempo mínimo?", a: `Para una baja por enfermedad común, ${IT.minContributionDays} días en los ${IT.contributionLookbackYears} años anteriores. Para un accidente, laboral o no, o una enfermedad profesional, ninguno.` },
      { q: "¿La prestación por baja tributa en el IRPF?", a: "Sí, como rendimiento del trabajo (art. 17.2.a.1.ª de la Ley del IRPF). No es un ingreso de tu actividad: no va en tus facturas ni en el modelo 130." },
      { q: "¿Es lo mismo que darse de baja como autónomo?", a: "No. Esta calculadora es para la baja médica. Para cerrar la actividad y darte de baja en Hacienda y en el RETA, mira [cómo darse de baja como autónomo](/baja-autonomo/)." },
    ],
    related: ["cuota-autonomos", "tarifa-plana-autonomos", "calculadora-autonomos", "simulador-irpf"],
    cta: { title: "¿Quieres cotizar por una base más alta?", body: "Subir la base encarece la cuota, pero mejora lo que cobras de baja. Te explicamos cómo elegirla y cuándo cambiarla.", href: "/autonomos/base-de-cotizacion/", label: "Base de cotización de autónomos" },
    updatedAt: "2026-12-08",
  },
  {
    slug: "calculadora-sueldo-neto",
    calculatorId: "salary-net",
    category: "personal",
    title: "Calculadora de sueldo neto",
    h1: "Calculadora de sueldo neto",
    metaTitle: "Calculadora de sueldo neto 2026, de bruto a neto por CCAA",
    metaDescription: "Pasa tu sueldo bruto a neto en 2026 con el IRPF de tu comunidad y las cotizaciones de la Seguridad Social. Gratis, sin registro y con fuentes oficiales.",
    lead: "Introduce tu salario bruto anual y descubre cuánto cobrarás cada mes después de la Seguridad Social y el IRPF.",
    fields: [
      { name: "annualGrossSalary", label: "Salario bruto anual", type: "money", default: 30000 },
      { name: "payments", label: "Número de pagas", type: "select", default: 14, options: [{ value: 14, label: "14 pagas" }, { value: 12, label: "12 pagas (prorrateadas)" }] },
      REGION_FIELD,
      { name: "temporaryContract", label: "Contrato temporal", type: "boolean", default: false },
      CHILDREN_FIELD,
      { name: "age", label: "Edad", type: "number", default: 35, min: 16, max: 100 },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "netPerPayment", label: "Neto por paga", tone: "tuyo", primary: true },
      { path: "netAnnual", label: "Neto anual", tone: "tuyo" },
      { path: "irpfAnnual", label: "IRPF anual estimado", tone: "hacienda" },
      { path: "socialSecurityAnnual", label: "Seguridad Social del trabajador", tone: "ss" },
    ],
    explanation: [
      {
        heading: "Retención mensual frente a impuesto real",
        body: [
          "Tu empresa te retiene cada mes un porcentaje a cuenta del IRPF. La cifra que mostramos es el impuesto anual estimado: si tu retención es menor, la renta te saldrá a pagar; si es mayor, a devolver.",
        ],
      },
    ],
    example: {
      title: "Ejemplo",
      body: ["Con 30.000 € brutos en 14 pagas, el trabajador paga un 6,5 % de Seguridad Social y el IRPF según su comunidad. La calculadora muestra el neto de cada paga ordinaria."],
    },
    methodology: [
      "Cotizaciones del trabajador 2026: contingencias comunes 4,70 %, desempleo 1,55 % (1,60 % temporal), formación 0,10 % y MEI 0,15 %, con la base máxima de 5.101,20 €/mes.",
      "IRPF: arts. 19-20 y 63 LIRPF con escala autonómica.",
    ],
    faq: [{ q: "¿Por qué mi nómina no coincide exactamente?", a: "La retención real usa el algoritmo del art. 85 RIRPF y tu situación comunicada (modelo 145). Además, algunos convenios incluyen pluses o retribuciones en especie." }],
    related: ["simulador-irpf", "coste-trabajador", "calculadora-autonomos"],
    cta: { title: "¿Te planteas hacerte autónomo?", body: "Compara lo que ganarías facturando lo mismo como autónomo.", href: "/calculadora-autonomos/", label: "Calcular como autónomo" },
    updatedAt: UPDATED,
  },
  {
    slug: "autonomo-o-sociedad-limitada",
    calculatorId: "autonomo-vs-sl",
    category: "empresa",
    title: "Autónomo o sociedad limitada",
    h1: "¿Autónomo o sociedad limitada? Compara cuánto te queda",
    metaTitle: "Autónomo o sociedad limitada: calcula cuándo compensa la SL",
    metaDescription: "Compara lo que te queda como autónomo y con una SL: IRPF, Impuesto sobre Sociedades, cuota de autónomo societario, sueldo y dividendos. Con tus cifras.",
    lead: "Indica tu beneficio anual antes de pagarte a ti mismo. Calculamos ambos escenarios y buscamos el sueldo de administrador que más te conviene.",
    fields: [
      { name: "annualProfit", label: "Beneficio anual (ingresos - gastos, sin tu cuota)", type: "money", default: 70000 },
      REGION_FIELD,
      { name: "companyType", label: "Tipo de sociedad", type: "select", default: "micro", options: [
        { value: "micro", label: "Microempresa (facturación < 1 M€)" },
        { value: "new", label: "Nueva creación (15 %)" },
        { value: "small", label: "Reducida dimensión (< 10 M€)" },
        { value: "general", label: "General (25 %)" },
      ] },
      { name: "dividendPayout", label: "Beneficio de la SL que repartes como dividendos", type: "number", default: 100, min: 0, max: 100, suffix: "%" },
      { name: "extraCompanyCosts", label: "Costes extra de la SL al año", type: "money", default: 1500, help: "Gestoría, depósito de cuentas, registro mercantil…" },
      { name: "includeDividendsInRetaBase", label: "Computar los dividendos en mi base de cotización de autónomo societario", type: "boolean", default: true, help: "Art. 308 LGSS: la base del socio con control efectivo suma sueldo y dividendos repartidos. Desmárcalo solo para ver el escenario antiguo, solo con sueldo." },
      CHILDREN_FIELD,
      YEAR_FIELD,
    ],
    highlights: [
      { path: "difference", label: "Diferencia anual a favor de la SL, contando lo que queda en la sociedad (negativo: a favor del autónomo)", tone: "tuyo", primary: true },
      { path: "autonomo.netToOwner", label: "Neto como autónomo", tone: "tuyo" },
      { path: "sociedad.netToOwner", label: "Neto con SL", tone: "tuyo" },
      { path: "sociedad.retainedInCompany", label: "Beneficio que queda en la SL (incluido en la diferencia)", tone: "neutral" },
      { path: "sociedad.adminSalary", label: "Sueldo de administrador óptimo", tone: "neutral" },
      { path: "breakEvenNote", label: "Conclusión", tone: "neutral", format: "text" },
    ],
    explanation: [
      {
        heading: "Por qué a partir de cierto beneficio compensa la sociedad",
        body: [
          "El IRPF es progresivo y llega al 45-54 % en su tramo más alto, según comunidad. Una microempresa paga entre el 17 y el 22 % según ejercicio. Cuando ganas mucho, sacar parte del beneficio como dividendo (19-30 %) o dejarlo en la sociedad reduce la factura total.",
          "Con beneficios moderados, los costes fijos de la SL y la cuota más alta del autónomo societario se comen el ahorro.",
          "Si las cifras salen a favor de la sociedad, los trámites para crearla están en [cómo pasar de autónomo a sociedad limitada](/autonomos/pasar-a-sociedad-limitada/), y lo que pagarás de cuota como administrador, en [autónomo societario](/autonomos/autonomo-societario/).",
        ],
        firmCta: { label: "Constituir una sociedad con Praetoria Abogados", path: PRAETORIA_ALTA_Y_SOCIEDADES },
      },
    ],
    example: {
      title: "Ejemplo",
      body: ["Con 70.000 € de beneficio, la calculadora prueba sueldos de administrador en saltos de 500 € y elige el que maximiza lo que te queda, sumando sueldo neto y dividendos."],
    },
    methodology: [
      "IS: Ley 27/2014 y tipos de la Ley 7/2024 (microempresas 21/22 % en 2025 y 19/21 % en 2026). IRPF del sueldo como rendimiento del trabajo y dividendos en la base del ahorro.",
      "Autónomo societario: base mínima de 1.000 €/mes y deducción genérica del 3 % (art. 305.2 LGSS).",
      "Base de cotización del administrador: sueldo más los dividendos repartidos en el año (art. 308.1.c regla 1.ª LGSS, rendimientos íntegros derivados de la participación en los fondos propios). El beneficio que se queda en la sociedad no computa hasta repartirse; por eso el sueldo óptimo cambia respecto a un cálculo solo con sueldo.",
    ],
    faq: [
      { q: "¿Solo importa el ahorro fiscal?", a: "No. La SL limita tu responsabilidad, pero exige contabilidad, cuentas anuales y separar patrimonio. Revisa también los costes de constitución y la operativa." },
      { q: "¿Puedo pagarme todo como dividendos?", a: "Si eres administrador y tienes el control, debes cotizar como autónomo societario igualmente. Además, Hacienda revisa las operaciones vinculadas socio-sociedad." },
    ],
    related: ["calculadora-autonomos", "calculadora-sueldo-neto", "coste-trabajador"],
    cta: { title: "Decide con un profesional", body: "Analizamos tu caso y te acompañamos en la constitución si compensa.", href: "/servicios/", label: "Ver servicio de planificación" },
    updatedAt: UPDATED,
  },
  {
    slug: "cuanto-facturar-autonomo",
    calculatorId: "required-revenue",
    category: "autonomos",
    title: "Cuánto tiene que facturar un autónomo",
    h1: "Cuánto tienes que facturar para ganar lo que quieres",
    metaTitle: "Cuánto facturar como autónomo para ganar 2.000 € netos",
    metaDescription: "Calcula cuánto facturar para cobrar el neto que quieres tras gastos, cuota, IRPF e IVA. Ejemplos para ganar de 1.000 a 5.000 € al mes.",
    lead: "Empieza por el final: ¿cuánto quieres que te quede al mes? Calculamos la facturación necesaria contando la cuota y el IRPF.",
    fields: [
      { name: "targetNetMonthly", label: "Neto que quieres al mes", type: "money", default: 2000 },
      { name: "annualExpenses", label: "Gastos anuales de tu actividad (sin IVA)", type: "money", default: 3000 },
      REGION_FIELD,
      { name: "flatRate", label: "Tengo tarifa plana", type: "boolean", default: false },
      CHILDREN_FIELD,
      YEAR_FIELD,
    ],
    highlights: [
      { path: "requiredMonthlyRevenue", label: "Factura al mes (sin IVA)", tone: "tuyo", primary: true },
      { path: "requiredAnnualRevenue", label: "Factura al año (sin IVA)", tone: "neutral" },
      { path: "requiredMonthlyRevenueWithVat", label: "Cobrarás al mes con IVA (21 %)", tone: "neutral" },
      { path: "socialSecurityMonthly", label: "Cuota de autónomos", tone: "ss" },
      { path: "irpfAnnual", label: "IRPF del año", tone: "hacienda" },
    ],
    explanation: [
      {
        heading: "La regla rápida y por qué falla",
        body: [
          "Muchos autónomos multiplican su objetivo por 1,4. Funciona con ingresos medios, pero no con ingresos bajos (pesa más la cuota mínima) ni altos (pesa más el IRPF). La calculadora resuelve el cálculo exacto con las tablas del año.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: 2.000 € al mes",
      body: ["Para quedarte con 2.000 € netos al mes con 3.000 € de gastos anuales, necesitas facturar bastante más de 2.000 €: hay que cubrir la cuota, el IRPF y los gastos."],
    },
    methodology: ["Búsqueda numérica (bisección) sobre la misma función que usa la calculadora de autónomos, de forma que ambas den siempre el mismo neto."],
    faq: [{ q: "¿Y si quiero calcular mi tarifa por hora?", a: "Divide la facturación anual entre las horas que realmente puedes facturar. Un autónomo a tiempo completo suele facturar entre 1.100 y 1.400 horas al año, descontando vacaciones, gestión y captación." }],
    related: ["calculadora-autonomos", "cuota-autonomos", "cuanto-reservar-para-hacienda"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "cuanto-reservar-para-hacienda",
    calculatorId: "tax-reserve",
    category: "autonomos",
    title: "Cuánto reservar para Hacienda",
    h1: "Cuánto dinero tienes que guardar para Hacienda",
    metaTitle: "Cuánto dinero reservar para Hacienda si eres autónomo",
    metaDescription: "Calcula cuánto de lo que tienes en la cuenta es tuyo de verdad: IVA pendiente e IRPF que aún no has pagado según lo facturado este año.",
    lead: "Con lo que llevas facturado este año, calculamos cuánto del dinero de tu cuenta es de Hacienda y cuánto puedes gastar con tranquilidad.",
    fields: [
      { name: "monthsElapsed", label: "Meses transcurridos del año", type: "number", default: 10, min: 1, max: 12 },
      { name: "incomeToDate", label: "Facturado este año (sin IVA)", type: "money", default: 30000 },
      { name: "expensesToDate", label: "Gastos deducibles este año (sin IVA)", type: "money", default: 4000 },
      { name: "socialSecurityPaidToDate", label: "Cuotas de autónomos pagadas este año", type: "money", default: 3200 },
      { name: "vatCollectedPending", label: "IVA cobrado aún no declarado", type: "money", default: 1300, help: "El IVA de las facturas del trimestre en curso." },
      { name: "vatPaidPending", label: "IVA soportado aún no declarado", type: "money", default: 200 },
      { name: "withholdingsToDate", label: "Retenciones que te han practicado este año", type: "money", default: 0 },
      { name: "modelo130PaidToDate", label: "Pagado en modelos 130 este año", type: "money", default: 3000 },
      REGION_FIELD,
      YEAR_FIELD,
    ],
    highlights: [
      { path: "totalToReserve", label: "Aparta hoy", tone: "hacienda", primary: true },
      { path: "vatToReserve", label: "IVA pendiente", tone: "hacienda" },
      { path: "irpfToReserve", label: "IRPF pendiente", tone: "hacienda" },
      { path: "projectedAnnualIrpf", label: "IRPF previsto del año", tone: "neutral" },
    ],
    explanation: [
      {
        heading: "El dinero de tu cuenta no es todo tuyo",
        body: [
          "Una parte es IVA que debes ingresar el próximo trimestre y otra es IRPF que todavía no has adelantado. Separarlo en una cuenta aparte es el hábito que más problemas evita a un autónomo.",
          "Para ver qué impuestos entran en esa reserva y cuándo se pagan, consulta [qué impuestos paga un autónomo](/autonomos/impuestos/).",
        ],
      },
    ],
    example: { title: "Ejemplo", body: ["A finales de octubre, con 30.000 € facturados y 3.000 € pagados en modelos 130, la calculadora proyecta el IRPF del año y te dice cuánto falta por cubrir."] },
    methodology: ["Proyección lineal del rendimiento a 12 meses, IRPF calculado con el motor fiscal y prorrateado a los meses transcurridos, menos retenciones y pagos fraccionados."],
    faq: [{ q: "¿Por qué no me dice que reserve el 20 %?", a: "Porque el porcentaje real depende de tus ingresos, tu comunidad y tu familia. Con ingresos bajos puede ser mucho menos; con ingresos altos, más." }],
    related: ["calculadora-autonomos", "modelo-130", "calculadora-iva"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
  },
  {
    slug: "coste-trabajador",
    calculatorId: "employee-cost",
    category: "empresa",
    title: "Coste de contratar a un trabajador",
    h1: "Cuánto cuesta contratar a un trabajador",
    metaTitle: "Coste de un trabajador para la empresa en 2026 (calculadora)",
    metaDescription: "Calcula lo que cuesta un trabajador a la empresa en 2026: salario bruto más contingencias comunes, desempleo, FOGASA, FP, MEI y accidentes. Con ejemplos.",
    lead: "El coste para la empresa es bastante mayor que el bruto. Indica el salario y te mostramos cada cotización.",
    fields: [
      { name: "annualGrossSalary", label: "Salario bruto anual", type: "money", default: 22000 },
      { name: "temporaryContract", label: "Contrato temporal", type: "boolean", default: false },
      { name: "atEpRate", label: "Tipo de AT/EP de tu actividad", type: "number", default: 1.5, min: 0, max: 10, step: 0.05, suffix: "%", help: "Depende del CNAE (tarifa de primas). Oficinas suele ser 1,5 %." },
      YEAR_FIELD,
    ],
    highlights: [
      { path: "totalAnnualCost", label: "Coste total anual", tone: "neutral", primary: true },
      { path: "totalMonthlyCost", label: "Coste mensual (12 meses)", tone: "neutral" },
      { path: "employerSocialSecurity", label: "Seguridad Social a cargo de la empresa", tone: "ss" },
      { path: "employerRate", label: "Tipo total empresarial", tone: "neutral", format: "pct" },
    ],
    explanation: [{ heading: "Qué incluye", body: ["Salario bruto y cotizaciones empresariales obligatorias. No incluye bonificaciones, prevención de riesgos, formación ni costes de selección."] }],
    example: { title: "Ejemplo", body: ["Un salario de 22.000 € brutos con contrato indefinido supone para la empresa algo más de 29.000 € al año."] },
    methodology: ["Tipos empresariales 2026: contingencias comunes 23,60 %, desempleo 5,50 % (6,70 % temporal), FOGASA 0,20 %, FP 0,60 %, MEI 0,75 % y AT/EP según CNAE."],
    faq: [{ q: "¿Me puedo deducir el coste del trabajador?", a: "Sí: salario y cotizaciones son gasto deducible en tu IRPF o en el Impuesto sobre Sociedades. Además, tendrás que presentar el modelo 111 cada trimestre." }],
    related: ["calculadora-sueldo-neto", "autonomo-o-sociedad-limitada"],
    cta: { title: "¿Vas a contratar por primera vez?", body: "Te ayudamos con las altas, las nóminas y el modelo 111.", href: "/servicios/", label: "Ver servicios" },
    updatedAt: UPDATED,
  },
  {
    slug: "calculadora-alquiler",
    calculatorId: "rental-income-tax",
    category: "personal",
    title: "Impuestos por alquilar una vivienda",
    h1: "Cuánto pagas a Hacienda por alquilar tu vivienda",
    metaTitle: "Impuestos por alquilar un piso en 2026, calculadora de IRPF",
    metaDescription: "Calcula el IRPF por alquilar tu vivienda: gastos deducibles, amortización del 3 % y reducción del 50 al 90 % de la Ley de Vivienda. Con ejemplo resuelto.",
    lead: "Indica la renta anual, tus gastos y el valor de la construcción. Te mostramos el rendimiento neto, la reducción y el IRPF extra que te genera.",
    fields: [
      { name: "annualRent", label: "Renta anual cobrada", type: "money", default: 10800 },
      { name: "annualExpenses", label: "Gastos anuales (IBI, comunidad, seguros, intereses, reparaciones)", type: "money", default: 1800 },
      { name: "constructionValue", label: "Valor de la construcción (sin suelo)", type: "money", default: 90000, help: "Consulta el recibo del IBI: valor catastral de la construcción, o el precio de compra prorrateado." },
      { name: "reductionRate", label: "Reducción aplicable", type: "select", default: 50, options: [
        { value: 50, label: "50 % (general, contratos desde 26/05/2023)" },
        { value: 60, label: "60 % (obras de mejora o contrato anterior)" },
        { value: 70, label: "70 % (primer alquiler a joven en zona tensionada)" },
        { value: 90, label: "90 % (rebaja de renta en zona tensionada)" },
        { value: 0, label: "Sin reducción (temporada o no vivienda)" },
      ] },
      { name: "otherWorkGrossIncome", label: "Tu sueldo bruto anual", type: "money", default: 30000 },
      { name: "otherWorkSocialSecurity", label: "Seguridad Social de tu nómina", type: "money", default: 1944 },
      REGION_FIELD,
      YEAR_FIELD,
    ],
    highlights: [
      { path: "additionalIrpf", label: "IRPF extra por el alquiler", tone: "hacienda", primary: true },
      { path: "netRentalIncome", label: "Rendimiento neto", tone: "neutral" },
      { path: "taxableRentalIncome", label: "Rendimiento tras la reducción", tone: "neutral" },
      { path: "netAfterTax", label: "Te queda al año", tone: "tuyo" },
    ],
    explanation: [{ heading: "La amortización es el gasto que más se olvida", body: ["Puedes deducir cada año el 3 % del valor de la construcción aunque no pagues nada por ello. Junto con la reducción por vivienda habitual del inquilino, suele bajar mucho el impuesto."] }],
    example: { title: "Ejemplo", body: ["Un piso alquilado por 900 € al mes con 1.800 € de gastos y 90.000 € de valor de construcción genera un rendimiento neto de 6.300 €, que con la reducción del 50 % tributa solo por 3.150 €."] },
    methodology: ["Arts. 22-23 LIRPF y art. 23.2 modificado por la Ley 12/2023. El IRPF extra se obtiene comparando tu renta con y sin el alquiler."],
    faq: [{ q: "¿Y si es alquiler turístico?", a: "No aplica la reducción y, si prestas servicios propios de hostelería, es actividad económica con IVA. Esta calculadora no cubre ese caso." }],
    related: ["simulador-irpf", "calculadora-sueldo-neto"],
    cta: { title: "¿Tienes varios inmuebles?", body: "Revisamos tu fiscalidad inmobiliaria y tu declaración de la renta.", href: "/servicios/", label: "Ver servicios" },
    updatedAt: UPDATED,
  },
];

/** Las herramientas con `model` viven bajo /modelos/ (p. ej. /modelos/modelo-303/); el resto, en la raíz. */
export function toolPath(slug: string): string {
  const tool = getTool(slug);
  return tool?.model ? `/modelos/${slug}/` : `/${slug}/`;
}

export const ROOT_TOOLS = () => TOOLS.filter((t) => !t.model);

/** Páginas de modelos de Hacienda, en orden de número de modelo. */
export const MODEL_TOOLS = () => TOOLS.filter((t) => t.model).sort((a, b) => Number(a.model) - Number(b.model));

export function getTool(slug: string) {
  return TOOLS.find((t) => t.slug === slug);
}

/** Días que una herramienta se marca como «Nuevo» desde su `addedAt`. */
export const NEW_TOOL_DAYS = 60;

/** ¿Se marca como «Nuevo»? Reloj inyectable: las páginas estáticas lo evalúan al compilar. */
export function isNewTool(tool: ToolDef, now: Date = new Date()): boolean {
  if (!tool.addedAt) return false;
  const added = Date.parse(`${tool.addedAt}T00:00:00Z`);
  if (Number.isNaN(added)) return false;
  const age = now.getTime() - added;
  return age >= 0 && age < NEW_TOOL_DAYS * 86_400_000;
}

/** Valor por defecto del formulario de una herramienta. */
export function defaultValues(tool: ToolDef): Record<string, unknown> {
  return Object.fromEntries(tool.fields.map((f) => [f.name, f.default]));
}
