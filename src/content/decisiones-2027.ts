/**
 * Asistente de decisiones 2027 (F4). Texto de la página pública y campos del formulario, compartidos con la
 * versión privada de /app/decisiones/. Las cifras y fechas salen de `RDL_43_2026` (motor); cada regla se leyó
 * en el texto del BOE-A-2026-24701 el 01/12/2026. Lo que el texto no fija queda «pendiente de confirmar».
 */
import { RDL_43_2026 } from "@cuadra/tax-engine";
import type { ContentSection, FieldDef, FaqItem } from "./tools";

export const DECISIONES_PATH = "/decisiones-autonomo-2027/";
export const DECISIONES_UPDATED = "2026-12-01";
export const DECISIONES_CONSULTED = "2026-12-01";

const n = (v: number) => new Intl.NumberFormat("es-ES", { useGrouping: "always" }).format(v);
const R = RDL_43_2026;

export const DECISIONES_PAGE = {
  title: "Decisiones fiscales de 2027 para autónomos",
  h1: "Decisiones fiscales de 2027: ¿IVA anual, pago fraccionado al 19 %, módulos o SL?",
  metaTitle: "Autónomos 2027: IVA anual y pago fraccionado al 19 %",
  metaDescription: "Compara con tus cifras el IVA anual (hasta 85.000 €), el pago fraccionado del IRPF, módulos o directa y SL según el RDL 43/2026. Con plazos y fuentes.",
  lead: `El Real Decreto-ley 43/2026, de 24 de noviembre, abre en 2027 decisiones con plazo: un régimen de declaración anual del IVA para quien opera hasta ${n(R.iva.volumeLimit)} €, un pago fraccionado del IRPF más bajo, la exención y el método de cuota. Indica tus cifras y te decimos qué te sale mejor en cada una, con los números, los plazos y lo que aún no está confirmado.`,
} as const;

export const DECISIONES_SECTIONS: ContentSection[] = [
  {
    heading: "Estado del Real Decreto-ley 43/2026: pendiente de convalidación",
    body: [
      "El Real Decreto-ley 43/2026 se publicó en el BOE el 25 de noviembre de 2026 y entró en vigor el día siguiente. Un real decreto-ley debe ser convalidado por el Congreso de los Diputados en los treinta días siguientes a su promulgación (art. 86 de la Constitución) y, si no se convalida, queda derogado.",
      "A 1 de diciembre de 2026 no hemos podido confirmar el resultado de la votación. Hasta entonces, trata las reglas de 2027 como previstas, no definitivas. Esta página lo actualiza cuando se confirme.",
    ],
  },
  {
    heading: "Qué cambia en 2027 y desde cuándo (texto del BOE)",
    body: ["Resumen de las medidas que usa el asistente, con el artículo de cada una:"],
    table: {
      caption: "Medidas del Real Decreto-ley 43/2026 que afectan a las decisiones de un autónomo",
      head: ["Medida", "Qué dice el texto", "Cuándo se decide"],
      rows: [
        [
          "IVA: declaración anual (arts. 163 novovicies a 163 duotricies de la Ley del IVA)",
          `Pueden acogerse empresarios y profesionales cuyo volumen de operaciones del año anterior no supere ${n(R.iva.volumeLimit)} €. El periodo de liquidación es el año natural, con tres pagos a cuenta de una cuarta parte de la cuota del año anterior, domiciliados el 20 de abril, julio y octubre. Quedan fuera, entre otros, quienes estén en el régimen simplificado o con periodo de liquidación mensual, y quienes estén en el criterio de caja (con una vía transitoria para salir de él en marzo de 2027).`,
          "Opción en marzo de 2027 con efectos en 2027 (disposición transitoria 7.ª del Reglamento del IVA); después, en diciembre. La renuncia vale tres años como mínimo.",
        ],
        [
          "IRPF: pago fraccionado del 19 % (art. 101.11 de la Ley del IRPF)",
          `El pago fraccionado en estimación directa baja del 20 % al ${R.irpf.reducedRate} % si la cifra de negocios del último período cuyo plazo de declaración haya terminado antes del primer pago fraccionado del año (2025 para los pagos de 2027, que empiezan en abril) es inferior a ${n(R.irpf.reducedRateTurnoverLimit)} €. No se aplica a actividades agrícolas, ganaderas, forestales ni pesqueras.`,
          "Desde el 1 de enero de 2027, sin trámite.",
        ],
        [
          "IRPF: exención de pagos fraccionados (art. 109.2 del Reglamento del IRPF)",
          `No hay que hacer pagos fraccionados si la cifra de negocios de ese ejercicio de referencia (2025 en 2027) es inferior a ${n(R.irpf.exemptionTurnoverLimit)} € y la cuota diferencial de ese ejercicio fue negativa y, en valor absoluto, igual o superior a los pagos fraccionados hechos. Los profesionales con al menos el 70 % de sus ingresos con retención también están exentos.`,
          "Desde el 1 de enero de 2027, sin trámite.",
        ],
        [
          "IRPF: método de cuota (art. 110.5 del Reglamento del IRPF)",
          `Con cifra de negocios inferior a ${n(R.irpf.quotaMethodTurnoverLimit)} € y una renta a devolver tras haber hecho pagos fraccionados, puedes optar por cuatro pagos del ${R.irpf.quotaMethodShare} % del resultado de multiplicar el rendimiento neto del ejercicio de referencia (2025 en 2027) por el tipo medio de gravamen. La AEAT publica el importe y lo cobra por domiciliación.`,
          "Opción en marzo de 2027 para los pagos de 2027 (disposición transitoria 22.ª del Reglamento del IRPF); después, en diciembre.",
        ],
        [
          "IRPF 2026: gastos de difícil justificación (disposición adicional 67.ª de la Ley del IRPF)",
          "En 2026 el porcentaje de provisiones y gastos de difícil justificación de la estimación directa simplificada sube cinco puntos, con un máximo de 3.000 € al año. Solo vale para 2026.",
          "Se aplica en la renta de 2026 y en el pago fraccionado del cuarto trimestre.",
        ],
        [
          "Módulos: renuncia y límites (disposición transitoria única y disposición transitoria 32.ª de la Ley del IRPF)",
          `Plazo para renunciar o revocar la renuncia a la estimación objetiva y a los regímenes simplificado y agrícola del IVA para 2027, del 26 de noviembre al 31 de diciembre de 2026. Los límites de la estimación objetiva (${n(R.modulos.limits.revenue)} € de ingresos, ${n(R.modulos.limits.revenueToBusinesses)} € a empresarios y ${n(R.modulos.limits.purchases)} € de compras) se prorrogan para 2026 y 2027.`,
          "Hasta el 31 de diciembre de 2026.",
        ],
      ],
    },
  },
  {
    heading: "Qué compara el asistente",
    body: ["Cuatro decisiones, cada una con la recomendación, las cifras en que se apoya, sus plazos y lo que no se ha podido confirmar:"],
    bullets: [
      "IVA: declaración anual o trimestral. Compara los tres pagos a cuenta con lo que pagarías trimestre a trimestre y el saldo de enero.",
      "IRPF: pagos fraccionados de 2027. Compara el 19 %, la exención y el método de cuota. No cambia lo que pagas al año de IRPF: cambia lo que adelantas.",
      "Módulos o directa simplificada. Necesita el rendimiento neto que te sale por módulos (de tu último modelo 131 o de tu declaración): no lo inventamos.",
      "Autónomo o sociedad limitada. Usa la misma comparativa de la calculadora de autónomo o SL, con el beneficio previsto de 2027.",
    ],
  },
  {
    heading: "Qué no hace",
    body: [
      "Son estimaciones para decidir, no asesoramiento. Usa los parámetros de 2026 (escalas, cuota del RETA, Impuesto sobre Sociedades) para estimar 2027, que aún no están publicados, salvo los gastos de difícil justificación, que en 2027 vuelven al 5 % con tope de 2.000 €. No incluye la minoración por rendimientos bajos del modelo 130, la prorrata del IVA ni el IVA de módulos.",
      "Tus datos se calculan en tu navegador y no se envían a ningún servidor. Con tu cuenta, la versión privada rellena el formulario con las cifras de tu libro de facturas.",
    ],
  },
];

export const DECISIONES_FAQ: FaqItem[] = [
  {
    q: "¿Puedo acogerme al régimen anual del IVA si facturo menos de 85.000 euros?",
    a: "Sí, si eres empresario o profesional persona física (o una entidad en atribución de rentas cuyos socios son personas físicas), tu volumen de operaciones del año anterior no supera 85.000 € y no tienes periodo de liquidación mensual y no estás en el régimen simplificado ni en el de criterio de caja (de ambos puedes salir al optar). Con recargo de equivalencia, el texto no lo aclara: consúltalo. La opción de 2027 se ejerce en marzo de 2027.",
  },
  {
    q: "¿El pago fraccionado del 19 % tengo que pedirlo?",
    a: "No: es el nuevo porcentaje del modelo 130 en estimación directa para quien tenga una cifra de negocios inferior a 250.000 € en el ejercicio de referencia: el último cuyo plazo de declaración haya terminado antes del primer pago del año, es decir, 2025 para los pagos de 2027. Lo que sí hay que pedir, en marzo de 2027, es el método de cuota.",
  },
  {
    q: "¿Ahorro impuestos con el 19 % o con el método de cuota?",
    a: "No: el IRPF del año es el mismo, porque los pagos fraccionados son adelantos y la declaración de la renta los regulariza. Lo que cambia es cuánto adelantas durante el año.",
  },
  {
    q: "¿Qué pasa si el Real Decreto-ley no se convalida?",
    a: "Si el Congreso no lo convalida, el real decreto-ley queda derogado y las reglas de 2027 dejarían de aplicarse. Eso no permite esperar a la convalidación para todo: la revocación de una renuncia anterior y la renuncia expresa con el modelo 036 para 2027 se presentan como tarde el 31 de diciembre de 2026, tanto en el plazo ordinario de diciembre (art. 33.1.a y 33.3 del Reglamento del IRPF y art. 33.2 del Reglamento del IVA) como en el del real decreto-ley (disposición transitoria única). Si quieres revocar, decide antes de esa fecha con la información disponible. Para renunciar queda además la vía tácita: presentar en plazo el pago fraccionado del primer trimestre de 2027 por estimación directa (art. 33.1.b del Reglamento del IRPF) y el 303 de ese trimestre en el régimen general (art. 33.2 del Reglamento del IVA). La renuncia dura al menos tres años y, si el real decreto-ley cae, volverían los límites de módulos de 150.000 y 75.000 € (art. 31.1.3.ª de la Ley del IRPF).",
  },
  {
    q: "¿Cuándo hay que decidir si renuncio a módulos?",
    a: "Según la disposición transitoria única del Real Decreto-ley 43/2026, el plazo para renunciar o revocar la renuncia a la estimación objetiva para 2027 termina el 31 de diciembre de 2026. Es el plazo más corto de todos y es el único para revocar una renuncia. La renuncia también puede hacerse de forma tácita, presentando en plazo el pago fraccionado del primer trimestre de 2027 por estimación directa (art. 33.1.b del Reglamento del IRPF) y el 303 de ese trimestre en el régimen general (art. 33.2 del Reglamento del IVA).",
  },
];

export const DECISIONES_SOURCES = [
  { title: "Real Decreto-ley 43/2026, de 24 de noviembre (BOE núm. 293, de 25/11/2026)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2026-24701" },
  { title: "Ley 35/2006, del Impuesto sobre la Renta de las Personas Físicas (arts. 31, 79 y 101, disposición adicional 67.ª y transitoria 32.ª)", url: "https://www.boe.es/eli/es/l/2006/11/28/35/con" },
  { title: "Real Decreto 439/2007, Reglamento del IRPF (arts. 33, 109 y 110)", url: "https://www.boe.es/eli/es/rd/2007/03/30/439/con" },
  { title: "Real Decreto 1624/1992, Reglamento del IVA (art. 33.2: renuncia al régimen simplificado y su revocación)", url: "https://www.boe.es/eli/es/rd/1992/12/29/1624/con" },
  { title: "Ley 37/1992, del IVA (arts. 163 novovicies y siguientes)", url: "https://www.boe.es/eli/es/l/1992/12/28/37/con" },
  { title: "Constitución Española, art. 86 (decretos-leyes)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-1978-31229" },
];

export const DECISIONES_LINKS = [
  { href: "/modelos/modelo-130/", label: "Modelo 130: pago fraccionado del IRPF" },
  { href: "/modelos/modelo-303/", label: "Modelo 303: IVA trimestral" },
  { href: "/modelos/modelo-131/", label: "Modelo 131: pago fraccionado en módulos" },
  { href: "/autonomo-o-sociedad-limitada/", label: "Autónomo o sociedad limitada" },
  { href: "/renta-autonomo/", label: "La renta del autónomo" },
  { href: "/calendario-fiscal/", label: "Calendario fiscal" },
];

const YEAR_NOTE = "Datos de 2026, el último ejercicio completo.";

/** Campos del formulario (el mismo en la web pública y en la versión privada). */
export const DECISION_FIELDS: FieldDef[] = [
  { name: "annualRevenue", label: "Ingresos de 2026 (sin IVA)", type: "money", default: 60000, help: YEAR_NOTE },
  { name: "annualExpenses", label: "Gastos deducibles de 2026 (sin IVA y sin la cuota de autónomos)", type: "money", default: 10000 },
  { name: "expectedGrowthPercent", label: "Variación esperada en 2027", type: "number", default: 0, min: -90, max: 500, suffix: "%", help: "Se aplica a ingresos, gastos e IVA. 0 = igual que 2026." },
  {
    name: "region",
    label: "Comunidad autónoma",
    type: "select",
    default: "madrid",
    options: [
      { value: "madrid", label: "Comunidad de Madrid" },
      { value: "cataluna", label: "Cataluña" },
      { value: "valencia", label: "Comunitat Valenciana" },
      { value: "andalucia", label: "Andalucía" },
      { value: "otra", label: "Otra (cálculo aproximado)" },
    ],
  },
  { name: "startsIn2027", label: "Empiezo la actividad en 2027", type: "boolean", default: false },
  { name: "activityMonthsInReferenceYear", label: "Meses de actividad en 2026", type: "number", default: 12, min: 1, max: 12, help: "Si empezaste en 2026, tu cifra de negocios se eleva al año." },
  {
    name: "irpfRegime",
    label: "Tu método actual en el IRPF",
    type: "select",
    default: "directa_simplificada",
    options: [
      { value: "directa_simplificada", label: "Estimación directa simplificada" },
      { value: "directa_normal", label: "Estimación directa normal" },
      { value: "modulos", label: "Estimación objetiva (módulos)" },
    ],
  },
  {
    name: "vatRegime",
    label: "Tu régimen actual de IVA",
    type: "select",
    default: "general",
    options: [
      { value: "general", label: "General" },
      { value: "simplificado", label: "Simplificado" },
      { value: "caja", label: "Criterio de caja" },
      { value: "recargo_equivalencia", label: "Recargo de equivalencia" },
      { value: "exento", label: "Actividad exenta de IVA" },
    ],
  },
  { name: "monthlyVatPeriod", label: "Liquido el IVA cada mes", type: "boolean", default: false },
  { name: "vatKnown", label: "Conozco el IVA de 2026 (si no, se estima con el 21 %)", type: "boolean", default: false },
  { name: "vatCollected", label: "IVA repercutido en 2026", type: "money", default: 12600 },
  { name: "vatDeductible", label: "IVA soportado deducible en 2026", type: "money", default: 2100 },
  { name: "professional", label: "Soy profesional (mis facturas a empresas llevan retención)", type: "boolean", default: true },
  { name: "withholdingShare", label: "Parte de la facturación con retención de IRPF", type: "number", default: 0, min: 0, max: 100, suffix: "%" },
  { name: "newProfessional", label: "Soy profesional en mis tres primeros años (retención del 7 %)", type: "boolean", default: false },
  { name: "refKnown", label: "Conozco mis cifras de 2025, el ejercicio de referencia de los pagos fraccionados de 2027", type: "boolean", default: false, help: "Si no, se aproxima con las de 2026 y se avisa." },
  { name: "referenceRevenue2025", label: "Ingresos de 2025 (sin IVA)", type: "money", default: 50000 },
  { name: "referenceExpenses2025", label: "Gastos deducibles de 2025 (sin IVA y sin la cuota de autónomos)", type: "money", default: 8000 },
  { name: "moduleKnown", label: "Conozco mi rendimiento neto por módulos", type: "boolean", default: false },
  { name: "moduleNetIncome", label: "Rendimiento neto reducido por módulos", type: "money", default: 25000, help: "De tu último modelo 131 o de tu declaración de la renta." },
  { name: "revenueToBusinesses", label: "Parte facturada a empresarios o profesionales (para el límite de módulos)", type: "money", default: 0 },
  { name: "companyType", label: "Tipo de sociedad (para autónomo o SL)", type: "select", default: "micro", options: [
    { value: "micro", label: "Microempresa (facturación < 1 M€)" },
    { value: "new", label: "Nueva creación (15 %)" },
    { value: "small", label: "Reducida dimensión (< 10 M€)" },
    { value: "general", label: "General (25 %)" },
  ] },
  { name: "age", label: "Edad", type: "number", default: 40, min: 16, max: 120 },
  { name: "descendantsAges", label: "Hijos a tu cargo", type: "ages", default: [] },
];

/** Qué campos solo se muestran si se activa su interruptor. */
export const DECISION_FIELD_GATES: Record<string, string> = {
  vatCollected: "vatKnown",
  vatDeductible: "vatKnown",
  moduleNetIncome: "moduleKnown",
  referenceRevenue2025: "refKnown",
  referenceExpenses2025: "refKnown",
  activityMonthsInReferenceYear: "!startsIn2027",
};

/** Valores del formulario → entrada del motor. */
export function toDecisionsInput(values: Record<string, unknown>, today?: string): Record<string, unknown> {
  const v = values;
  return {
    region: v.region,
    annualRevenue: v.annualRevenue,
    annualExpenses: v.annualExpenses,
    expectedGrowthPercent: v.expectedGrowthPercent,
    startsIn2027: v.startsIn2027,
    activityMonthsInReferenceYear: v.startsIn2027 ? 12 : v.activityMonthsInReferenceYear,
    irpfRegime: v.irpfRegime,
    vatRegime: v.vatRegime,
    monthlyVatPeriod: v.monthlyVatPeriod,
    professional: v.professional,
    withholdingShare: v.withholdingShare,
    newProfessional: v.newProfessional,
    revenueToBusinesses: v.revenueToBusinesses,
    companyType: v.companyType,
    age: v.age,
    descendantsAges: v.descendantsAges,
    ...(v.vatKnown ? { vatCollected: v.vatCollected, vatDeductible: v.vatDeductible } : {}),
    ...(v.moduleKnown ? { moduleNetIncome: v.moduleNetIncome } : {}),
    ...(v.refKnown ? { referenceRevenue2025: v.referenceRevenue2025, referenceExpenses2025: v.referenceExpenses2025 } : {}),
    ...(today ? { today } : {}),
  };
}

export function defaultDecisionValues(): Record<string, unknown> {
  return Object.fromEntries(DECISION_FIELDS.map((f) => [f.name, f.default]));
}
