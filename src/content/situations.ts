/**
 * Situaciones de la home («¿Cuál es tu situación?») y del menú «Para quién».
 * Solo enlaza páginas y herramientas que existen y obligaciones que recoge el calendario del
 * motor (packages/tax-engine/src/modules/calendar.ts). Es orientación general: lo que presentas
 * de verdad depende de tu actividad y de tu régimen.
 */
import { guidePath } from "./guides";
import { getTool, toolPath } from "./tools";

export interface SituationTask {
  /** Modelo de Hacienda (sin «Modelo»), si lo hay. */
  model?: string;
  title: string;
  detail: string;
  /** Página con más detalle: solo rutas que existen. */
  href?: string;
}

export interface Situation {
  id: string;
  label: string;
  /** Una frase para la tarjeta. */
  summary: string;
  /** Encabezado del panel. */
  headline: string;
  tasks: SituationTask[];
  /** Herramientas a calcular (slug de TOOLS). */
  toolSlugs: string[];
}

const model = (slug: string) => toolPath(slug);

export const SITUATIONS: Situation[] = [
  {
    id: "empiezo",
    label: "Estoy empezando como autónomo",
    summary: "Vas a darte de alta o acabas de hacerlo.",
    headline: "Lo primero: el alta, tu cuota y cuánto facturar para que te salgan las cuentas",
    tasks: [
      { model: "036", title: "Alta en Hacienda y en el RETA", detail: "Dos trámites antes de empezar: el alta censal (modelo 036) y el alta en la Seguridad Social.", href: guidePath("alta-autonomo") },
      { title: "Guía del modelo 036", detail: "Qué es la declaración censal, cuándo se presenta y cómo rellenarla.", href: "/modelos/modelo-036/" },
      { title: "Cuota mensual de autónomos", detail: "Se calcula según tu rendimiento neto. Calcula la tuya y ajústala a tus ingresos reales.", href: toolPath("cuota-autonomos") },
      { model: "303", title: "IVA cada trimestre", detail: "Si tu actividad lo repercute, lo ingresas trimestralmente en el modelo 303.", href: model("modelo-303") },
      { model: "130", title: "Pago a cuenta del IRPF", detail: "En estimación directa, el modelo 130 se presenta cada trimestre.", href: model("modelo-130") },
    ],
    toolSlugs: ["cuanto-facturar-autonomo", "cuota-autonomos", "tarifa-plana-autonomos"],
  },
  {
    id: "consolidado",
    label: "Soy autónomo desde hace tiempo",
    summary: "Tienes tu rutina y quieres pagar lo justo, sin sustos.",
    headline: "Tu año fiscal completo: trimestrales, resumen anual y la parte que debes reservar",
    tasks: [
      { model: "303", title: "IVA trimestral y resumen anual", detail: "Cuatro 303 al año y el resumen anual del modelo 390.", href: model("modelo-303") },
      { model: "130", title: "IRPF fraccionado", detail: "El 130 de cada trimestre es un adelanto de tu renta: reserva el dinero a tiempo.", href: model("modelo-130") },
      { model: "390", title: "Resumen anual del IVA", detail: "Cuadra los cuatro trimestres antes de presentarlo en enero.", href: model("modelo-390") },
      { model: "347", title: "Operaciones con terceros", detail: "Si con algún cliente o proveedor superas el umbral anual, hay que declararlo.", href: model("modelo-347") },
      { title: "Gastos deducibles y libros registro", detail: "Qué gastos puedes deducirte y cómo justificarlos; los libros registro de ingresos y gastos se exportan a CSV desde tu cuenta.", href: "/gastos-deducibles-autonomos/" },
    ],
    toolSlugs: ["cuanto-reservar-para-hacienda", "simulador-irpf", "autonomo-o-sociedad-limitada"],
  },
  {
    id: "retencion",
    label: "Factura a empresas con retención de IRPF",
    summary: "Profesionales que facturan con IRPF en la factura.",
    headline: "Facturas con retención: lo que te quitan en la factura y lo que aún te toca",
    tasks: [
      { title: "Factura con IVA e IRPF", detail: "Calcula el total, la retención y lo que cobras de verdad antes de emitir.", href: toolPath("calculadora-factura") },
      { model: "130", title: "¿Tienes que presentar el 130?", detail: "Si tu actividad es profesional y al menos el 70 % de sus ingresos del año anterior tuvo retención, no estás obligado (art. 109.2 del Reglamento del IRPF).", href: model("modelo-130") },
      { model: "303", title: "IVA trimestral", detail: "La retención de IRPF no afecta al IVA: sigues presentando el 303.", href: model("modelo-303") },
      { title: "Renta anual", detail: "Las retenciones se descuentan en la renta: simula cuánto te saldrá.", href: toolPath("simulador-irpf") },
    ],
    toolSlugs: ["calculadora-factura", "simulador-irpf", "calculadora-autonomos"],
  },
  {
    id: "local",
    label: "Alquilo un local para mi actividad",
    summary: "Pagas un alquiler y retienes IRPF al arrendador.",
    headline: "Con local alquilado: la retención del alquiler y su resumen anual",
    tasks: [
      { model: "115", title: "Retención del alquiler", detail: "Ingresas trimestralmente la retención del 19 % que aplicas al arrendador.", href: model("modelo-115") },
      { model: "180", title: "Resumen anual de alquileres", detail: "Resume en enero las retenciones del modelo 115.", href: "/calendario-fiscal/" },
      { model: "303", title: "IVA del alquiler", detail: "El IVA de la factura del alquiler se refleja en tu declaración trimestral.", href: model("modelo-303") },
    ],
    toolSlugs: ["modelo-115", "calculadora-iva", "calculadora-factura"],
  },
  {
    id: "empleados",
    label: "Tengo empleados",
    summary: "Pagas nóminas o facturas de profesionales con retención.",
    headline: "Con trabajadores: su coste real y las retenciones que ingresas por ellos",
    tasks: [
      { title: "Coste real de contratar", detail: "Salario bruto más cotización de la empresa: cuánto cuesta de verdad.", href: toolPath("coste-trabajador") },
      { model: "111", title: "Retenciones de trabajadores y profesionales", detail: "Las ingresas cada trimestre en el modelo 111.", href: model("modelo-111") },
      { model: "190", title: "Resumen anual de retenciones", detail: "Resume en enero lo ingresado en los 111 del año.", href: "/calendario-fiscal/" },
    ],
    toolSlugs: ["coste-trabajador", "modelo-111", "calculadora-sueldo-neto"],
  },
  {
    id: "pyme",
    label: "Tengo una SL o una pequeña empresa",
    summary: "Microempresa o sociedad limitada con su propia contabilidad.",
    headline: "SL y pymes: compara con ser autónomo, calcula el coste del equipo y ordena tus plazos",
    tasks: [
      { title: "¿Autónomo o sociedad limitada?", detail: "Compara con tus números cuánto pagas en cada forma jurídica.", href: toolPath("autonomo-o-sociedad-limitada") },
      { title: "Coste del equipo", detail: "Calcula lo que cuesta cada persona que contratas.", href: toolPath("coste-trabajador") },
      { model: "303", title: "IVA y retenciones", detail: "Los plazos trimestrales de 303 y 111, en tu calendario fiscal.", href: "/calendario-fiscal/" },
      { title: "Constituir la sociedad", detail: "Acompañamiento para crear tu SL con un abogado (servicio en preparación).", href: "/servicios/" },
    ],
    toolSlugs: ["autonomo-o-sociedad-limitada", "coste-trabajador", "calculadora-iva"],
  },
];

/** Comprobación de contenido (tests): todas las herramientas citadas existen. */
export function missingTools(): string[] {
  return SITUATIONS.flatMap((s) => s.toolSlugs).filter((slug) => !getTool(slug));
}

/**
 * Situación lista para pintar en el navegador: las herramientas ya resueltas (título y ruta). Así el componente de cliente
 * de la portada no importa el catálogo de herramientas, ni sus guías, ni el motor fiscal (decimal.js).
 */
export interface SituationView extends Omit<Situation, "toolSlugs"> {
  tools: Array<{ slug: string; title: string; href: string }>;
}

export function situationViews(): SituationView[] {
  return SITUATIONS.map(({ toolSlugs, ...s }) => ({
    ...s,
    tools: toolSlugs.flatMap((slug) => {
      const t = getTool(slug);
      return t ? [{ slug, title: t.title, href: toolPath(slug) }] : [];
    }),
  }));
}
