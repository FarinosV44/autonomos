import "server-only";
import { CALCULATORS, ENGINE_VERSION, SUPPORTED_YEARS, getCalculator, type FiscalYear } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { SITE } from "@/content/site";
import { TOOLS, toolPath } from "@/content/tools";
import { sanitizeSources, type AssistantSource } from "@/lib/assistant/shared";
import { madridIso } from "@/lib/madrid-date";
import { loadAccount, relevantDeadlines, summarize, type ProfileRow } from "@/server/account";
import { calculatorCatalogText } from "./calculator-signatures";
import { absoluteSiteUrl, searchContent } from "./search";
import type { ToolDefinition } from "./types";

/**
 * Herramientas del asistente (todas en servidor). Solo LEEN, salvo `hablar_con_asesor`, que abre un expediente a
 * nombre del usuario de la sesión. Cada entrada se valida con zod ANTES de ejecutar nada, aunque el API ya garantice
 * el esquema (strict: true): la entrada es salida del modelo y no se da por buena.
 */

export interface ToolContext {
  /** Cliente de SESIÓN (RLS): las herramientas nunca ven datos de otro usuario. */
  supabase: SupabaseClient;
  userId: string;
  now: Date;
}

export interface ToolOutcome {
  /** JSON que recibe el modelo como tool_result. */
  content: string;
  isError: boolean;
  /** Fuentes oficiales en las que se basa la cifra: se muestran siempre bajo la respuesta. */
  sources: AssistantSource[];
  /** Páginas propias: se muestran solo si la respuesta las cita. */
  pages: AssistantSource[];
}

export const TOOL_LABELS: Record<string, string> = {
  buscar_contenido: "Buscando en nuestras guías",
  calcular: "Calculando con el motor fiscal",
  calendario: "Revisando tus plazos",
  hablar_con_asesor: "Enviando tu consulta a un asesor",
  mis_datos: "Consultando tus cifras",
};

export const CASE_SERVICE_ID = "asistente-fiscal";
/**
 * Expedientes que un cliente puede abrir en 24 horas (por cualquier camino). Lo aplica la base de datos de forma atómica
 * (disparador cases_client_daily_limit, migración 20261201000700); aquí solo se documenta y se prueba que coincide.
 */
export const MAX_CASES_PER_DAY = 3;
const MAX_TOOL_RESULT_CHARS = 14_000;

const CALCULATOR_IDS = CALCULATORS.map((c) => c.id) as [string, ...string[]];
const YEARS = [...SUPPORTED_YEARS] as number[];

/** Esquemas de entrada (los mismos que se anuncian al modelo). */
export const TOOL_INPUTS = {
  buscar_contenido: z.object({ consulta: z.string().trim().min(2).max(300) }).strict(),
  calcular: z.object({ calculadora: z.enum(CALCULATOR_IDS), datos: z.string().max(20_000) }).strict(),
  calendario: z.object({ cuantos: z.union([z.literal(3), z.literal(6), z.literal(12)]) }).strict(),
  hablar_con_asesor: z.object({ resumen: z.string().trim().min(20).max(2000), motivo: z.enum(["peticion_usuario", "revision_profesional"]) }).strict(),
  mis_datos: z.object({ ejercicio: z.number().int().refine((y) => YEARS.includes(y), "Ejercicio no disponible") }).strict(),
} as const;

export type ToolName = keyof typeof TOOL_INPUTS;

const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: "object" as const, properties, required, additionalProperties: false as const });

function buildDefinitions(): readonly ToolDefinition[] {
  const defs: ToolDefinition[] = [
    {
      name: "buscar_contenido",
      description:
        "Busca en las guías, calculadoras, modelos y glosario de Asesoría Fiscal Digital. Devuelve título, URL y un extracto de cada página pertinente. Úsala para explicar conceptos y para enlazar nuestras páginas; cita la URL de las que uses.",
      strict: true,
      input_schema: obj({ consulta: { type: "string", description: "Palabras clave o pregunta en español (2 a 300 caracteres)." } }, ["consulta"]),
    },
    {
      name: "calcular",
      description: [
        "Ejecuta una calculadora del motor fiscal de Asesoría Fiscal Digital (determinista, versionado y con fuentes oficiales) y devuelve el resultado, el desglose, las hipótesis, las limitaciones y las fuentes (BOE, AEAT, Seguridad Social). Úsala para CUALQUIER cifra fiscal: no hagas las cuentas tú.",
        "`datos` es un objeto JSON en forma de texto con la entrada de la calculadora elegida, según su firma («?» = opcional; «= valor» = valor por defecto). Importes en euros con punto decimal.",
        "Calculadoras:",
        calculatorCatalogText(),
      ].join("\n"),
      strict: true,
      input_schema: obj(
        {
          calculadora: { type: "string", enum: CALCULATOR_IDS, description: "Identificador de la calculadora." },
          datos: { type: "string", description: "Entrada en JSON, por ejemplo {\"fiscalYear\":2026,\"quarter\":1,\"sales\":[{\"base\":1000,\"rate\":21}]}" },
        },
        ["calculadora", "datos"],
      ),
    },
    {
      name: "calendario",
      description:
        "Próximos plazos fiscales del usuario conectado según su perfil (autónomo o sociedad, régimen de IRPF, trabajadores, alquiler de local, operaciones intracomunitarias), con fecha, modelo y periodo. Las fechas ya están trasladadas al siguiente día hábil nacional.",
      strict: true,
      input_schema: obj({ cuantos: { type: "integer", enum: [3, 6, 12], description: "Número de plazos." } }, ["cuantos"]),
    },
    {
      name: "hablar_con_asesor",
      description:
        "Envía la consulta del usuario a un asesor humano de Asesoría Fiscal Digital (abre un expediente a su nombre). Úsala solo cuando el usuario lo pida o acepte tu propuesta. Escribe en `resumen` la duda y los datos relevantes de la conversación, sin datos identificativos.",
      strict: true,
      input_schema: obj(
        {
          resumen: { type: "string", description: "Resumen de la consulta para el asesor (20 a 2000 caracteres)." },
          motivo: { type: "string", enum: ["peticion_usuario", "revision_profesional"], description: "peticion_usuario si lo ha pedido; revision_profesional si el caso necesita un profesional y el usuario ha aceptado." },
        },
        ["resumen", "motivo"],
      ),
    },
    {
      name: "mis_datos",
      description:
        "Cifras agregadas del usuario conectado calculadas por el motor con sus facturas confirmadas: ingresos, gastos y rendimiento del año, resumen por trimestre, 303 y 130 del trimestre en curso, reserva para Hacienda y próximos plazos con importe estimado. No incluye nombres, NIF ni facturas sueltas.",
      strict: true,
      input_schema: obj({ ejercicio: { type: "integer", enum: YEARS, description: "Ejercicio fiscal." } }, ["ejercicio"]),
    },
  ];
  defs.sort((a, b) => a.name.localeCompare(b.name));
  return Object.freeze(defs.map((d) => Object.freeze(d)));
}

let definitions: readonly ToolDefinition[] | null = null;

/** Definiciones congeladas y en orden estable (por nombre): forman parte del prefijo cacheado. */
export function toolDefinitions(): readonly ToolDefinition[] {
  definitions ??= buildDefinitions();
  return definitions;
}

const json = (v: unknown) => JSON.stringify(v);
const fail = (message: string): ToolOutcome => ({ content: json({ error: message }), isError: true, sources: [], pages: [] });
const eur = (cents: number) => Math.round(cents) / 100;

function issuesText(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`)
    .join("; ");
}

/** Página de la web de una calculadora (para citarla). */
function calculatorPage(id: string): AssistantSource | null {
  if (id === "tax-calendar") return { title: "Calendario fiscal", url: "/calendario-fiscal/" };
  const tool = TOOLS.find((t) => t.calculatorId === id);
  return tool ? { title: tool.title, url: toolPath(tool.slug) } : null;
}

interface Envelope {
  engineVersion?: string;
  fiscalYear?: number;
  result?: unknown;
  breakdown?: Array<{ label?: string; value?: unknown; unit?: string }>;
  sources?: Array<{ title?: string; url?: string; reference?: string }>;
  assumptions?: string[];
  limitations?: string[];
  warnings?: string[];
  parameterStatus?: string;
}

function runCalculator(input: z.infer<typeof TOOL_INPUTS.calcular>): ToolOutcome {
  const calc = getCalculator(input.calculadora);
  if (!calc) return fail("Calculadora desconocida");
  let raw: unknown;
  try {
    raw = JSON.parse(input.datos);
  } catch {
    return fail("`datos` no es un JSON válido");
  }
  const parsed = calc.inputSchema.safeParse(raw);
  if (!parsed.success) return fail(`Entrada no válida para ${calc.id}: ${issuesText(parsed.error)}`);
  let out: Envelope;
  try {
    out = calc.run(parsed.data) as Envelope;
  } catch {
    return fail("El motor no puede calcular con estos datos; revisa los valores");
  }
  const page = calculatorPage(calc.id);
  const sources = sanitizeSources((out.sources ?? []).map((s) => ({ title: s.reference ? `${s.title} (${s.reference})` : s.title, url: s.url })), 6);
  const envelope = out.result !== undefined && out.engineVersion !== undefined;
  const body: Record<string, unknown> = envelope
    ? {
        calculadora: calc.id,
        titulo: calc.title,
        motor: out.engineVersion,
        ejercicio: out.fiscalYear,
        resultado: out.result,
        desglose: (out.breakdown ?? []).slice(0, 40).map((b) => ({ concepto: b.label, valor: b.value, unidad: b.unit })),
        fuentes: (out.sources ?? []).map((s) => ({ titulo: s.title, referencia: s.reference, url: s.url })),
        hipotesis: out.assumptions,
        limitaciones: out.limitations,
        avisos: out.warnings,
        estadoNormativo: out.parameterStatus,
        pagina: page ? absoluteSiteUrl(page.url) : undefined,
      }
    : { calculadora: calc.id, titulo: calc.title, motor: ENGINE_VERSION, resultado: out, pagina: page ? absoluteSiteUrl(page.url) : undefined };
  let content = json(body);
  if (content.length > MAX_TOOL_RESULT_CHARS) {
    delete body.desglose;
    content = json(body);
  }
  if (content.length > MAX_TOOL_RESULT_CHARS) content = json({ ...body, resultado: "(resultado demasiado largo; resume con los datos principales)", truncado: true });
  return { content, isError: false, sources, pages: page ? [page] : [] };
}

function runSearch(input: z.infer<typeof TOOL_INPUTS.buscar_contenido>): ToolOutcome {
  const hits = searchContent(input.consulta, 5);
  if (hits.length === 0) return { content: json({ resultados: [], nota: "Sin resultados en nuestras páginas" }), isError: false, sources: [], pages: [] };
  return {
    content: json({ resultados: hits.map((h) => ({ titulo: h.titulo, url: absoluteSiteUrl(h.url), extracto: h.extracto })) }),
    isError: false,
    sources: [],
    pages: hits.map((h) => ({ title: h.titulo, url: h.url })),
  };
}

const PROFILE_COLUMNS = "id,region,entity_type,irpf_regime,has_employees,rents_premises,intra_eu,birth_year,descendants_ages,onboarding_step,reta_base_monthly,activity_start_date,flat_rate_until";

/** Misma función summarize() que alimenta el panel: las cifras coinciden con las de /app/. */
async function runMyData(ctx: ToolContext, input: z.infer<typeof TOOL_INPUTS.mis_datos>): Promise<ToolOutcome> {
  let account;
  try {
    account = await loadAccount(ctx.supabase, ctx.userId);
  } catch {
    return fail("No se han podido cargar tus datos ahora mismo");
  }
  if (!account.profile) return fail("Tu perfil no está completo: termina la bienvenida en /app/bienvenida/");
  const s = summarize(account.profile, account.invoices, input.ejercicio as FiscalYear, ctx.now, account.assets);
  const body = {
    ejercicio: s.year,
    trimestreEnCurso: s.quarter,
    ingresosAcumulados: s.incomeYtd,
    gastosDeduciblesAcumulados: s.expensesYtd,
    rendimientoAcumulado: s.profitYtd,
    porTrimestre: s.quarterly.map((q) => ({
      trimestre: q.quarter,
      facturas: q.invoiceCount,
      ingresos: eur(q.incomeCents),
      gastosDeducibles: eur(q.expenseCents),
      ivaRepercutido: eur(q.vatOutCents),
      ivaSoportadoDeducible: eur(q.vatInCents),
      retencionesSoportadas: eur(q.withholdingCents),
    })),
    modelo303TrimestreEnCurso: { resultado: s.modelo303.result.finalResult, situacion: s.modelo303.result.outcome, plazo: s.modelo303.result.dueDate },
    modelo130TrimestreEnCurso: s.modelo130 ? { aIngresar: s.modelo130.result.amountToPay } : null,
    reserva: s.reserve.result,
    repartoDelDinero: s.moneySplit.result,
    cuotaAutonomosMensual: s.socialSecurityMonthlyFee,
    regularizacionCuota: s.retaRegularization?.result ?? null,
    proximosPlazos: s.upcoming,
    facturasPendientesDeRevisar: s.pendingReview,
    borradores: s.drafts,
    avisos: [...account.warnings, ...s.warnings],
    motor: ENGINE_VERSION,
    nota: "Estimaciones con las facturas confirmadas del usuario; las del trimestre en curso son provisionales.",
  };
  return { content: json(body), isError: false, sources: [], pages: [{ title: "Tu resumen", url: "/app/" }] };
}

async function runCalendar(ctx: ToolContext, input: z.infer<typeof TOOL_INPUTS.calendario>): Promise<ToolOutcome> {
  const { data, error } = await ctx.supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", ctx.userId).maybeSingle<ProfileRow>();
  if (error) return fail("No se ha podido cargar tu perfil ahora mismo");
  const profile = data ?? { entity_type: "autonomo", irpf_regime: "directa", has_employees: false, rents_premises: false, intra_eu: false };
  const plazos = relevantDeadlines(profile, madridIso(ctx.now))
    .slice(0, input.cuantos)
    .map((d) => ({ fecha: d.date, modelo: d.model, titulo: d.title, periodo: d.period, explicacion: d.explanation }));
  return {
    content: json({ hoy: madridIso(ctx.now), plazos, perfilCompleto: Boolean(data), nota: "Fechas nacionales; no incluyen festivos autonómicos ni locales." }),
    isError: false,
    sources: [],
    pages: [{ title: "Calendario fiscal", url: "/calendario-fiscal/" }],
  };
}

/**
 * Abre el expediente y su primer mensaje en UNA transacción con el cliente de sesión (RLS, segundo factor y GRANT por
 * columna). El límite diario lo aplica la base de datos bajo bloqueo: si se supera, el error es «case_daily_limit».
 */
async function runEscalation(ctx: ToolContext, input: z.infer<typeof TOOL_INPUTS.hablar_con_asesor>): Promise<ToolOutcome> {
  const contacto = { correo: SITE.contact.email, telefono: SITE.contact.phone, whatsapp: SITE.contact.whatsapp };
  const title = input.motivo === "peticion_usuario" ? "Consulta desde el asistente fiscal" : "Revisión profesional pedida desde el asistente fiscal";
  const { data, error } = await ctx.supabase.rpc("open_client_case", {
    p_service_id: CASE_SERVICE_ID,
    p_title: title,
    p_body: `${input.resumen}\n\n(Enviado desde el asistente fiscal)`,
  });
  if (error) {
    const message = typeof (error as { message?: unknown }).message === "string" ? (error as { message: string }).message : "";
    if (message.includes("case_daily_limit")) {
      return { content: json({ enviado: false, motivo: "Ya hay varias consultas enviadas hoy; un asesor las está revisando.", contacto }), isError: false, sources: [], pages: [] };
    }
    return fail("No se ha podido enviar la consulta ahora mismo");
  }
  if (typeof data !== "string") return fail("No se ha podido enviar la consulta ahora mismo");
  return {
    content: json({ enviado: true, referencia: data.slice(0, 8).toUpperCase(), queSigue: "Un asesor revisará la consulta y contestará por correo electrónico a la dirección de la cuenta.", contacto }),
    isError: false,
    sources: [],
    pages: [],
  };
}

/**
 * Valida la entrada con zod y ejecuta la herramienta. Nunca lanza: un fallo (también al validar) vuelve como tool_result
 * con is_error. Solo nombres PROPIOS del registro (Object.hasOwn: nada de «toString», «__proto__» ni heredados).
 */
export async function executeTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolOutcome> {
  try {
    if (typeof name !== "string" || !Object.hasOwn(TOOL_INPUTS, name)) return fail(`Herramienta desconocida: ${String(name).slice(0, 60)}`);
    const tool = name as ToolName;
    const parsed = TOOL_INPUTS[tool].safeParse(input);
    if (!parsed.success) return fail(`Entrada no válida: ${issuesText(parsed.error)}`);
    switch (tool) {
      case "calcular":
        return runCalculator(parsed.data as z.infer<typeof TOOL_INPUTS.calcular>);
      case "buscar_contenido":
        return runSearch(parsed.data as z.infer<typeof TOOL_INPUTS.buscar_contenido>);
      case "mis_datos":
        return await runMyData(ctx, parsed.data as z.infer<typeof TOOL_INPUTS.mis_datos>);
      case "calendario":
        return await runCalendar(ctx, parsed.data as z.infer<typeof TOOL_INPUTS.calendario>);
      case "hablar_con_asesor":
        return await runEscalation(ctx, parsed.data as z.infer<typeof TOOL_INPUTS.hablar_con_asesor>);
      default:
        return fail("Herramienta desconocida");
    }
  } catch {
    return fail("La herramienta ha fallado; inténtalo de otra forma");
  }
}
