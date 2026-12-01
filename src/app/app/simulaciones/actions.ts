"use server";

import { getCalculator, type CalculationResult } from "@cuadra/tax-engine";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getTool } from "@/content/tools";
import { formatDate } from "@/lib/format";
import { madridIso } from "@/lib/madrid-date";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { checkSavedSimulations, planLimitMessage } from "@/server/billing/limits";
import { limiters } from "@/server/http";

export type SimulationState = { ok: boolean; message: string; needsLogin?: boolean };

/** Tope del JSON de los datos y del resultado guardados (la tabla admite 64 KB y 256 KB). */
const MAX_INPUT_JSON = 20_000;
const MAX_RESULT_JSON = 150_000;
const MAX_SIMULATIONS = 100;

const Title = z.string().trim().max(120).optional();

/**
 * Guarda una simulación de una calculadora pública en la cuenta del usuario. El cliente solo envía el
 * identificador de la herramienta y los datos del formulario: el resultado se VUELVE A CALCULAR aquí con
 * el motor (nunca se guarda una cifra enviada por el cliente). Sin sesión no falla: pide iniciarla.
 */
export async function saveSimulation(slug: string, values: unknown, title?: string): Promise<SimulationState> {
  const supabase = await createSessionClient();
  const state = supabase ? await sessionMfaState(supabase) : null;
  if (!supabase || !state) return { ok: false, needsLogin: true, message: "Inicia sesión para guardar tus simulaciones." };
  // El alta va con service_role (salta RLS): el segundo factor se comprueba aquí.
  if (state.blocked) return { ok: false, needsLogin: true, message: "Verifica tu segundo factor para guardar simulaciones." };
  const data = { user: state.user };

  const tool = typeof slug === "string" && slug.length <= 60 ? getTool(slug) : undefined;
  const calc = tool ? getCalculator(tool.calculatorId) : undefined;
  if (!tool || !calc) return { ok: false, message: "Esta calculadora no admite guardar simulaciones." };
  if (values === null || typeof values !== "object" || Array.isArray(values)) return { ok: false, message: "Datos no válidos." };
  let inputJson: string;
  try {
    inputJson = JSON.stringify(values);
  } catch {
    return { ok: false, message: "Datos no válidos." };
  }
  if (inputJson.length > MAX_INPUT_JSON) return { ok: false, message: "Los datos de la simulación son demasiado grandes." };
  const parsedTitle = Title.safeParse(title);
  if (!parsedTitle.success) return { ok: false, message: "El título admite como máximo 120 caracteres." };

  const rate = limiters.api.check(`sim:${data.user.id}`);
  if (!rate.ok) return { ok: false, message: "Demasiadas acciones seguidas; espera un minuto." };

  // Tope del plan (solo con los cobros abiertos): 5 en el plan gratuito.
  const quota = await checkSavedSimulations(supabase, data.user.id);
  if (!quota.ok) return { ok: false, message: quota.message };

  let result: CalculationResult<unknown>;
  try {
    result = calc.run(JSON.parse(inputJson)) as CalculationResult<unknown>;
  } catch {
    return { ok: false, message: "Revisa los datos: la simulación no se puede calcular con estos valores." };
  }
  if (JSON.stringify(result).length > MAX_RESULT_JSON) return { ok: false, message: "El resultado es demasiado grande para guardarlo." };

  // El alta va con service_role: el cliente de sesión no tiene INSERT sobre simulations, así que nadie escribe un resultado a mano.
  const admin = createServiceClient();
  if (!admin) return { ok: false, message: "Guardar simulaciones no está disponible ahora mismo." };
  const { error } = await admin.from("simulations").insert({
    owner_id: data.user.id,
    tool_id: tool.slug,
    input: JSON.parse(inputJson),
    result,
    calculation_id: result.calculationId,
    ruleset_version: result.rulesetVersion,
    title: parsedTitle.data || `${tool.title} · ${formatDate(madridIso())}`,
  });
  if (error) {
    const limit = planLimitMessage(error);
    if (limit) return { ok: false, message: limit };
    if (error.code === "54000") return { ok: false, message: `Has llegado al máximo de ${MAX_SIMULATIONS} simulaciones guardadas. Borra alguna para guardar otra.` };
    return { ok: false, message: "No se ha podido guardar. Inténtalo de nuevo." };
  }
  revalidatePath("/app/simulaciones/");
  return { ok: true, message: "Simulación guardada en tu cuenta." };
}

/** Borra una simulación propia. El filtro por titular se aplica además de RLS. */
export async function deleteSimulation(form: FormData): Promise<void> {
  const supabase = await createSessionClient();
  if (!supabase) return;
  const state = await sessionMfaState(supabase);
  const id = z.uuid().safeParse(form.get("id"));
  if (!state || state.blocked || !id.success) return;
  const data = { user: state.user };
  await supabase.from("simulations").delete().eq("id", id.data).eq("owner_id", data.user.id);
  revalidatePath("/app/simulaciones/");
}
