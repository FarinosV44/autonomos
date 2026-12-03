/**
 * Guía «La renta del autónomo» (F11-lite). Las cifras salen de los parámetros del motor; cada afirmación normativa
 * cita su fuente. Consultada en el BOE y la AEAT el 01/12/2026. Sin autores inventados: firma la organización.
 */
import { getParams } from "@cuadra/tax-engine";
import type { GuideDef } from "./guides";

const P = getParams(2026);
const B = getParams(2025).irpf;
const n = (v: number) => new Intl.NumberFormat("es-ES", { useGrouping: "always" }).format(v);
const M130 = P.modelo130.rate;

export const RENTA_GUIDE: GuideDef = {
  slug: "renta-autonomo",
  title: "La renta del autónomo",
  h1: "La declaración de la renta de un autónomo: qué entra y cómo se calcula",
  metaTitle: "Renta de un autónomo: cómo se calcula y qué se resta",
  metaDescription: "Cómo se calcula la renta de un autónomo en estimación directa: rendimiento neto, retenciones, pagos del 130 y resultado a pagar o a devolver.",
  lead: "La renta de un autónomo parte del rendimiento neto de su actividad: ingresos menos gastos deducibles, cuota de autónomos y gastos de difícil justificación. A la cuota que sale se restan las retenciones que le han practicado y los pagos fraccionados del modelo 130, y el resultado es lo que paga o le devuelven.",
  publishedAt: "2026-12-01",
  updatedAt: "2026-12-01",
  consultedAt: "2026-12-01",
  sections: [
    {
      heading: "¿Quién tiene que presentar la renta siendo autónomo?",
      body: [
        "Si en algún momento del año estuviste de alta en el RETA (o, como trabajador por cuenta propia, en el régimen especial de los trabajadores del mar), estás obligado a presentar la renta en cualquier caso, ganes lo que ganes: el último párrafo del art. 96.2 de la Ley del IRPF, vigente desde 2023, deja fuera para ti los límites que eximen a otros contribuyentes. El umbral de 1.000 € de rendimientos y ganancias (con pérdidas patrimoniales inferiores a 500 €) solo exime a quien tiene ingresos de una actividad sin haber estado de alta en el RETA, por ejemplo un profesional en una mutualidad alternativa. La declaración anual es el modelo 100 y se presenta en la campaña de renta del año siguiente; los plazos concretos los fija la Agencia Tributaria cada año y están en el [calendario fiscal](/calendario-fiscal/).",
      ],
    },
    {
      heading: "Cómo calcular la renta de un autónomo, paso a paso",
      body: ["Esto es lo que hace el cálculo de «Tu renta de autónomo», con las normas del IRPF:"],
      steps: [
        "Ingresos de la actividad del año, sin IVA.",
        "Menos los gastos deducibles de la actividad (arts. 28 y 30 de la Ley del IRPF), sin IVA. Ver [gastos deducibles de autónomos](/gastos-deducibles-autonomos/).",
        "Menos las cuotas de autónomos pagadas en el año: son gasto de la actividad, según la regla general del art. 28 de la Ley del IRPF y el manual de Renta de la Agencia Tributaria (el art. 30.2.1.ª solo excluye las aportaciones a mutualidades de previsión social).",
        `Menos las provisiones y gastos de difícil justificación, solo en estimación directa simplificada: el ${B.edsHardToJustifyRate} % del resultado anterior con un máximo de ${n(B.edsHardToJustifyCap)} € al año (art. 30.2.4.ª). Para 2026, la disposición adicional 67.ª de la Ley del IRPF, añadida por el Real Decreto-ley 43/2026, sube ese porcentaje cinco puntos (${P.irpf.edsHardToJustifyRate} %) con un máximo de ${n(P.irpf.edsHardToJustifyCap)} €. Es un real decreto-ley pendiente de convalidación en el Congreso.`,
        "El rendimiento neto se suma a tus demás rentas (por ejemplo una nómina) en la base imponible general.",
        `Se resta, si las has hecho, la reducción por aportaciones a planes de pensiones, con un límite de ${n(P.irpf.pensionPlanLimit)} € al año o el ${P.irpf.pensionPlanIncomeRate} % de tus rendimientos del trabajo y de actividades si es menor, ampliable hasta ${n(P.irpf.pensionPlanEmployerExtra)} € por contribuciones empresariales y ${n(P.irpf.pensionPlanSelfEmployedExtra)} € por planes de empleo de autónomos (máximo conjunto de ${n(P.irpf.pensionPlanExtraMax)} €, art. 52.1.b). Lo que no puedas reducir se puede aplicar en los cinco ejercicios siguientes (art. 52.2).`,
        `Sobre la base se aplica la escala estatal y la de tu comunidad, restando lo que correspondería al mínimo personal y familiar (${n(P.irpf.personalMinimum)} € el del contribuyente en 2026, con aumentos por edad e hijos; arts. 56 a 61).`,
        "A la cuota se restan las deducciones que te correspondan, que dependen de tu situación y de tu comunidad.",
      ],
    },
    {
      heading: "Lo que ya has pagado: retenciones y modelo 130",
      body: [
        `Durante el año has ido adelantando impuesto de dos formas. Si tus clientes son empresas o profesionales, te retienen un ${P.irpf.professionalWithholdingRate} % (${P.irpf.professionalWithholdingNewRate} % los tres primeros años de actividad profesional) en cada factura (art. 95.1 del Reglamento del IRPF). Y cada trimestre has presentado el [modelo 130](/modelos/modelo-130/) con el ${M130} % del beneficio acumulado, menos las retenciones.`,
        "En la renta se resta todo lo adelantado: las retenciones de tus facturas, las de tu nómina si la tienes y los pagos fraccionados del año, incluido el del cuarto trimestre, que se ingresa en enero pero es un pago a cuenta del año anterior. Si lo adelantado supera la cuota, te devuelven la diferencia; si no, pagas el resto (cuota diferencial, art. 79 de la Ley del IRPF).",
      ],
    },
    {
      heading: "Límites de esta estimación frente a tu declaración real",
      body: [
        "Es una estimación, no tu declaración. No calcula deducciones estatales ni autonómicas (solo resta el importe que tú indiques), discapacidad, ascendientes, tributación conjunta, rendimientos del capital ni ganancias patrimoniales, y usa las escalas de 2026. El borrador de la Agencia Tributaria puede incluir datos que tú no tienes en tu libro de facturas.",
        "Si tienes cuenta, la versión privada rellena el cálculo con tus facturas confirmadas y los pagos del 130 que salen de tu libro registro. Revisa siempre las cifras antes de presentar.",
      ],
    },
  ],
  faq: [
    {
      q: "¿Por qué me sale a pagar si he presentado todos los modelos 130?",
      a: "Porque el 130 adelanta un porcentaje fijo del beneficio y la renta aplica la escala progresiva sobre toda tu renta, con tu mínimo personal y familiar. Si tienes además una nómina u otras rentas, el tipo medio sube y lo adelantado puede quedarse corto.",
    },
    {
      q: "¿Las retenciones que me han hecho mis clientes se descuentan?",
      a: "Sí. Las retenciones de tus facturas son un pago a cuenta: se restan de la cuota junto con los pagos del modelo 130. Compruébalas con los datos fiscales de la Agencia Tributaria, que recoge lo que los clientes han declarado.",
    },
    {
      q: "¿La cuota de autónomos se resta en la renta?",
      a: "Sí: las cotizaciones del titular al RETA son gasto deducible del rendimiento neto en estimación directa. Si ya las registraste como gasto, no las dupliques.",
    },
    {
      q: "¿Los gastos de difícil justificación del 10 % se aplican a mi renta de 2026?",
      a: "Según la disposición adicional 67.ª de la Ley del IRPF, añadida por el Real Decreto-ley 43/2026, en 2026 el porcentaje sube cinco puntos con un máximo de 3.000 €. El real decreto-ley está pendiente de convalidación, así que conviene confirmarlo antes de presentar.",
    },
  ],
  sources: [
    { title: "Ley 35/2006, del IRPF (arts. 28, 30, 52, 56 a 61, 79, 96 y disposición adicional 67.ª)", url: "https://www.boe.es/eli/es/l/2006/11/28/35/con" },
    { title: "Real Decreto 439/2007, Reglamento del IRPF (arts. 30, 95 y 110)", url: "https://www.boe.es/eli/es/rd/2007/03/30/439/con" },
    { title: "Real Decreto-ley 43/2026, de 24 de noviembre (BOE núm. 293, de 25/11/2026)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2026-24701" },
    { title: "Agencia Tributaria: manual práctico de Renta", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos.html" },
  ],
  links: [
    { href: "/autonomos/irpf/", label: "IRPF de autónomos: tramos y retención" },
    { href: "/cuota-autonomos/", label: "Calculadora de la cuota de autónomos" },
    { href: "/gastos-deducibles-autonomos/", label: "Gastos deducibles de autónomos" },
    { href: "/autonomos/impuestos/", label: "Qué impuestos paga un autónomo" },
    { href: "/modelos/modelo-130/", label: "Modelo 130: pago fraccionado del IRPF" },
    { href: "/decisiones-autonomo-2027/", label: "Decisiones fiscales de 2027" },
    { href: "/calendario-fiscal/", label: "Calendario fiscal" },
  ],
  related: ["simulador-irpf", "calculadora-autonomos", "cuanto-reservar-para-hacienda"],
  serviceId: "renta",
};
