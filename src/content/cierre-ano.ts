/**
 * Lista de cierre del año 2026 (versión genérica, pública y marcable en /cierre-de-ano-autonomos/). La versión con los datos
 * de la cuenta es /app/cierre-de-ano/ (src/server/cierre-ano.ts), que usa las mismas fuentes. Esta lista NO repite el texto
 * editorial: cada punto es corto y remite a la entrada del blog (/blog/cierre-ano-fiscal-autonomos/) y a la guía que lo
 * desarrolla. Los límites normativos se contrastaron con el BOE el 02/12/2026 (Ley del IRPF art. 52, Reglamento general de
 * cotización art. 45, Real Decreto-ley 43/2026 disposición transitoria única, Ley del IVA art. 95); los plazos de enero salen
 * del calendario del motor fiscal.
 */
import { RDL_43_2026, getParams, periodDeadlines } from "@cuadra/tax-engine";
import { formatDate } from "@/lib/format";
import type { ChecklistItem, ChecklistSource } from "./checklist";
import type { ContentSection } from "./tools";

export const CIERRE_YEAR = 2026;
export const CIERRE_PATH = "/cierre-de-ano-autonomos/";
export const CIERRE_UPDATED = "2026-12-02";

const P = getParams(CIERRE_YEAR);
const R43 = RDL_43_2026;
const n = (v: number) => new Intl.NumberFormat("es-ES", { useGrouping: "always", maximumFractionDigits: 2 }).format(v);

const SRC = {
  RFACT: { title: "Real Decreto 1619/2012, Reglamento de facturación (arts. 6 y 7: contenido y numeración correlativa)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696" },
  LIRPF: { title: "Ley 35/2006, del IRPF (arts. 14, 28, 31 y 52, y disposición transitoria 32.ª)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764" },
  LIS: { title: "Ley 27/2014, del Impuesto sobre Sociedades (art. 12.3.e, libertad de amortización)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328" },
  LIVA: { title: "Ley 37/1992, del IVA (arts. 92 a 99, deducciones)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740" },
  RD2064: { title: "Real Decreto 2064/1995, Reglamento general sobre cotización (arts. 45 y 46: cambios de base y regularización)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-1996-1579" },
  RDL43: { title: "Real Decreto-ley 43/2026, de 24 de noviembre (BOE núm. 293, de 25/11/2026), disposición transitoria única", url: "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24701" },
  AEAT_CAL: { title: "Agencia Tributaria: calendario del contribuyente 2026, plazos hasta el 1 de febrero de 2027", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/contenidos-lectura-facil/calendario-contribuyente-2026-simplificado-personas-fisicas/calendario-anual/febrero-2027/hasta-1-febrero-2027.html" },
  AEAT_MODULOS: { title: "Agencia Tributaria: renuncia a la estimación objetiva (módulos) en el IRPF", url: "https://sede.agenciatributaria.gob.es/Sede/empresarios-individuales-profesionales/contribuyentes-modulos/modulos-irpf/renuncia.html" },
  LGT: { title: "Ley 58/2003, General Tributaria (art. 66, prescripción)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2003-23186" },
  RIRPF_33: { title: "Real Decreto 439/2007, Reglamento del IRPF (art. 33: renuncia a la estimación objetiva y su revocación)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820" },
  RIVA_33: { title: "Real Decreto 1624/1992, Reglamento del IVA (art. 33.2: renuncia al régimen simplificado y su revocación)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-1992-28925" },
} satisfies Record<string, ChecklistSource>;

/** Plazos de las declaraciones del cuarto trimestre y de los resúmenes anuales de 2026, ya trasladados al siguiente día hábil (motor). */
export const CIERRE_DEADLINES = periodDeadlines(CIERRE_YEAR, { year: CIERRE_YEAR, vat: true, employees: true, rentsPremises: true, operations3005: true }).filter(
  (d) => d.date >= `${CIERRE_YEAR + 1}-01-01` && d.date < `${CIERRE_YEAR + 1}-03-02` && d.model !== "100",
);

const RDL_STATUS = `A ${formatDate(CIERRE_UPDATED)} no consta en el BOE la convalidación del Real Decreto-ley 43/2026 por el Congreso (debe producirse en los treinta días siguientes a su promulgación; si no se convalida, queda derogado), así que tómalo como previsto, no como definitivo.`;

export const CIERRE_ITEMS: ChecklistItem[] = [
  {
    id: "ci-ingresos",
    title: "Emite y registra todo lo que has facturado en 2026",
    detail: "Un trabajo terminado en diciembre es ingreso de 2026 aunque lo cobres en febrero (devengo). Revisa que no queden borradores ni trabajos por facturar. Más en [el cierre del año fiscal](/blog/cierre-ano-fiscal-autonomos/).",
    when: "Antes del 31 de diciembre, para lo devengado en 2026",
    where: "Tu programa de facturación o tu libro de ingresos",
    source: SRC.LIRPF,
    link: { href: "/glosario/devengo/", label: "Qué es el devengo" },
  },
  {
    id: "ci-numeracion",
    title: "Comprueba que la numeración de tus facturas es correlativa",
    detail: "No puede haber saltos dentro de una serie. Si falta un número, localiza la factura o deja anotado por qué se anuló.",
    when: "Antes de cerrar el año",
    where: "Tu libro de facturas emitidas",
    source: SRC.RFACT,
  },
  {
    id: "ci-gastos",
    title: "Reúne las facturas de gasto y decide cuáles son deducibles",
    detail: "Solo restan las que están a tu nombre, con factura completa y ligadas a tu actividad. No adelantes por adelantar: un gasto que no necesitas te cuesta su precio entero. Qué sí y qué no, en [gastos que puedes adelantar antes del 31 de diciembre](/blog/gastos-antes-fin-de-ano-autonomos/).",
    when: "Antes del 31 de diciembre, para lo que se devengue en 2026",
    where: "Tus facturas recibidas",
    source: SRC.LIVA,
    link: { href: "/gastos-deducibles-autonomos/", label: "Gastos deducibles de un autónomo" },
  },
  {
    id: "ci-cobros-pagos",
    title: "Anota lo que te deben y lo que debes",
    detail: "No cambia el impuesto de 2026, pero sí tu caja de enero: el IVA y el IRPF se declaran aunque no hayas cobrado (salvo criterio de caja). Reclama lo vencido y programa los pagos.",
    when: "Antes de las declaraciones de enero",
    where: "Tus facturas emitidas y recibidas",
    source: SRC.LIVA,
  },
  {
    id: "ci-bienes",
    title: "Si has comprado un ordenador, un mueble o un vehículo, da de alta el bien",
    detail: `Un bien que usarás varios años no se deduce entero: se amortiza. Los elementos nuevos de hasta ${n(300)} € por unidad tienen libertad de amortización. Calcula cuánto deduces este año y los siguientes con la [calculadora de amortización](/calculadora-amortizacion/).`,
    when: "Al ponerlo en funcionamiento (cuenta esa fecha, no la del pago)",
    where: "Tu cuadro de bienes",
    source: SRC.LIS,
    link: { href: "/calculadora-amortizacion/", label: "Calculadora de amortización" },
  },
  {
    id: "ci-cuota",
    title: "Revisa tu base de cotización para 2027",
    detail: "Cotizas según tus rendimientos reales y la Seguridad Social regulariza la diferencia cuando Hacienda le comunica tus datos. Si ya sabes que tu año será distinto, ajusta la base: lo que pidas hasta el 31 de diciembre tiene efectos el 1 de enero. Cómo funciona, en [la regularización de la cuota](/blog/regularizacion-cuota-autonomos/).",
    when: "Solicitud hasta el 31 de diciembre para efectos el 1 de enero de 2027 (art. 45.1.f)",
    where: "Import@ss (Seguridad Social)",
    source: SRC.RD2064,
    link: { href: "/autonomos/base-de-cotizacion/", label: "Base de cotización de autónomos" },
  },
  {
    id: "ci-modulos",
    title: "Si estás en módulos, decide si renuncias o revocas tu renuncia",
    detail: `La disposición transitoria única del Real Decreto-ley 43/2026 abre un plazo para renunciar a la estimación objetiva para 2027, o revocar una renuncia, del ${formatDate(R43.modulos.renunciationWindow.from)} al ${formatDate(R43.modulos.renunciationWindow.to)}. ${RDL_STATUS} Lo desarrollamos en [renunciar a módulos para 2027](/blog/renuncia-modulos-2027/). Si no estás en módulos, este punto no es para ti.`,
    when: `Hasta el ${formatDate(R43.modulos.renunciationWindow.to)}`,
    where: "Sede electrónica de la Agencia Tributaria (declaración censal, modelo 036)",
    source: SRC.RDL43,
    link: { href: "/blog/renuncia-modulos-2027/", label: "Renunciar a módulos para 2027" },
  },
  {
    id: "ci-pensiones",
    title: "Si piensas aportar a un plan de pensiones, hazlo dentro del año",
    detail: `Las aportaciones reducen la base imponible con un límite conjunto: el menor entre el ${n(P.irpf.pensionPlanIncomeRate)} % de tus rendimientos netos del trabajo y de actividades económicas y ${n(P.irpf.pensionPlanLimit)} € al año, ampliable en ${n(P.irpf.pensionPlanSelfEmployedExtra)} € si va a un plan de empleo simplificado de autónomos o a planes sectoriales, y en ${n(P.irpf.pensionPlanEmployerExtra)} € por contribuciones empresariales; los incrementos suman como máximo ${n(P.irpf.pensionPlanExtraMax)} € (art. 52.1 de la Ley del IRPF). Lo que no puedas reducir este año por falta de base o por el límite del 30 % se puede aplicar en los cinco siguientes, pero no lo que supere los límites máximos de aportación (art. 52.2 de la Ley del IRPF): no cuentes con el arrastre para aportar de más. No es un gasto de tu actividad: reduce la renta, no el 130.`,
    when: "Aportaciones realizadas antes del 31 de diciembre",
    where: "Tu entidad gestora o aseguradora",
    source: SRC.LIRPF,
    link: { href: "/renta-autonomo/", label: "La renta del autónomo" },
  },
  {
    id: "ci-pago-enero",
    title: "Calcula cuánto pagarás en enero y aparta el dinero",
    detail: `El 130 del cuarto trimestre ingresa el ${n(P.modelo130.rate)} % del beneficio acumulado del año menos lo ya pagado y las retenciones. A eso se suma el IVA del trimestre. La calculadora de [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/) te da la cifra con tus datos.`,
    when: "Antes del 20 de enero (retenciones) y del 1 de febrero (IVA y 130)",
    where: "Tu cuenta y la calculadora",
    source: SRC.AEAT_CAL,
    link: { href: "/cuanto-reservar-para-hacienda/", label: "Cuánto reservar para Hacienda" },
  },
  {
    id: "ci-enero",
    title: "Apunta los plazos de enero y principios de febrero",
    detail: "Los del cuarto trimestre y los resúmenes anuales del ejercicio 2026, ya trasladados al siguiente día hábil. Los tienes en la tabla de más abajo y, personalizados con lo que presentas tú, en el [calendario fiscal](/calendario-fiscal/).",
    when: "Del 20 de enero al 1 de marzo de 2027, según el modelo",
    where: "Calendario del contribuyente (Agencia Tributaria)",
    source: SRC.AEAT_CAL,
    link: { href: "/calendario-fiscal/", label: "Calendario fiscal" },
  },
  {
    id: "ci-archivo",
    title: "Guarda tus facturas y justificantes de 2026",
    detail: "Conserva facturas, libros y justificantes durante el plazo de prescripción, de cuatro años desde que termina el plazo de cada declaración.",
    when: "Cuatro años",
    where: "Tu archivo",
    source: SRC.LGT,
  },
];

export const CIERRE_SOURCES: ChecklistSource[] = (() => {
  const seen = new Map<string, ChecklistSource>();
  for (const i of CIERRE_ITEMS) seen.set(i.source.url, i.source);
  seen.set(SRC.AEAT_MODULOS.url, SRC.AEAT_MODULOS);
  // Plazo ordinario de renuncia y revocación (FAQ del Real Decreto-ley 43/2026).
  seen.set(SRC.RIRPF_33.url, SRC.RIRPF_33);
  seen.set(SRC.RIVA_33.url, SRC.RIVA_33);
  return [...seen.values()];
})();

export const CIERRE_DEADLINES_SECTION: ContentSection = {
  heading: `Plazos de enero y febrero de ${CIERRE_YEAR + 1}`,
  body: ["Declaraciones del cuarto trimestre y resúmenes anuales de 2026, según el calendario del motor fiscal (con el traslado al siguiente día hábil). Solo te tocan las de los modelos que presentas."],
  table: {
    caption: `Plazos de las declaraciones de 2026 que vencen entre enero y marzo de ${CIERRE_YEAR + 1}`,
    head: ["Modelo", "Qué es", "Periodo", "Hasta el"],
    rows: CIERRE_DEADLINES.map((d) => [`Modelo ${d.model}`, d.title, d.period, formatDate(d.date)]),
  },
};
