/**
 * Catálogo de herramientas públicas. Cada herramienta = una URL indexable + una calculadora
 * del motor fiscal (`calculatorId`) + contenido editorial propio. Ninguna herramienta existe
 * sin cálculo real detrás.
 */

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
  format?: "eur" | "pct" | "text" | "date";
  primary?: boolean;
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
  /** Texto que interpreta el resultado (con {{ruta}} para insertar cifras). */
  explanation: Array<{ heading: string; body: string[] }>;
  example: { title: string; body: string[] };
  methodology: string[];
  faq: Array<{ q: string; a: string }>;
  related: string[];
  cta: { title: string; body: string; href: string; label: string };
  updatedAt: string;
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
          "Nada grave: puedes cambiar de base hasta seis veces al año desde Importass. Cuando la AEAT comunique tus rendimientos reales, la Seguridad Social regularizará la diferencia, a tu favor o en contra.",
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
    related: ["calculadora-autonomos", "cuanto-facturar-autonomo", "autonomo-o-sociedad-limitada"],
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
    calculatorId: "modelo-303",
    category: "autonomos",
    title: "Calculadora de IVA trimestral",
    h1: "Calculadora de IVA trimestral (modelo 303)",
    metaTitle: "Calculadora IVA trimestral: simulador del modelo 303",
    metaDescription:
      "Calcula el IVA que tienes que pagar este trimestre: IVA repercutido por tipos, IVA soportado deducible, compensaciones y plazo. Simulador del modelo 303 gratis.",
    lead: "Añade las bases imponibles de tus facturas emitidas y de tus gastos con IVA. Te decimos si el 303 sale a ingresar, a compensar o a devolver.",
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
        heading: "El IVA no es un coste, pero tampoco es tuyo",
        body: [
          "Cuando facturas 1.000 € + 21 % de IVA, cobras 1.210 €, pero 210 € son de Hacienda. A cambio, puedes restar el IVA que pagas en tus gastos de la actividad. El 303 es esa resta.",
          "Si en un trimestre gastas más de lo que facturas, el resultado sale negativo y se compensa en los siguientes. Solo en el último trimestre del año puedes pedir que te lo devuelvan.",
        ],
      },
    ],
    example: {
      title: "Ejemplo: consultor en el primer trimestre",
      body: [
        "Javier factura 9.000 € de base en el 1T (1.890 € de IVA) y compra un software y material por 1.500 € de base (315 € de IVA). Su 303 sale a ingresar 1.575 €, con plazo hasta el 20 de abril.",
      ],
    },
    methodology: [
      "Arts. 90-92 y 99 LIVA. Tipos: 21 %, 10 % y 4 %. Plazos: art. 71 del Reglamento del IVA (días 1-20 del mes siguiente; 4T hasta el 30 de enero).",
      "El calendario traslada el vencimiento al siguiente día hábil si cae en sábado, domingo o festivo nacional.",
    ],
    faq: [
      { q: "¿Qué pasa si no presento el 303 a tiempo?", a: "Si lo presentas tarde sin requerimiento, pagas un recargo del 1 % más un 1 % adicional por cada mes completo de retraso (hasta el 15 %, y después intereses). Con requerimiento de Hacienda, puede haber sanción." },
      { q: "¿Tengo que presentarlo aunque no haya facturado?", a: "Sí, si estás dado de alta en IVA. Se presenta sin actividad (resultado cero)." },
      { q: "¿Puedo deducir el IVA de la gasolina o el móvil?", a: "Solo la parte afecta a la actividad. Para vehículos, Hacienda presume un 50 % de afectación salvo excepciones." },
    ],
    related: ["modelo-130", "calculadora-autonomos", "calendario-fiscal"],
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
      YEAR_FIELD,
    ],
    highlights: [
      { path: "amountToPay", label: "A ingresar este trimestre", tone: "hacienda", primary: true },
      { path: "boxes.03", label: "Rendimiento neto acumulado (casilla 03)", tone: "neutral" },
      { path: "boxes.04", label: "20 % del rendimiento (casilla 04)", tone: "neutral" },
      { path: "dueDate", label: "Último día para presentar", tone: "neutral", format: "date" },
    ],
    explanation: [
      {
        heading: "Por qué se usan datos acumulados",
        body: [
          "El 130 no mira solo el trimestre: calcula el 20 % de todo lo ganado desde enero y resta lo que ya adelantaste. Así, si un trimestre va peor, el siguiente pagarás menos o nada.",
          "Si más del 70 % de tus ingresos del año anterior tuvieron retención (típico de profesionales que facturan a empresas), no estás obligado a presentar el 130.",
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
    ],
    faq: [
      { q: "¿Qué pasa si el resultado es negativo?", a: "Se presenta con resultado cero y el importe negativo puede restarse en los trimestres siguientes del mismo año (casilla 15)." },
      { q: "¿Cambia el 130 en 2027?", a: "El RDL 43/2026 prevé reducir el porcentaje al 19 % para quienes facturaron menos de 250.000 € y crear un método opcional de tipo medio. Está pendiente de convalidación: lo aplicaremos cuando sea definitivo." },
    ],
    related: ["calculadora-iva", "calculadora-autonomos", "calendario-fiscal"],
    cta: CTA_DIGITAL,
    updatedAt: UPDATED,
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
        ],
      },
    ],
    example: {
      title: "Ejemplo",
      body: ["Con 70.000 € de beneficio, la calculadora prueba sueldos de administrador en saltos de 500 € y elige el que maximiza lo que te queda, sumando sueldo neto y dividendos."],
    },
    methodology: [
      "IS: Ley 27/2014 y tipos de la Ley 7/2024 (microempresas 21/22 % en 2025 y 19/21 % en 2026). IRPF del sueldo como rendimiento del trabajo y dividendos en la base del ahorro.",
      "Autónomo societario: base mínima de 1.000 €/mes y deducción genérica del 3 % (art. 305.2 LGSS).",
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

/** Herramientas que viven bajo otra sección (p. ej. /modelos/). */
const PATH_OVERRIDES: Record<string, string> = { "modelo-130": "/modelos/modelo-130/" };

export function toolPath(slug: string): string {
  return PATH_OVERRIDES[slug] ?? `/${slug}/`;
}

export const ROOT_TOOLS = () => TOOLS.filter((t) => !PATH_OVERRIDES[t.slug]);

export function getTool(slug: string) {
  return TOOLS.find((t) => t.slug === slug);
}

/** Valor por defecto del formulario de una herramienta. */
export function defaultValues(tool: ToolDef): Record<string, unknown> {
  return Object.fromEntries(tool.fields.map((f) => [f.name, f.default]));
}
