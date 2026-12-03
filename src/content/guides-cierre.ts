/**
 * Guía «Lista de cierre del año» (herramienta marcable). Intención: utilidad, no explicación. La explicación editorial es la
 * entrada del blog /blog/cierre-ano-fiscal-autonomos/ (keyword «cierre año fiscal»); aquí se trabaja «checklist cierre de
 * año autónomos»: una lista que se marca, se guarda en el navegador, se imprime y se comparte. Los pasos salen de
 * `cierre-ano.ts`, la misma fuente que la lista interactiva, así que texto, Markdown para agentes y lista nunca divergen.
 */
import { CIERRE_DEADLINES_SECTION, CIERRE_ITEMS, CIERRE_SOURCES, CIERRE_YEAR } from "./cierre-ano";
import type { GuideDef } from "./guides";

/** Encabezado de la sección cuyos pasos pinta la lista interactiva (en pantalla se sustituye por ella). */
export const CIERRE_LIST_HEADING = `Los pasos del cierre de ${CIERRE_YEAR}`;

export const CIERRE_GUIDE: GuideDef = {
  slug: "cierre-de-ano-autonomos",
  title: "Lista de cierre del año",
  h1: `Lista de cierre del año ${CIERRE_YEAR} para autónomos: márcala y compártela`,
  metaTitle: "Checklist de cierre de año para autónomos: lista marcable",
  metaDescription: "Lista para cerrar el año como autónomo: facturas, gastos, bienes, cuota, módulos y plazos de enero. Márcala, imprímela o compártela en tu navegador.",
  lead: `Esta es la lista corta para el cierre de ${CIERRE_YEAR}: once comprobaciones con su plazo, dónde se hacen y su fuente oficial. Márcalas según avances (se guarda solo en tu navegador), imprímela o compártela con tu gestor. Si quieres entender el porqué de cada punto, lee el artículo del cierre del año fiscal; si quieres que la lista se rellene con tus facturas, crea una cuenta.`,
  publishedAt: "2026-12-02",
  updatedAt: "2026-12-02",
  consultedAt: "2026-12-02",
  sections: [
    {
      heading: "Cómo usar la lista de cierre de año",
      body: [
        "Marca cada paso cuando lo hayas hecho: la marca se guarda en este navegador y no se envía a ningún servidor. Cada punto dice cuándo hay que hacerlo, dónde y en qué norma se apoya, y algunos enlazan con la guía o la calculadora que lo desarrolla.",
        "La lista es general. Algunos pasos no te tocarán: el de los módulos solo es para quien tributa en estimación objetiva. Y no presentamos nada por ti: los trámites los haces tú, o tu gestor, en la sede de la Agencia Tributaria o en Import@ss. Para el porqué de cada decisión, el artículo [cierre del año fiscal para autónomos](/blog/cierre-ano-fiscal-autonomos/).",
      ],
    },
    {
      heading: CIERRE_LIST_HEADING,
      body: ["Los once pasos, en el orden recomendado:"],
      steps: CIERRE_ITEMS.map((i) => `${i.title}. ${i.detail} Plazo: ${i.when}. Dónde: ${i.where}.`),
    },
    CIERRE_DEADLINES_SECTION,
  ],
  faq: [
    {
      q: "¿Se guarda lo que marco?",
      a: "Sí, solo en este navegador (almacenamiento local del dispositivo). No enviamos tus marcas a ningún servidor ni las vemos. Si cambias de navegador o de dispositivo, empezarás de cero.",
    },
    {
      q: "¿En qué se diferencia del artículo del blog?",
      a: "El [artículo](/blog/cierre-ano-fiscal-autonomos/) explica con detalle por qué cada punto importa y qué dice la norma; esta página es la lista de trabajo, para marcar. Úsalas juntas.",
    },
    {
      q: "¿Qué pasa si el Real Decreto-ley 43/2026 no se convalida?",
      a: "Si el Congreso no lo convalida, queda derogado y las reglas que introduce dejarían de aplicarse; entre ellas, la prórroga de los límites de módulos de 250.000 y 125.000 € para 2026 y 2027 (disposición transitoria 32.ª de la Ley del IRPF), con lo que en 2027 volverían los de 150.000 y 75.000 € del art. 31.1.3.ª. A 2 de diciembre de 2026 no consta su convalidación en el BOE. Aun así, no esperes a saberlo para revocar una renuncia anterior o renunciar con el modelo 036: tanto el plazo ordinario (mes de diciembre, art. 33.1.a y 33.3 del Reglamento del IRPF y art. 33.2 del Reglamento del IVA) como el del real decreto-ley (su disposición transitoria única) terminan el 31 de diciembre de 2026, y la revocación no se puede hacer después. Decide antes con la información disponible. Si lo que quieres es renunciar, queda también la vía tácita: presentar en plazo el pago fraccionado del primer trimestre de 2027 por estimación directa (art. 33.1.b del Reglamento del IRPF) y el 303 de ese trimestre en el régimen general (art. 33.2 del Reglamento del IVA). La renuncia te ata al menos tres años (art. 33.3 del Reglamento del IRPF) y, si el real decreto-ley cae, con los límites más bajos podrías quedar fuera de módulos en 2027 aunque no renuncies.",
    },
    {
      q: "¿Puedo cambiar la base de cotización a partir del 1 de enero?",
      a: "Sí. Si la solicitas entre el 1 de noviembre y el 31 de diciembre, el cambio tiene efectos el 1 de enero del año siguiente (art. 45.1.f del Real Decreto 2064/1995). Puedes cambiarla hasta seis veces al año.",
    },
    {
      q: "¿Puedo tener la lista con mis propios datos?",
      a: "Sí. Con una cuenta, la lista se genera con tus facturas: gastos por revisar, borradores, cobros y pagos pendientes, bienes sin dar de alta, saltos de numeración, regularización de tu cuota y los plazos que te tocan. Cada punto lleva al sitio donde se resuelve.",
    },
  ],
  sources: CIERRE_SOURCES,
  links: [
    { href: "/decisiones-autonomo-2027/", label: "Decisiones fiscales de 2027" },
    { href: "/blog/cierre-ano-fiscal-autonomos/", label: "Cierre del año fiscal para autónomos" },
    { href: "/blog/gastos-antes-fin-de-ano-autonomos/", label: "Gastos que puedes adelantar antes del 31 de diciembre" },
    { href: "/blog/declaraciones-enero-cuarto-trimestre/", label: "Cuarto trimestre: qué vence en enero" },
    { href: "/blog/regularizacion-cuota-autonomos/", label: "Regularización de la cuota de autónomos" },
    { href: "/calculadora-amortizacion/", label: "Calculadora de amortización de un bien" },
    { href: "/calendario-fiscal/", label: "Calendario fiscal personalizado" },
  ],
  related: ["cuanto-reservar-para-hacienda", "calculadora-autonomos"],
  serviceId: "planificacion",
};
