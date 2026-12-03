/**
 * Base de conocimiento fiscal revisable. Cada entrada es texto propio con fuentes
 * oficiales y estado normativo explícito. Es la fuente del asistente (RAG) y de las
 * herramientas MCP `search_tax_regulations` y `get_tax_regime_information`.
 * Nunca se mezcla con documentos de clientes.
 */

export type NormStatus = "vigente" | "publicada_pendiente_convalidacion" | "proyecto" | "anteproyecto" | "propuesta" | "derogada";

export interface KnowledgeEntry {
  id: string;
  title: string;
  kind: "regimen" | "obligacion" | "concepto" | "reforma";
  summary: string;
  body: string[];
  status: NormStatus;
  /** Ejercicios a los que aplica. */
  years: number[];
  sources: Array<{ title: string; url: string }>;
  tags: string[];
  updatedAt: string;
  reviewStatus: "pending_professional_review" | "professionally_reviewed";
}

const BOE = (id: string) => `https://www.boe.es/buscar/act.php?id=${id}`;

export const KNOWLEDGE: KnowledgeEntry[] = [
  {
    id: "estimacion-directa-simplificada",
    title: "Estimación directa simplificada (IRPF)",
    kind: "regimen",
    summary: "Régimen por defecto de los autónomos con un importe neto de la cifra de negocios inferior a 600.000 €: tributan por ingresos menos gastos reales, con una deducción adicional por gastos de difícil justificación.",
    body: [
      "Se aplica salvo renuncia o salvo que el conjunto de actividades supere 600.000 € de cifra de negocios en el año anterior.",
      "Rendimiento neto = ingresos computables - gastos deducibles - provisiones y gastos de difícil justificación (5 % con un máximo de 2.000 € en 2025; en 2026, 10 % con un máximo de 3.000 € según el RDL 43/2026, pendiente de convalidación).",
      "Obliga a llevar libros registro de ventas e ingresos, compras y gastos, y bienes de inversión, y a presentar el modelo 130 trimestral, salvo en actividades profesionales en las que al menos el 70 % de los ingresos del año anterior haya tenido retención (art. 109.2 del Reglamento del IRPF).",
    ],
    status: "vigente",
    years: [2025, 2026],
    sources: [
      { title: "Ley 35/2006 del IRPF, art. 30", url: BOE("BOE-A-2006-20764") },
      { title: "Reglamento del IRPF, arts. 28 y 30", url: BOE("BOE-A-2007-6820") },
    ],
    tags: ["irpf", "autonomo", "regimen", "gastos", "eds"],
    updatedAt: "2026-11-30",
    reviewStatus: "pending_professional_review",
  },
  {
    id: "cotizacion-ingresos-reales",
    title: "Cotización de autónomos por ingresos reales",
    kind: "regimen",
    summary: "Desde 2023 la cuota de autónomos depende del rendimiento neto previsto, en 15 tramos con base mínima y máxima, y se regulariza al año siguiente.",
    body: [
      "Rendimiento computable = rendimiento neto + cuotas de Seguridad Social - 7 % de gastos genéricos (3 % para autónomos societarios). Se divide entre 12 para elegir tramo.",
      "Tipo total: 31,4 % en 2025 y 31,5 % en 2026 (incluye el Mecanismo de Equidad Intergeneracional). En 2026 los tramos y las bases mínimas se mantienen como en 2025 (Orden PJC/297/2026).",
      "La base puede cambiarse hasta seis veces al año. La regularización se hace con los rendimientos que comunica la AEAT.",
    ],
    status: "vigente",
    years: [2025, 2026],
    sources: [
      { title: "LGSS, arts. 305 y 308", url: BOE("BOE-A-2015-11724") },
      { title: "Real Decreto-ley 13/2022", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2022-12482" },
    ],
    tags: ["reta", "cuota", "autonomo", "seguridad social", "tramos"],
    updatedAt: "2026-11-30",
    reviewStatus: "pending_professional_review",
  },
  {
    id: "iva-regimen-general",
    title: "IVA: régimen general y modelo 303",
    kind: "obligacion",
    summary: "Quien realiza entregas de bienes o prestaciones de servicios sujetas repercute IVA a sus clientes y lo liquida trimestralmente descontando el IVA soportado deducible.",
    body: [
      "Tipos: general 21 %, reducido 10 % y superreducido 4 %. Algunas actividades están exentas (sanitarias, educativas, ciertos servicios financieros e inmobiliarios).",
      "Plazos: del 1 al 20 de abril, julio y octubre, y hasta el 30 de enero el cuarto trimestre, que va acompañado del resumen anual (modelo 390).",
      "El IVA soportado solo es deducible si está documentado en factura completa y afecto a la actividad. Los saldos negativos se compensan; la devolución se pide en el último periodo del año salvo inscripción en el REDEME.",
    ],
    status: "vigente",
    years: [2025, 2026],
    sources: [
      { title: "Ley 37/1992 del IVA", url: BOE("BOE-A-1992-28740") },
      { title: "AEAT: Modelo 303", url: "https://sede.agenciatributaria.gob.es/Sede/procedimientoini/G414.shtml" },
    ],
    tags: ["iva", "303", "390", "trimestral"],
    updatedAt: "2026-11-30",
    reviewStatus: "pending_professional_review",
  },
  {
    id: "regimen-anual-iva-2027",
    title: "Régimen anual de IVA para personas físicas desde 2027",
    kind: "reforma",
    summary: "El RDL 43/2026 crea, a partir de 2027, un régimen de liquidación anual del IVA para empresarios personas físicas con cifra de negocios de hasta 85.000 €, con pagos a cuenta domiciliados.",
    body: [
      "Según el texto publicado, la liquidación sería anual con tres pagos a cuenta domiciliados (20 de abril, 20 de julio y 20 de octubre).",
      "No es la franquicia de IVA de la Directiva (UE) 2020/285, que España no ha transpuesto todavía.",
      "El real decreto-ley está publicado en el BOE pero pendiente de convalidación por el Congreso: si no se convalida, decae.",
    ],
    status: "publicada_pendiente_convalidacion",
    years: [2027],
    sources: [{ title: "BOE de 25 de noviembre de 2026: Real Decreto-ley 43/2026", url: "https://www.boe.es/diario_boe/" }],
    tags: ["iva", "reforma", "2027", "franquicia", "autonomo"],
    updatedAt: "2026-11-30",
    reviewStatus: "pending_professional_review",
  },
  {
    id: "modelo-130-2027",
    title: "Cambios previstos en el modelo 130 para 2027",
    kind: "reforma",
    summary: "El RDL 43/2026 prevé un pago fraccionado del 19 % (en lugar del 20 %) para quienes facturaron menos de 250.000 € el año anterior y un método opcional de tipo medio.",
    body: [
      "También introduce una exoneración para quienes tuvieron cifra de negocios inferior a 85.000 € y resultado negativo en la última declaración.",
      "Pendiente de convalidación. El motor fiscal mantiene el 20 % hasta que la norma sea definitiva.",
    ],
    status: "publicada_pendiente_convalidacion",
    years: [2027],
    sources: [{ title: "BOE de 25 de noviembre de 2026: Real Decreto-ley 43/2026", url: "https://www.boe.es/diario_boe/" }],
    tags: ["130", "irpf", "reforma", "2027"],
    updatedAt: "2026-11-30",
    reviewStatus: "pending_professional_review",
  },
  {
    id: "verifactu",
    title: "VERI*FACTU: sistemas informáticos de facturación",
    kind: "obligacion",
    summary: "El Reglamento de sistemas informáticos de facturación (RD 1007/2023) obliga a usar software que garantice la integridad y trazabilidad de las facturas. Su entrada en vigor se ha aplazado varias veces.",
    body: [
      "Tras el RDL 43/2026 la obligación queda vinculada al calendario de la factura electrónica B2B (RD 238/2026). Con la orden en vigor desde el 6 de octubre de 2026, el plazo resultante sería octubre de 2028 (cálculo propio, no fecha literal de la norma).",
      "Las fechas anteriores (2026 y luego 1 de enero y 1 de julio de 2027) han quedado sustituidas. Comprueba siempre la situación vigente antes de decidir.",
    ],
    status: "publicada_pendiente_convalidacion",
    years: [2026, 2027, 2028],
    sources: [
      { title: "Real Decreto 1007/2023", url: "https://www.boe.es/buscar/act.php?id=BOE-A-2023-24840" },
      { title: "AEAT: Sistemas informáticos de facturación y VERI*FACTU", url: "https://sede.agenciatributaria.gob.es/Sede/iva/sistemas-informaticos-facturacion-verifactu.html" },
    ],
    tags: ["verifactu", "facturacion", "software", "factura electronica"],
    updatedAt: "2026-11-30",
    reviewStatus: "pending_professional_review",
  },
  {
    id: "gastos-deducibles-autonomo",
    title: "Requisitos para deducir un gasto como autónomo",
    kind: "concepto",
    summary: "Un gasto es deducible en el IRPF si está vinculado a la actividad, justificado con factura, registrado en los libros y devengado en el ejercicio.",
    body: [
      "Afectación: debe estar relacionado con la obtención de ingresos. Los bienes de uso mixto (vehículo, vivienda) tienen reglas específicas y a menudo solo se deduce una parte.",
      "Justificación: factura completa a tu nombre con NIF; el ticket simplificado no basta para deducir el IVA.",
      "Suministros de la vivienda donde trabajas: 30 % de la proporción de metros afectos. Manutención: hasta 26,67 € al día en España (53,34 € en el extranjero), pagada por medios electrónicos en establecimientos de restauración.",
      "Ante la duda, el gasto no debe registrarse como deducible hasta revisarlo.",
    ],
    status: "vigente",
    years: [2025, 2026],
    sources: [
      { title: "Ley 35/2006 del IRPF, art. 30", url: BOE("BOE-A-2006-20764") },
      { title: "AEAT: Manual práctico de Renta, rendimientos de actividades económicas", url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos.html" },
    ],
    tags: ["gastos", "deducible", "autonomo", "irpf", "factura", "suministros", "dietas"],
    updatedAt: "2026-11-30",
    reviewStatus: "pending_professional_review",
  },
];

function normalize(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Búsqueda léxica simple y determinista (BM25 ligero sobre título, tags, resumen y cuerpo). */
export function searchKnowledge(query: string, limit = 5): Array<KnowledgeEntry & { score: number }> {
  const terms = normalize(query).split(/[^a-z0-9*]+/).filter((t) => t.length > 1);
  if (!terms.length) return [];
  return KNOWLEDGE.map((e) => {
    const title = normalize(e.title);
    const tags = normalize(e.tags.join(" "));
    const text = normalize(`${e.summary} ${e.body.join(" ")}`);
    let score = 0;
    for (const t of terms) {
      if (title.includes(t)) score += 3;
      if (tags.includes(t)) score += 2;
      if (text.includes(t)) score += 1;
    }
    return { ...e, score };
  })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}

export function getKnowledge(id: string): KnowledgeEntry | undefined {
  return KNOWLEDGE.find((e) => e.id === id);
}
