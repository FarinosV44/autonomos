/**
 * Listas de pasos de «Alta, baja y cambios» (F10-lite): alta de autónomo, modificación de datos censales y baja.
 *
 * Los plazos y preceptos son los de las guías ya publicadas y revisadas contra el BOE, la AEAT y la Seguridad Social
 * (`guides.ts`: alta-autonomo, baja-autonomo y modelos/modelo-036); aquí solo se reordenan como pasos marcables. No hay
 * constitución de sociedades ni presentación en nombre del cliente: cada paso lo hace la persona en la sede de la AEAT
 * o en Import@ss. El modelo 037 ya no existe (Orden HAC/1526/2024): todo se hace con el 036.
 */

export interface ChecklistSource {
  title: string;
  url: string;
}

export interface ChecklistItem {
  id: string;
  title: string;
  /** Qué hay que hacer y qué decidir. Admite enlaces [ancla](/ruta/). */
  detail: string;
  /** Plazo o momento. */
  when: string;
  /** Dónde se hace. */
  where: string;
  source: ChecklistSource;
  link?: { href: string; label: string };
}

export interface Checklist {
  id: "alta" | "modificacion" | "baja";
  title: string;
  intro: string;
  items: ChecklistItem[];
}

const SRC = {
  RGAT: { title: "Real Decreto 1065/2007, Reglamento general de gestión e inspección tributaria (arts. 9 a 11, declaraciones censales)", url: "https://www.boe.es/eli/es/rd/2007/07/27/1065/con" },
  RD84: { title: "Real Decreto 84/1996, Reglamento general de inscripción, afiliación, altas y bajas en la Seguridad Social", url: "https://www.boe.es/eli/es/rd/1996/01/26/84/con" },
  LGSS: { title: "Real Decreto Legislativo 8/2015, Ley General de la Seguridad Social (art. 308)", url: "https://www.boe.es/eli/es/rdlg/2015/10/30/8/con" },
  LETA: { title: "Ley 20/2007, del Estatuto del trabajo autónomo (art. 38 ter, cuota reducida)", url: "https://www.boe.es/eli/es/l/2007/07/11/20/con" },
  LGT: { title: "Ley 58/2003, General Tributaria (art. 66, prescripción)", url: "https://www.boe.es/eli/es/l/2003/12/17/58/con" },
  AEAT036_ALTA: { title: "Agencia Tributaria: guía práctica del modelo 036, declaración de alta", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/guia-practica-cumplimentacion-modelo-censal-036/capitulo-01-cuestiones-generales/causas-presentacion-obligados-declarar/alta-modelo-036.html" },
  AEAT036_MODIF: { title: "Agencia Tributaria: guía práctica del modelo 036, declaración de modificación", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/guia-practica-cumplimentacion-modelo-censal-036/capitulo-01-cuestiones-generales/causas-presentacion-obligados-declarar/modificacion-modelo-036.html" },
  AEAT036_BAJA: { title: "Agencia Tributaria: guía práctica del modelo 036, declaración de baja", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/guia-practica-cumplimentacion-modelo-censal-036/capitulo-01-cuestiones-generales/causas-presentacion-obligados-declarar/baja-modelo-036.html" },
  IMPORTASS: { title: "Seguridad Social: Import@ss, trámites de alta y baja de autónomos", url: "https://portal.seg-social.gob.es/wps/portal/importass/importass" },
  SS_BAJA: { title: "Seguridad Social: manual de baja en el Régimen Especial de Trabajadores Autónomos", url: "https://www.seg-social.es/descarga/es/MBajaRETA" },
} satisfies Record<string, ChecklistSource>;

export const CHECKLISTS: Checklist[] = [
  {
    id: "alta",
    title: "Alta de autónomo",
    intro: "Dos trámites, los dos antes de empezar la actividad: el alta censal en Hacienda (modelo 036) y el alta en el RETA de la Seguridad Social.",
    items: [
      {
        id: "alta-actividad",
        title: "Define tu actividad y su epígrafe del IAE",
        detail: "Las actividades empresariales y las profesionales están en secciones distintas de las tarifas, y eso decide, entre otras cosas, si tus clientes te retienen IRPF. Como persona física estás exento de pagar el IAE, pero el alta en el censo es obligatoria. Consulta qué es el [epígrafe del IAE](/glosario/epigrafe-iae/).",
        when: "Antes de presentar el 036",
        where: "Tarifas del IAE (Agencia Tributaria)",
        source: SRC.AEAT036_ALTA,
        link: { href: "/glosario/epigrafe-iae/", label: "Epígrafe del IAE" },
      },
      {
        id: "alta-036",
        title: "Presenta el modelo 036 de alta en Hacienda",
        detail: "Indicas la fecha de inicio, el epígrafe, el domicilio de la actividad, el régimen del IVA y el método de estimación del IRPF (directa o módulos). Esas decisiones fijan los modelos que presentarás después. El modelo 037 ya no existe: todo se hace con el 036.",
        when: "Antes de iniciar la actividad (art. 9 del Real Decreto 1065/2007)",
        where: "Sede electrónica de la Agencia Tributaria",
        source: SRC.RGAT,
        link: { href: "/modelos/modelo-036/", label: "Modelo 036: alta, modificación y baja" },
      },
      {
        id: "alta-reta",
        title: "Solicita el alta en el RETA",
        detail: "La solicitud se presenta antes de empezar la actividad y nunca antes de los 60 días naturales anteriores a la fecha prevista de inicio.",
        when: "Antes del inicio y, como pronto, 60 días naturales antes (art. 32.3.1.º del Real Decreto 84/1996)",
        where: "Import@ss (Seguridad Social)",
        source: SRC.RD84,
      },
      {
        id: "alta-base",
        title: "Comunica tu previsión de rendimientos y elige la base",
        detail: "Desde 2023 se cotiza por rendimientos netos reales: indicas una previsión y eliges una base dentro del tramo que te corresponde. Puedes cambiarla hasta seis veces al año y la Seguridad Social regulariza la diferencia cuando la Agencia Tributaria comunique tus rendimientos reales.",
        when: "En la solicitud de alta",
        where: "Import@ss (Seguridad Social)",
        source: SRC.LGSS,
        link: { href: "/cuota-autonomos/", label: "Calculadora de la cuota de autónomos" },
      },
      {
        id: "alta-tarifa-plana",
        title: "Si cumples los requisitos, pide la cuota reducida",
        detail: "La tarifa plana es para quien no ha estado de alta en el RETA en los dos años anteriores (tres si ya la disfrutó). Se pide en la misma solicitud de alta.",
        when: "En la solicitud de alta",
        where: "Import@ss (Seguridad Social)",
        source: SRC.LETA,
        link: { href: "/tarifa-plana-autonomos/", label: "Comprobador de la tarifa plana" },
      },
      {
        id: "alta-facturacion",
        title: "Prepara tu facturación y tus libros desde el primer día",
        detail: "Calcula el IVA y la retención de cada factura y registra tus ingresos y gastos desde el principio: los libros registro son la base de todos tus modelos.",
        when: "Antes de emitir tu primera factura",
        where: "Tu cuenta, en Ingresos y gastos",
        source: SRC.AEAT036_ALTA,
        link: { href: "/calculadora-factura/", label: "Calculadora de factura con IVA e IRPF" },
      },
      {
        id: "alta-plazos",
        title: "Apunta tus primeros plazos",
        detail: "Cada trimestre, el modelo 303 del IVA y, en estimación directa, el 130 del IRPF. Descarga el calendario con avisos a tu agenda.",
        when: "El primer trimestre en que hayas tenido actividad",
        where: "Calendario fiscal",
        source: SRC.AEAT036_ALTA,
        link: { href: "/calendario-fiscal/", label: "Calendario fiscal personalizado" },
      },
    ],
  },
  {
    id: "modificacion",
    title: "Cambios en tus datos censales",
    intro: "Un cambio de domicilio, de actividad, de régimen del IVA o de método del IRPF se comunica con una modificación del 036, no con una baja.",
    items: [
      {
        id: "mod-tipo",
        title: "Comprueba que es una modificación y no una baja",
        detail: "La baja es solo para quien cesa en todas sus actividades. Si dejas una actividad pero sigues con otra, o dejas de tener empleados pero sigues ejerciendo, presentas una modificación.",
        when: "Antes de presentar nada",
        where: "—",
        source: SRC.AEAT036_MODIF,
      },
      {
        id: "mod-036",
        title: "Presenta el modelo 036 de modificación",
        detail: "Marcas la casilla del cambio y rellenas solo las páginas que activa: domicilio fiscal (casilla 122, página 2A), actividad y locales (127, página 4), IVA (131, página 5), IRPF (132, página 6) o retenciones (136, página 7).",
        when: "Un mes desde el día siguiente a aquel en que se produce el cambio (arts. 9 a 11 del Real Decreto 1065/2007)",
        where: "Sede electrónica de la Agencia Tributaria",
        source: SRC.AEAT036_MODIF,
        link: { href: "/modelos/modelo-036/", label: "Casillas del modelo 036 por trámite" },
      },
      {
        id: "mod-sector",
        title: "Si abres un sector de actividad diferenciado, avísalo antes",
        detail: "Un nuevo sector diferenciado de actividad en el IVA se comunica antes de que empiece.",
        when: "Antes de que empiece esa actividad",
        where: "Sede electrónica de la Agencia Tributaria",
        source: SRC.AEAT036_MODIF,
      },
      {
        id: "mod-renuncia",
        title: "Si renuncias a un régimen del IVA o del IRPF, mira el plazo",
        detail: "Las renuncias y revocaciones suelen presentarse en diciembre y obligan como mínimo tres años. Comprueba el plazo del régimen concreto antes de renunciar.",
        when: "Generalmente en diciembre",
        where: "Sede electrónica de la Agencia Tributaria",
        source: SRC.AEAT036_MODIF,
      },
      {
        id: "mod-reta",
        title: "Ajusta tu base de cotización si tus rendimientos han cambiado",
        detail: "Puedes cambiar la base hasta seis veces al año. Si cotizas por debajo de lo que te corresponde, la regularización de la Seguridad Social te reclamará la diferencia.",
        when: "Cuando cambien tus rendimientos previstos",
        where: "Import@ss (Seguridad Social)",
        source: SRC.LGSS,
        link: { href: "/cuota-autonomos/", label: "Calculadora de la cuota de autónomos" },
      },
      {
        id: "mod-calendario",
        title: "Revisa tu calendario fiscal",
        detail: "Cambiar de régimen o tener trabajadores o un local alquilado cambia los modelos que presentas. Actualiza tu perfil para ver los plazos que te corresponden.",
        when: "Tras presentar la modificación",
        where: "Calendario fiscal",
        source: SRC.AEAT036_MODIF,
        link: { href: "/calendario-fiscal/", label: "Calendario fiscal personalizado" },
      },
    ],
  },
  {
    id: "baja",
    title: "Baja de autónomo",
    intro: "Otros dos trámites, con plazos cortos: la baja en el RETA (seis días naturales) y la baja censal en Hacienda (un mes). Después, las últimas declaraciones.",
    items: [
      {
        id: "baja-fecha",
        title: "Fija la fecha de cese y emite las últimas facturas",
        detail: "Lo que cobres después por trabajos anteriores sigue siendo rendimiento de tu actividad. Indica en los trámites la fecha real en que dejaste la actividad.",
        when: "Antes del cese",
        where: "—",
        source: SRC.AEAT036_BAJA,
      },
      {
        id: "baja-reta",
        title: "Solicita la baja en el RETA",
        detail: "Si la comunicas tarde, puedes tener que seguir cotizando hasta que la Seguridad Social conozca el cese. Las tres primeras bajas de cada año natural solicitadas en plazo tienen efectos desde el día del cese.",
        when: "Seis días naturales siguientes al cese (art. 32.3.2.º del Real Decreto 84/1996, vigente desde el 1 de agosto de 2026)",
        where: "Import@ss (Seguridad Social)",
        source: SRC.SS_BAJA,
        link: { href: "/baja-autonomo/", label: "Guía de baja de autónomo" },
      },
      {
        id: "baja-036",
        title: "Presenta el modelo 036 de baja en Hacienda",
        detail: "Marcas la casilla 150 (baja en el censo de empresarios, profesionales y retenedores) y la causa y la fecha efectiva (casillas 151 y 152).",
        when: "Un mes desde el día siguiente al cese (art. 11 del Real Decreto 1065/2007)",
        where: "Sede electrónica de la Agencia Tributaria",
        source: SRC.AEAT036_BAJA,
        link: { href: "/modelos/modelo-036/", label: "Modelo 036: alta, modificación y baja" },
      },
      {
        id: "baja-ultimo-trimestre",
        title: "Presenta el 303 y el 130 del trimestre del cese",
        detail: "Las declaraciones del trimestre en que cesas se presentan en su plazo normal.",
        when: "Plazo normal del trimestre del cese",
        where: "Sede electrónica de la Agencia Tributaria",
        source: SRC.AEAT036_BAJA,
        link: { href: "/calendario-fiscal/", label: "Calendario fiscal" },
      },
      {
        id: "baja-anuales",
        title: "No olvides los resúmenes anuales",
        detail: "En enero, el resumen anual del IVA (modelo 390), salvo exoneración, y en febrero el modelo 347 si superaste el umbral con algún cliente o proveedor.",
        when: "Enero (390) y febrero (347) del año siguiente",
        where: "Sede electrónica de la Agencia Tributaria",
        source: SRC.AEAT036_BAJA,
      },
      {
        id: "baja-renta",
        title: "Incluye tus rendimientos hasta la baja en la renta",
        detail: "Los rendimientos de la actividad hasta el cese van en la declaración de la renta del año.",
        when: "Campaña de la renta del año siguiente",
        where: "Sede electrónica de la Agencia Tributaria",
        source: SRC.AEAT036_BAJA,
      },
      {
        id: "baja-documentacion",
        title: "Guarda la documentación cuatro años",
        detail: "Conserva facturas, libros y justificantes durante el plazo de prescripción de cuatro años, contado desde que termina el plazo de cada declaración.",
        when: "Cuatro años (art. 66 de la Ley General Tributaria)",
        where: "Tu archivo o tu cuenta",
        source: SRC.LGT,
      },
    ],
  },
];

export function checklistItemCount(): number {
  return CHECKLISTS.reduce((n, c) => n + c.items.length, 0);
}
