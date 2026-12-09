import { PLANS, type PlanId, type PlanLimits } from "./pricing";

/**
 * MATRIZ de funciones por plan de /precios/ (y de la pestaña «Plan y suscripción»).
 *
 * REGLA (vinculante, la comprueba tests/unit/plan-matrix.test.ts): la matriz solo presenta como DISPONIBLE lo que existe
 * hoy en el código. Cada fila declara lo que el plan incluirá (`cells`) y, aparte, si la función está construida (`built`,
 * con la prueba en `evidence`). Una fila no construida NUNCA se pinta con tic ni con un límite: sale «Próximamente» en
 * todos los planes que la llevarán. Para abrir una fila, se construye la función y se cambia `built` a `true` con su prueba.
 */
export type RawCell = { k: "yes" } | { k: "no" } | { k: "text"; t: string } | { k: "service" };

/** Lo que se pinta. `soon` y `service` nunca llevan tic. */
export type CellState = "yes" | "no" | "limit" | "soon" | "service";
export interface ResolvedCell {
  state: CellState;
  /** Texto visible junto al símbolo (límites). */
  text?: string;
  /** Texto para lectores de pantalla y para la versión móvil. */
  label: string;
}

export type Limits = Record<PlanId, PlanLimits>;
export type MatrixGroup = "basicos" | "ia" | "gestion" | "optimizacion" | "integraciones" | "servicio";

export const MATRIX_GROUPS: { id: MatrixGroup; label: string }[] = [
  { id: "basicos", label: "Lo básico" },
  { id: "ia", label: "Documentos e IA" },
  { id: "gestion", label: "Gestión fiscal" },
  { id: "optimizacion", label: "Optimización" },
  { id: "integraciones", label: "Integraciones con tu IA" },
  { id: "servicio", label: "Servicio profesional (bajo encargo)" },
];

/**
 * `true` = existe; `"assistant"` = existe pero solo si el asistente está activado en el entorno (ASSISTANT_ENABLED);
 * `"documents"` = existe pero solo si la lectura de documentos con IA está activada (DOCUMENT_AI_ENABLED).
 */
export type Built = boolean | "assistant" | "documents";

export interface MatrixRow {
  id: string;
  label: string;
  hint?: string;
  group: MatrixGroup;
  built: Built;
  /** Dónde está en el código (o por qué no existe todavía). */
  evidence: string;
  cells: (l: Limits) => Record<PlanId, RawCell>;
}

const yes: RawCell = { k: "yes" };
const no: RawCell = { k: "no" };
const text = (t: string): RawCell => ({ k: "text", t });
const from = (min: PlanId): Record<PlanId, RawCell> => {
  const order: PlanId[] = ["free", "digital", "pro", "profesional"];
  return Object.fromEntries(order.map((p) => [p, order.indexOf(p) >= order.indexOf(min) ? yes : no])) as Record<PlanId, RawCell>;
};
const perPlan = (l: Limits, f: (x: PlanLimits, p: PlanId) => RawCell): Record<PlanId, RawCell> => Object.fromEntries(PLANS.map((p) => [p.id, f(l[p.id], p.id)])) as Record<PlanId, RawCell>;

/** Número con separador de miles y unidad de almacenamiento legible. */
export function formatStorage(mb: number): string {
  return mb >= 1024 ? `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 }).format(mb / 1024)} GB` : `${mb} MB`;
}
const count = (n: number | null, unit = "") => (n === null ? "Sin límite" : `${new Intl.NumberFormat("es-ES").format(n)}${unit}`);

export const MATRIX_ROWS: MatrixRow[] = [
  { id: "calculadoras", label: "Calculadoras", hint: "IRPF, IVA, cuota de autónomos, modelos 130 y 303…", group: "basicos", built: true, evidence: "src/content/tools.ts + /calculadoras/", cells: () => from("free") },
  { id: "calendario", label: "Calendario fiscal", hint: "Plazos según tu situación y en tu agenda (.ics)", group: "basicos", built: true, evidence: "/calendario-fiscal/ y /api/calendario", cells: () => from("free") },
  {
    id: "simulaciones",
    label: "Simulaciones guardadas",
    group: "basicos",
    built: true,
    evidence: "src/app/app/simulaciones; tope por plan en src/server/billing/limits.ts",
    cells: (l) => perPlan(l, (x) => text(count(x.savedSimulations))),
  },
  {
    id: "operaciones",
    label: "Operaciones manuales",
    hint: "Ingresos y gastos dados de alta a mano",
    group: "basicos",
    built: true,
    evidence: "createInvoice en src/app/app/actions.ts; tope mensual en src/server/billing/limits.ts",
    cells: (l) => perPlan(l, (x) => text(x.manualOperationsPerMonth === null ? "Sin límite" : `${x.manualOperationsPerMonth}/mes`)),
  },
  {
    id: "escaneos-ia",
    label: "Escaneos mediante IA",
    hint: "Lectura automática de facturas y tickets",
    group: "ia",
    built: "documents",
    evidence: "src/server/documents + /app/documentos/ (activo con DOCUMENT_AI_ENABLED=true y clave de Anthropic; docs/DOCUMENT-AI.md)",
    cells: (l) => perPlan(l, (x, p) => text(p === "free" ? `${x.aiDocumentsPerMonth} de prueba` : `${x.aiDocumentsPerMonth}/mes`)),
  },
  {
    id: "autocompletado",
    label: "Autocompletado documental",
    hint: "Rellena la factura con lo leído",
    group: "ia",
    built: "documents",
    evidence: "Revisión en /app/documentos/[id]/ con el formulario de alta relleno (activo con DOCUMENT_AI_ENABLED=true). En Gratis, los escaneos de prueba también rellenan la factura (decisión del 09/12/2026: es la prueba del producto)",
    cells: (l) => ({ ...from("digital"), free: text(`En los ${l.free.aiDocumentsPerMonth} de prueba`) }),
  },
  {
    id: "consultas-ia",
    label: "Consultas al asistente fiscal",
    hint: "Respuestas con fuentes y tus datos",
    group: "ia",
    built: "assistant",
    evidence: "src/server/assistant + /app/asistente/ (activo con ASSISTANT_ENABLED=true y clave de Anthropic)",
    cells: (l) => perPlan(l, (x) => text(`${new Intl.NumberFormat("es-ES").format(x.assistantMessagesPerMonth)}/mes`)),
  },
  {
    id: "almacenamiento",
    label: "Almacenamiento",
    hint: "Justificantes y documentos en tu cuenta",
    group: "ia",
    built: true,
    evidence: "bucket documents (core.sql) y subida de justificantes en src/app/app/trimestre/actions.ts",
    cells: (l) => perPlan(l, (x) => text(formatStorage(x.storageMb))),
  },
  { id: "csv", label: "Importación CSV", hint: "Formato AEAT y mapeo de columnas", group: "ia", built: true, evidence: "/app/importar/ (feature importador, plan Digital)", cells: () => from("digital") },
  { id: "libros", label: "Libros fiscales completos", hint: "Registro de ingresos y de gastos, exportables a CSV", group: "gestion", built: true, evidence: "/app/libros/ (feature libros) y /api/libros", cells: () => from("digital") },
  { id: "preparacion", label: "Preparación 303 y 130", hint: "Hoja de presentación casilla a casilla; la presentas tú", group: "gestion", built: true, evidence: "/app/impuestos/[modelo]/ (feature preparacion)", cells: () => from("digital") },
  { id: "reserva", label: "Reserva fiscal completa", hint: "Lo que es de Hacienda y lo que es tuyo", group: "gestion", built: true, evidence: "panel «Tu dinero frente a Hacienda» (feature panel)", cells: () => from("digital") },
  { id: "estimacion", label: "Estimación anual personalizada", hint: "Tu renta de autónomo con tus facturas", group: "gestion", built: true, evidence: "/app/renta/ (feature renta)", cells: () => from("digital") },
  { id: "amortizaciones", label: "Amortizaciones", hint: "Cuadro por bien, con su entrada en el 130 y en la renta", group: "gestion", built: true, evidence: "/app/informes/amortizaciones/ (feature amortizaciones, plan Pro) y motor calculateAmortization", cells: () => from("pro") },
  { id: "masiva", label: "Importación documental masiva", hint: "Hasta 50 fotos o PDF de una vez, en cola, con el cupo de lecturas a la vista", group: "gestion", built: true, evidence: "/app/documentos/escanear/ (feature masiva, plan Pro): BulkDocumentUploader sobre /api/documentos/subir; el servidor da a Pro 60 subidas por minuto y 500 por día frente a 10 y 30 (src/server/documents/volume.ts y config.ts)", cells: () => from("pro") },
  { id: "buzon", label: "Buzón de facturas", group: "gestion", built: false, evidence: "No existe el buzón de entrada de facturas por correo.", cells: () => from("pro") },
  { id: "conciliacion", label: "Conciliación bancaria", hint: "Sube el extracto (Norma 43 o CSV) y confirma qué factura cobra o paga cada movimiento", group: "gestion", built: true, evidence: "/app/conciliacion/ (feature conciliacion, plan Pro): lectores src/lib/bank, emparejamiento y confirm_bank_matches (20261202000500); sin conexión directa con el banco", cells: () => from("pro") },
  { id: "optimizacion", label: "Optimización fiscal", hint: "Decisiones 2027 con tus datos: módulos, SL, IVA anual", group: "optimizacion", built: true, evidence: "/app/decisiones/ (feature decisiones, plan Pro)", cells: () => from("pro") },
  { id: "tesoreria", label: "Predicción de tesorería", hint: "Tu saldo semana a semana las próximas 13 semanas: cobros, pagos, impuestos y cuota en su fecha", group: "optimizacion", built: true, evidence: "/app/tesoreria/ (feature tesoreria, plan Pro) y /api/informes/tesoreria (CSV): motor calculateCashForecast (0.16.0) con el saldo indicado, facturas pendientes, 303/130/111/115 en su plazo y cuota de autónomos; sin conexión con el banco", cells: () => from("pro") },
  { id: "mcp-publico", label: "MCP público", hint: "Calculadoras públicas para tu IA, sin cuenta", group: "integraciones", built: true, evidence: "/api/mcp (servidor MCP público, solo lectura) y /mcp/", cells: () => from("free") },
  {
    id: "mcp-privado",
    label: "MCP privado",
    hint: "Tu IA accede a tus datos con tu permiso",
    group: "integraciones",
    built: false,
    evidence: "/app/integraciones/ marca «Claves de API» como Próximamente; no hay MCP con sesión de usuario.",
    cells: (l) => perPlan(l, (x) => (x.mcpPrivate ? yes : no)),
  },
  {
    id: "revision",
    label: "Revisión profesional",
    hint: "Una persona revisa tus trimestrales",
    group: "servicio",
    built: true,
    evidence: "Servicio abierto: solicitud en /con-asesor/ (tabla advisory_requests), hoja de encargo con Praetoria Abogados (src/content/provider.ts).",
    cells: () => ({ free: no, digital: no, pro: no, profesional: { k: "service" } }),
  },
  {
    id: "presentacion",
    label: "Presentación tributaria",
    hint: "Niveles Completo y Avanzado, con tu autorización",
    group: "servicio",
    built: true,
    evidence: "Con hoja de encargo y tu autorización (apoderamiento ante la AEAT): servicios activos de src/content/services.ts.",
    cells: () => ({ free: no, digital: no, pro: no, profesional: { k: "service" } }),
  },
];

const rowBuilt = (row: MatrixRow, opts: { assistantEnabled: boolean; documentAiEnabled?: boolean }): boolean =>
  row.built === "assistant" ? opts.assistantEnabled : row.built === "documents" ? Boolean(opts.documentAiEnabled) : row.built;

function resolveCell(raw: RawCell, built: boolean, rowLabel: string): ResolvedCell {
  if (raw.k === "no") return { state: "no", label: "No incluido" };
  // Sin construir: nunca tic ni límite. Un servicio profesional se distingue de una función de software por la etiqueta.
  if (!built) return raw.k === "service" ? { state: "service", text: "Bajo encargo · próximamente", label: "Bajo encargo, próximamente" } : { state: "soon", text: "Próximamente", label: `${rowLabel}: próximamente` };
  if (raw.k === "yes") return { state: "yes", label: "Incluido" };
  if (raw.k === "text") return { state: "limit", text: raw.t, label: raw.t };
  return { state: "service", text: "Bajo encargo", label: "Bajo encargo" };
}

export interface ResolvedRow {
  id: string;
  label: string;
  hint?: string;
  group: MatrixGroup;
  built: boolean;
  cells: Record<PlanId, ResolvedCell>;
}

/** La matriz lista para pintar, con los límites efectivos (código o los ajustados en /admin/planes/). */
export function buildMatrix(limits: Limits, opts: { assistantEnabled: boolean; documentAiEnabled?: boolean }): ResolvedRow[] {
  return MATRIX_ROWS.map((row) => {
    const built = rowBuilt(row, opts);
    const raw = row.cells(limits);
    const cells = Object.fromEntries(PLANS.map((p) => [p.id, resolveCell(raw[p.id], built, row.label)])) as Record<PlanId, ResolvedCell>;
    return { id: row.id, label: row.label, hint: row.hint, group: row.group, built, cells };
  });
}

/** Límites por defecto del código, por plan. */
export function defaultLimits(): Limits {
  return Object.fromEntries(PLANS.map((p) => [p.id, p.limits])) as Limits;
}
