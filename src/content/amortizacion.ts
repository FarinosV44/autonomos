/**
 * Calculadora pública de amortización y compra de fin de año (/calculadora-amortizacion/). Texto de la página, campos del
 * formulario y su traducción a la entrada del motor (`calculateAmortization`, la misma que usa /app/informes/amortizaciones/
 * y la API REST POST /api/v1/tools/amortization). Las cifras de los textos salen de las tablas y del cálculo del motor;
 * cada regla se contrastó con el BOE el 02/12/2026 (Ley 27/2014 arts. 12, 101 y 103; Reglamento del IRPF arts. 22 y 30; Ley del
 * IVA art. 95). Aquí no se calcula ningún impuesto: solo se prepara la entrada.
 */
import { ASSET_KIND_LABELS, FREE_UNIT_LIMIT_CENTS, FREE_YEAR_LIMIT_CENTS, NORMAL_TABLE, SIMPLIFIED_TABLE, calculateAmortization, type AmortizationInput, type AssetKind } from "@cuadra/tax-engine";
import type { ContentSection, FaqItem, FieldDef } from "./tools";

export const AMORT_PATH = "/calculadora-amortizacion/";
export const AMORT_UPDATED = "2026-12-02";
export const AMORT_CONSULTED = "2026-12-02";

const es = (v: number) => new Intl.NumberFormat("es-ES", { useGrouping: "always", maximumFractionDigits: 2 }).format(v);
const eur = (cents: number) => `${new Intl.NumberFormat("es-ES", { useGrouping: "always", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100)} €`;
const FREE_UNIT = FREE_UNIT_LIMIT_CENTS / 100;
const FREE_YEAR = FREE_YEAR_LIMIT_CENTS / 100;

export const AMORT_PAGE = {
  title: "Calculadora de amortización",
  h1: "Calculadora de amortización: cuánto deduces al comprar un bien en diciembre",
  metaTitle: "Calculadora de amortización de un bien para autónomos",
  metaDescription: "Compras un ordenador, un coche o un mueble: calcula cuánto deduces este año y los siguientes, con la tabla oficial, el prorrateo por días y el ×2.",
  lead: `Un ordenador, un mueble o un vehículo no se deducen enteros: se reparten en años con una tabla oficial de coeficientes, y el primer año solo cuentan los días desde que lo pones en marcha. Indica qué compras y cuándo, y verás año a año cuánto deduces, con las excepciones de los bienes de hasta ${es(FREE_UNIT)} € y del coeficiente ×2.`,
} as const;

/** Tipos de bien de la calculadora (sin «edificio»: exige separar el suelo y no encaja en una compra de fin de año). */
export const AMORT_KINDS: AssetKind[] = ["equipos_informaticos", "mobiliario", "vehiculo", "maquinaria", "herramientas", "instalaciones", "software"];

export interface AmortValues {
  kind: AssetKind;
  /** Fecha de puesta en funcionamiento (aaaa-mm-dd), no la de la factura. */
  inServiceDate: string;
  /** Precio sin IVA, en euros. */
  price: number;
  /** Tipo de IVA de la factura (%). */
  vatRate: number;
  /** Parte del IVA que no puedes deducir (%): forma parte del coste del bien. */
  vatNonDeductiblePercent: number;
  units: number;
  isNew: boolean;
  businessUsePercent: number;
  /** Solo vehículos: uso exclusivo para la actividad (o supuesto del art. 22.4 RIRPF) o uso mixto. */
  vehicleUse: "exclusive" | "mixed";
  mode: "simplificada" | "normal";
  doubleCoefficient: boolean;
  freeDepreciation: boolean;
}

export const AMORT_DEFAULTS: AmortValues = {
  kind: "equipos_informaticos",
  inServiceDate: "2026-12-15",
  price: 1200,
  vatRate: 21,
  vatNonDeductiblePercent: 0,
  units: 1,
  isNew: true,
  businessUsePercent: 100,
  vehicleUse: "exclusive",
  mode: "simplificada",
  doubleCoefficient: false,
  freeDepreciation: true,
};

/** IVA no deducible que se propone al elegir el tipo de bien: 50 % en vehículos (art. 95.tres.2.ª LIVA), 0 % en el resto. */
export const defaultVatNonDeductible = (kind: AssetKind): number => (kind === "vehiculo" ? 50 : 0);

const YEARS_HELP = "Se calcula con los parámetros de 2026; una fecha de 2027 o posterior muestra el cuadro desde ese año.";

/** Campos del formulario que dibuja el componente `Field` (la fecha y el uso del vehículo se dibujan aparte). */
export const AMORT_FIELDS: FieldDef[] = [
  { name: "kind", label: "Qué compras", type: "select", default: AMORT_DEFAULTS.kind, options: AMORT_KINDS.map((k) => ({ value: k, label: ASSET_KIND_LABELS[k] })) },
  { name: "price", label: "Precio sin IVA", type: "money", default: AMORT_DEFAULTS.price, help: "La base imponible de la factura." },
  {
    name: "vatRate",
    label: "Tipo de IVA de la factura",
    type: "select",
    default: AMORT_DEFAULTS.vatRate,
    options: [
      { value: 21, label: "21 %" },
      { value: 10, label: "10 %" },
      { value: 4, label: "4 %" },
      { value: 0, label: "Sin IVA (0 %)" },
    ],
  },
  {
    name: "vatNonDeductiblePercent",
    label: "Parte del IVA que no puedes deducir",
    type: "number",
    default: AMORT_DEFAULTS.vatNonDeductiblePercent,
    min: 0,
    max: 100,
    step: 1,
    suffix: "%",
    help: "El IVA que sí deduces no cuenta como coste del bien; el que no deduces se suma al coste. En un turismo se presume que se deduce el 50 %.",
  },
  { name: "units", label: "Unidades iguales en la factura", type: "number", default: AMORT_DEFAULTS.units, min: 1, max: 100000, step: 1, help: `La libertad de amortización de ${es(FREE_UNIT)} € se mide por unidad.` },
  { name: "isNew", label: "Es un elemento nuevo", type: "boolean", default: AMORT_DEFAULTS.isNew },
  { name: "businessUsePercent", label: "Parte que usas en la actividad", type: "number", default: AMORT_DEFAULTS.businessUsePercent, min: 0, max: 100, step: 1, suffix: "%", help: "Solo cabe una parte si el bien admite un uso separado e independiente (art. 22.3 del Reglamento del IRPF). Un ordenador o un mueble son indivisibles: si los usas también en privado, solo se consideran afectos si ese uso es accesorio y notoriamente irrelevante. Déjalo en 100 % salvo que sea una parte separable, como un local." },
  {
    name: "mode",
    label: "Tu método en el IRPF",
    type: "select",
    default: AMORT_DEFAULTS.mode,
    options: [
      { value: "simplificada", label: "Estimación directa simplificada" },
      { value: "normal", label: "Estimación directa normal" },
    ],
  },
  { name: "freeDepreciation", label: `Aplicar la libertad de amortización si el bien tiene un valor unitario de hasta ${es(FREE_UNIT)} €`, type: "boolean", default: AMORT_DEFAULTS.freeDepreciation },
  { name: "doubleCoefficient", label: "Mi negocio es de reducida dimensión: aplicar el coeficiente ×2 a un elemento nuevo", type: "boolean", default: AMORT_DEFAULTS.doubleCoefficient, help: "Cifra de negocios del año anterior inferior a 10 millones de euros. Confírmalo antes de usarlo: no lo comprobamos." },
];
export const AMORT_YEARS_HELP = YEARS_HELP;

export const AMORT_VEHICLE_USE_OPTIONS = [
  { value: "exclusive", label: "Uso exclusivo para la actividad, o uno de los supuestos del art. 22.4 del Reglamento del IRPF" },
  { value: "mixed", label: "Lo uso también para fines privados" },
] as const;

const ISO = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Valores del formulario → entrada del motor. Lanza un `Error` con un mensaje para el usuario si algo no es válido. */
export function toAmortizationInput(v: AmortValues): AmortizationInput {
  const m = ISO.exec(v.inServiceDate);
  if (!m) throw new Error("Indica la fecha en la que pones el bien en funcionamiento.");
  const year = Number(m[1]);
  if (year < 2025 || year > 2100) throw new Error("Indica una fecha entre 2025 y 2100.");
  if (!Number.isFinite(v.price) || v.price <= 0) throw new Error("Indica un precio mayor que cero.");
  if (v.price > 50_000_000) throw new Error("El precio es demasiado alto para esta calculadora.");
  const baseCents = Math.round(v.price * 100);
  const vatCents = Math.round((baseCents * v.vatRate) / 100);
  const nonDeductibleVatCents = Math.round((vatCents * Math.min(100, Math.max(0, v.vatNonDeductiblePercent))) / 100);
  const units = Math.max(1, Math.round(v.units));
  const vehicle = v.kind === "vehiculo";
  const businessUsePercent = vehicle ? (v.vehicleUse === "exclusive" ? 100 : 0) : Math.min(100, Math.max(0, v.businessUsePercent));
  return {
    fiscalYear: year >= 2026 ? 2026 : 2025,
    mode: v.mode,
    assets: [
      {
        id: "compra",
        name: ASSET_KIND_LABELS[v.kind],
        kind: v.kind,
        inServiceDate: v.inServiceDate,
        baseCents,
        nonDeductibleVatCents,
        units,
        isNew: v.isNew,
        businessUsePercent,
        freeDepreciation: v.freeDepreciation,
        doubleCoefficient: v.doubleCoefficient && v.isNew,
      },
    ],
  };
}

/** Ejemplo del texto: el mismo ordenador de 1.200 € (sin IVA) puesto en marcha el 15 de diciembre o el 2 de enero, calculado con el motor. */
function scheduleOf(inServiceDate: string, extra: Partial<AmortValues> = {}) {
  const input = toAmortizationInput({ ...AMORT_DEFAULTS, inServiceDate, ...extra });
  return calculateAmortization(input).result.assets[0]!.schedule;
}
const DEC = scheduleOf("2026-12-15");
const JAN = scheduleOf("2027-01-02");
const DOUBLE = scheduleOf("2026-12-15", { doubleCoefficient: true });
const DEC_FIRST = DEC[0]!;
const JAN_FIRST = JAN[0]!;
const DOUBLE_FIRST = DOUBLE[0]!;
export const AMORT_EXAMPLE = { DEC, JAN, DOUBLE };

const PC = SIMPLIFIED_TABLE.equipos_informaticos;

export const AMORT_SECTIONS: ContentSection[] = [
  {
    heading: "Qué deduces de verdad cuando compras un bien",
    body: [
      "Un bien que usarás varios años (un ordenador, un mueble, un vehículo, una máquina) es inmovilizado. Su coste no se deduce de golpe: se reparte en los años de su vida útil con la amortización, y cada año solo se resta del beneficio la parte que toca. En estimación directa simplificada el reparto sigue la tabla oficial de amortización simplificada; en estimación directa normal, la tabla del Impuesto sobre Sociedades, a la que remite el art. 28 de la Ley del IRPF.",
      "Hay dos formas de que la deducción sea más rápida: la libertad de amortización para los elementos nuevos de poco valor y el coeficiente multiplicado por dos para los negocios de reducida dimensión. Las dos están más abajo, y la calculadora las aplica solo cuando cumples sus condiciones.",
      "Desgravar no es recuperar el precio. Amortizar un bien reduce tu beneficio, y lo que ahorras es el porcentaje de IRPF que pagas por ese beneficio. Con la [calculadora de neto de autónomo](/calculadora-autonomos/) puedes ver cuánto pesa tu último tramo.",
    ],
  },
  {
    heading: "Coeficientes máximos de amortización por tipo de bien",
    body: ["Son los que usa la calculadora. Puedes amortizar con un coeficiente menor, nunca mayor (salvo el ×2 de los elementos nuevos de empresas de reducida dimensión)."],
    table: {
      caption: "Coeficiente lineal máximo y período máximo según el método de estimación",
      head: ["Tipo de bien", "Directa simplificada", "Directa normal"],
      rows: AMORT_KINDS.map((k) => {
        const s = SIMPLIFIED_TABLE[k];
        const n = NORMAL_TABLE[k];
        return [ASSET_KIND_LABELS[k], `${es(s.maxPercent)} % (hasta ${s.maxYears} años)`, `${es(n.maxPercent)} % (hasta ${n.maxYears} años)`];
      }),
      dataset: { name: "Coeficientes máximos de amortización por tipo de bien", description: "Coeficiente lineal máximo y período máximo de amortización de la tabla simplificada del IRPF y de la tabla del Impuesto sobre Sociedades." },
    },
  },
  {
    heading: `Libertad de amortización: elementos nuevos de hasta ${es(FREE_UNIT)} €`,
    body: [
      `Los elementos nuevos del inmovilizado material cuyo valor unitario no exceda de ${es(FREE_UNIT)} € se pueden deducir enteros en el año en que se ponen en funcionamiento, hasta ${es(FREE_YEAR)} € al año (art. 12.3.e de la Ley del Impuesto sobre Sociedades, aplicable a tu actividad por el art. 28 de la Ley del IRPF). Vale en las dos modalidades de estimación directa, normal y simplificada, como recoge el manual de Renta de la Agencia Tributaria. Una silla de ${es(280)} € o veinte teclados de ${es(250)} € entran; un monitor de ${es(320)} €, no.`,
      "El valor que cuenta es el coste por unidad, sin el IVA que deduces. Un programa informático es inmovilizado intangible y queda fuera de esta regla. Si renuncias a ella o el bien no cumple, se amortiza con la tabla.",
    ],
  },
  {
    heading: "El coeficiente ×2 de los negocios de reducida dimensión",
    body: [
      "Si la cifra de negocios del año anterior fue inferior a 10 millones de euros, los elementos nuevos del inmovilizado material pueden amortizarse con el doble del coeficiente máximo de la tabla (arts. 101 y 103 de la Ley del Impuesto sobre Sociedades; en estimación directa simplificada, por la regla 1.ª del art. 30 del Reglamento del IRPF). Para un autónomo pequeño la condición suele cumplirse, pero la confirmas tú: la calculadora no la comprueba.",
    ],
  },
  {
    heading: "Comprar en diciembre: lo que cuenta el primer año",
    body: [
      "El primer año solo se amortizan los días desde que el bien entra en funcionamiento hasta el 31 de diciembre, sobre los días del año. La fecha que importa es la de puesta en marcha, no la de la factura ni la del pago: un bien pagado en diciembre y recibido en enero empieza a amortizar en enero. Cómo se decide en qué año cuenta un gasto lo explicamos en [gastos que puedes adelantar antes del 31 de diciembre](/blog/gastos-antes-fin-de-ano-autonomos/).",
      `Ejemplo calculado con el motor: un ordenador de ${eur(120000)} sin IVA, en estimación directa simplificada (${es(PC.maxPercent)} % máximo). Puesto en marcha el 15 de diciembre de 2026, deduces ${eur(DEC_FIRST.deductibleCents)} en 2026 (${DEC_FIRST.days} de ${DEC_FIRST.daysInYear} días) y ${eur(DEC[1]!.deductibleCents)} en 2027. Si empieza el 2 de enero de 2027, en 2026 no deduces nada y en 2027 deduces ${eur(JAN_FIRST.deductibleCents)}. Con el coeficiente ×2, el 15 de diciembre da ${eur(DOUBLE_FIRST.deductibleCents)} en 2026. Adelantar una compra a diciembre apenas mueve el primer año; lo que pesa es si el bien entra en la libertad de ${es(FREE_UNIT)} € o en el ×2.`,
      "Y recuerda lo de siempre: compra solo lo que necesitas. Un gasto que no ibas a hacer te cuesta su precio entero y solo reduce el impuesto en una parte. La [lista de cierre del año](/cierre-de-ano-autonomos/) y la entrada sobre el [cierre del año fiscal](/blog/cierre-ano-fiscal-autonomos/) recogen el resto de decisiones de diciembre.",
    ],
  },
  {
    heading: "Vehículos: qué es deducible y qué no",
    body: [
      "En el IRPF, un turismo (también una moto o un ciclomotor) solo es un elemento afecto a la actividad, y por tanto amortizable, si lo usas exclusivamente para ella. Si lo usas también para fines privados, no se entiende afecto, y el uso privado «accesorio» de los días y horas inhábiles no vale para los turismos, salvo en estos supuestos: vehículos mixtos de transporte de mercancías, transporte de viajeros con contraprestación, enseñanza de conductores o pilotos, desplazamientos profesionales de representantes o agentes comerciales, y los cedidos en uso con habitualidad y onerosidad (art. 22.4 del Reglamento del IRPF). Por eso la calculadora solo te deja elegir entre uso exclusivo (100 %) y uso mixto (0 %): no hay un porcentaje intermedio en el IRPF.",
      "En el IVA la regla es distinta: las cuotas de un turismo se presumen afectas a la actividad en un 50 %, salvo que acredites otro grado de utilización o seas de los supuestos con presunción del 100 % (art. 95.tres.2.ª de la Ley del IVA). Por eso, al elegir «vehículo», la parte del IVA que no deduces se propone en el 50 %. Esa parte forma parte del coste que amortizas. Ajusta el porcentaje si estás en un supuesto del 100 %.",
      "La calculadora no decide por ti si tu vehículo cumple: es un hecho que tienes que poder probar. Los gastos de uso del vehículo (combustible, seguro, reparaciones) siguen sus propias reglas.",
    ],
  },
  {
    heading: "Qué no incluye",
    body: [
      "No amortiza terrenos, no calcula amortización degresiva ni por plan especial, no trata los bienes en arrendamiento financiero y no regulariza el IVA de los bienes de inversión (a efectos del IVA son bienes de inversión los que superan 3.005,06 € de base; sus cuotas van a otras casillas del modelo 303). Los equipos electrónicos que no son ordenadores (móviles, impresoras) se asimilan a equipos informáticos sin una confirmación oficial expresa.",
      "El cuadro parte del coste completo y supone que amortizas siempre con el mismo coeficiente. Es una estimación orientativa, no asesoramiento: el criterio puede requerir revisión profesional. Tus datos se calculan en tu navegador y no se envían a ningún servidor.",
    ],
  },
];

export const AMORT_FAQ: FaqItem[] = [
  {
    q: "Compro un ordenador en diciembre: ¿lo deduzco entero este año?",
    a: `No, salvo que cada unidad cueste ${es(FREE_UNIT)} € o menos y sea nueva. Lo normal es amortizarlo con la tabla: en estimación directa simplificada, hasta el ${es(PC.maxPercent)} % anual, y en 2026 solo cuentan los días desde que lo pones en marcha. Si tu negocio es de reducida dimensión, puedes aplicar el doble del coeficiente a un elemento nuevo.`,
  },
  {
    q: "¿Y si lo pago en diciembre pero me llega en enero?",
    a: "Empieza a amortizar en enero. Cuenta la fecha de puesta en funcionamiento, no la del pago ni la de la factura. Solo si aplicas el criterio de cobros y pagos hay excepciones para otros gastos; para un bien del inmovilizado manda la amortización.",
  },
  {
    q: "¿Puedo deducir un coche como autónomo?",
    a: "En el IRPF, solo si lo usas exclusivamente para la actividad o estás en uno de los supuestos del art. 22.4 del Reglamento del IRPF (transporte de mercancías o de viajeros, enseñanza de conductores, representantes comerciales, cesión de uso habitual y onerosa). En el IVA se presume un 50 % de afectación salvo prueba en contrario o supuesto del 100 %. Tienes que poder probarlo.",
  },
  {
    q: "¿Cuánto me ahorro en impuestos con una compra?",
    a: "Depende de tu tipo de IRPF: ahorras ese porcentaje de lo que deduces. La calculadora te dice cuánto deduces cada año, no cuánto ahorras, porque tu tipo depende de todo tu año. Puedes estimarlo con la [calculadora de neto de autónomo](/calculadora-autonomos/).",
  },
  {
    q: "¿Qué pasa con el IVA de la compra?",
    a: "El IVA soportado de un bien de inversión se deduce, por regla general, en el 303 del trimestre en que recibes la factura, en la medida en que uses el bien en la actividad. Esta calculadora solo usa el IVA que no deduces para sumarlo al coste del bien.",
  },
  {
    q: "¿Puedo usar esta calculadora desde mi IA o mi programa?",
    a: "Sí. El mismo cálculo está en la API REST (POST /api/v1/tools/amortization) y en el servidor MCP como calculate_amortization, con el mismo resultado, el desglose, las fuentes y la versión del motor.",
  },
];

export const AMORT_SOURCES = [
  { title: "Ley 27/2014, del Impuesto sobre Sociedades (arts. 12.1.a y 12.3.e, 101 y 103)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328" },
  { title: "Ley 35/2006, del IRPF (art. 28: el rendimiento neto sigue las normas del Impuesto sobre Sociedades)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764" },
  { title: "Real Decreto 439/2007, Reglamento del IRPF (arts. 22 y 30)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820" },
  { title: "Orden de 27 de marzo de 1998, tabla de amortización simplificada (BOE núm. 75, de 28/03/1998)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-1998-7200" },
  { title: "Agencia Tributaria: tabla de amortización simplificada", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/folleto-actividades-economicas/3-impuesto-sobre-renta-personas-fisicas/3_5-estimacion-directa-simplificada/3_5_4-tabla-amortizacion-simplificada.html" },
  { title: "Ley 37/1992, del IVA (art. 95: limitaciones del derecho a deducir y presunción del 50 % en turismos)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740" },
  { title: "Agencia Tributaria: manual de Renta 2025, supuestos de libertad de amortización en estimación directa normal o simplificada", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c07-rendimientos-actividades-economicas-estimacion-directa/fase-1-determinacion-rendimiento-neto/amortizaciones-dotaciones-ejercicio-fiscalmente-deducibles/supuestos-libertad-amortizacion.html" },
];

export const AMORT_LINKS = [
  { href: "/blog/gastos-antes-fin-de-ano-autonomos/", label: "Gastos que puedes adelantar antes del 31 de diciembre" },
  { href: "/blog/cierre-ano-fiscal-autonomos/", label: "Cierre del año fiscal para autónomos" },
  { href: "/cierre-de-ano-autonomos/", label: "Lista de cierre del año, marcable" },
  { href: "/gastos-deducibles-autonomos/", label: "Gastos deducibles de un autónomo" },
  { href: "/glosario/estimacion-directa-simplificada/", label: "Estimación directa simplificada" },
  { href: "/calculadora-autonomos/", label: "Calculadora de neto de autónomo" },
];

