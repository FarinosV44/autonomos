/**
 * Epígrafes del IAE (Impuesto sobre Actividades Económicas) más habituales entre autónomos y profesionales.
 *
 * LISTA ORIENTATIVA, no exhaustiva ni oficial. Sirve para saber si tu actividad es profesional (sección 2.ª del IAE:
 * en general, tus clientes empresa te retienen IRPF en factura) o empresarial (sección 1.ª). El epígrafe que vale es
 * el que figura en tu alta (modelo 036/037): compruébalo ahí o en el buscador de actividades de la AEAT.
 *
 * Fuentes:
 *  - Real Decreto Legislativo 1175/1990, de 28 de septiembre, Tarifas e Instrucción del IAE (BOE-A-1990-23930):
 *    estructura en secciones 1.ª (empresariales), 2.ª (profesionales) y 3.ª (artísticas).
 *  - AEAT, «Buscador de actividades y sus obligaciones tributarias» (sede.agenciatributaria.gob.es/Sede/buscador-iae.html).
 *  - Sección 2.ª: códigos y rúbricas contrastados con el texto del BOE (2026-12-01). Sección 1.ª: códigos tomados de listados
 *    divulgativos y de la propia Tarifa; pendientes de contraste epígrafe a epígrafe por el equipo fiscal. Rúbricas abreviadas.
 *
 * El valor guardado en el perfil (`profiles.iae_code`, máx. 10 caracteres) es «{sección}-{código}», p. ej. «2-763».
 */

export type IaeKind = "profesional" | "empresarial";

export interface IaeEpigrafe {
  /** Valor guardado: «{sección}-{código}». */
  value: string;
  section: 1 | 2;
  /** Código del epígrafe tal como figura en las Tarifas (puede llevar decimales: 504.2). */
  code: string;
  label: string;
  kind: IaeKind;
}

const e = (section: 1 | 2, code: string, label: string): IaeEpigrafe => ({ value: `${section}-${code}`, section, code, label, kind: section === 2 ? "profesional" : "empresarial" });

export const IAE_SOURCE_NOTE =
  "Lista orientativa: los códigos y su clasificación (profesional o empresarial) deben coincidir con tu alta censal (modelo 036/037). Compruébalo en el buscador de actividades de la AEAT o con tu gestor.";

export const IAE_SOURCES = [
  { title: "Real Decreto Legislativo 1175/1990: Tarifas e Instrucción del IAE (BOE)", url: "https://www.boe.es/buscar/act.php?id=BOE-A-1990-23930" },
  { title: "AEAT: buscador de actividades y sus obligaciones tributarias", url: "https://sede.agenciatributaria.gob.es/Sede/buscador-iae.html" },
] as const;

/** Valores para quien no encuentra su epígrafe: solo se guarda el tipo de actividad. */
export const IAE_OTHER_PROFESSIONAL = "2-otra";
export const IAE_OTHER_BUSINESS = "1-otra";

export const IAE_EPIGRAFES: readonly IaeEpigrafe[] = [
  // Sección 2.ª — profesionales
  e(2, "731", "Abogados"),
  e(2, "741", "Economistas"),
  e(2, "722", "Gestores administrativos"),
  e(2, "723", "Administradores de fincas"),
  e(2, "726", "Graduados sociales"),
  e(2, "751", "Profesionales de publicidad y relaciones públicas"),
  e(2, "763", "Programadores y analistas de informática"),
  e(2, "774", "Traductores e intérpretes"),
  e(2, "432", "Decoradores-diseñadores de interiores"),
  e(2, "744", "Diplomados en Ciencias Empresariales"),
  e(2, "747", "Auditores de cuentas y censores jurados de cuentas"),
  e(2, "762", "Doctores, licenciados e ingenieros en informática"),
  e(2, "764", "Diplomados en informática"),
  e(2, "776", "Licenciados en Ciencias Políticas y Sociales, psicólogos, antropólogos, historiadores y similares"),
  e(2, "831", "Médicos de medicina general"),
  e(2, "832", "Médicos especialistas"),
  e(2, "834", "Odontólogos"),
  e(2, "311", "Ingenieros industriales y textiles"),
  e(2, "799", "Otros profesionales de actividades financieras, jurídicas, de seguros y de alquileres"),
  e(2, "826", "Personal docente de enseñanzas diversas"),
  e(2, "836", "Ayudantes técnicos sanitarios y fisioterapeutas"),
  e(2, "839", "Masajistas, dietistas y auxiliares de enfermería"),
  e(2, "863", "Periodistas y otros profesionales de la información"),
  e(2, "864", "Escritores y guionistas"),
  e(2, "887", "Maquilladores y esteticistas"),
  e(2, "899", "Otros profesionales de los servicios de esta división"),
  { value: IAE_OTHER_PROFESSIONAL, section: 2, code: "otra", label: "Otra actividad profesional (sección 2.ª)", kind: "profesional" },
  // Sección 1.ª — empresariales
  e(1, "501.1", "Construcción completa, reparación y conservación de edificaciones"),
  e(1, "504.1", "Instalaciones eléctricas"),
  e(1, "504.2", "Instalaciones de fontanería"),
  e(1, "505.6", "Pintura y revestimientos de edificios y locales"),
  e(1, "651.2", "Comercio al por menor de prendas de vestir y tocado"),
  e(1, "659.4", "Comercio al por menor de libros, papelería y bellas artes"),
  e(1, "659.9", "Comercio al por menor de otros productos no especificados"),
  e(1, "665", "Comercio al por menor por correo o catálogo"),
  e(1, "673.2", "Otros cafés y bares"),
  e(1, "721.2", "Transporte por autotaxis"),
  e(1, "722", "Transporte de mercancías por carretera"),
  e(1, "843.1", "Servicios técnicos de ingeniería"),
  e(1, "843.2", "Servicios técnicos de arquitectura y urbanismo"),
  e(1, "844", "Servicios de publicidad, relaciones públicas y similares"),
  e(1, "849.7", "Servicios de gestión administrativa"),
  e(1, "849.9", "Otros servicios independientes n.c.o.p."),
  e(1, "861.2", "Alquiler de locales industriales y otros alquileres n.c.o.p."),
  e(1, "933.9", "Otras enseñanzas: idiomas, preparación de exámenes y similares"),
  e(1, "967.2", "Escuelas y servicios de perfeccionamiento del deporte"),
  e(1, "972.1", "Servicios de peluquería de señora y caballero"),
  e(1, "972.2", "Institutos de belleza y gabinetes de estética"),
  e(1, "973.1", "Servicios fotográficos"),
  e(1, "979.9", "Otros servicios personales n.c.o.p."),
  e(1, "999", "Otros servicios n.c.o.p."),
  { value: IAE_OTHER_BUSINESS, section: 1, code: "otra", label: "Otra actividad empresarial (sección 1.ª)", kind: "empresarial" },
];

const BY_VALUE = new Map(IAE_EPIGRAFES.map((x) => [x.value, x]));

export function findEpigrafe(value: string | null | undefined): IaeEpigrafe | undefined {
  return value ? BY_VALUE.get(value) : undefined;
}

/** Tipo de actividad de un valor guardado; profesional por defecto (lo más habitual y lo que obliga a revisar la retención). */
export function iaeKind(value: string | null | undefined): IaeKind {
  const f = findEpigrafe(value);
  if (f) return f.kind;
  return value?.startsWith("1-") ? "empresarial" : "profesional";
}

export function epigrafeLabel(x: IaeEpigrafe): string {
  return x.code === "otra" ? x.label : `${x.code} · ${x.label}`;
}
