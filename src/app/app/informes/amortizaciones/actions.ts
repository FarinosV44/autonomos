"use server";

import { revalidatePath } from "next/cache";
import { amortizationApplies, amortizationModeOf, assetValuesToRow, parseAssetForm, type AssetFormErrors } from "@/lib/fixed-assets";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
import { requireSessionUser } from "@/server/session";

const requireUser = () => requireSessionUser("/app/informes/amortizaciones/");

export type AssetState = { ok: boolean; message?: string; errors?: AssetFormErrors };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function revalidate() {
  for (const path of ["/app/informes/amortizaciones/", "/app/informes/", "/app/", "/app/impuestos/", "/app/renta/"]) revalidatePath(path);
}

/**
 * Da de alta (o corrige, si llega `id`) un bien amortizable del titular. La identidad sale de la sesión; la base de datos
 * (RLS + comprobaciones de rango) es la última barrera. Si se vincula una factura, debe ser una factura RECIBIDA, confirmada y
 * del mismo titular, y no estar ya vinculada a otro bien.
 */
export async function saveAsset(_prev: AssetState, form: FormData): Promise<AssetState> {
  const { supabase, user } = await requireUser();
  const access = await featureAccess(supabase, user.id, "amortizaciones");
  if (!access.allowed) return { ok: false, message: `${FEATURE_NAME.amortizaciones} está en el plan ${access.requiredPlan}.` };

  const { data: profile } = await supabase.from("profiles").select("entity_type,irpf_regime,estimation_mode").eq("id", user.id).maybeSingle();
  const parsed = parseAssetForm(Object.fromEntries(form.entries()), amortizationModeOf(profile ?? {}));
  if (!parsed.ok) return { ok: false, message: "Revisa los campos marcados.", errors: parsed.errors };
  const row = assetValuesToRow(parsed.values);
  const idRaw = form.get("id");
  const id = typeof idRaw === "string" && idRaw !== "" ? idRaw : null;
  if (id !== null && !UUID.test(id)) return { ok: false, message: "No se ha encontrado ese bien." };

  if (row.invoice_id) {
    const { data: inv } = await supabase.from("invoices").select("id,direction,status").eq("id", row.invoice_id).eq("owner_id", user.id).maybeSingle();
    if (!inv || inv.direction !== "received") return { ok: false, message: "Revisa los campos marcados.", errors: { invoice_id: "Elige una factura de gasto tuya." } };
    if (inv.status !== "confirmed") return { ok: false, message: "Revisa los campos marcados.", errors: { invoice_id: "La factura tiene que estar confirmada." } };
    let taken = supabase.from("fixed_assets").select("id").eq("owner_id", user.id).eq("invoice_id", row.invoice_id);
    if (id) taken = taken.neq("id", id);
    const { data: other } = await taken.limit(1);
    if (other && other.length > 0) return { ok: false, message: "Revisa los campos marcados.", errors: { invoice_id: "Esa factura ya está vinculada a otro bien." } };
  }

  // Al editar se piden las filas afectadas: un id inexistente o ajeno no cambia nada y no debe responder «actualizado».
  const { data: written, error } = id
    ? await supabase.from("fixed_assets").update(row).eq("id", id).eq("owner_id", user.id).select("id")
    : await supabase.from("fixed_assets").insert({ ...row, owner_id: user.id }).select("id");
  if (error) {
    if (error.message?.includes("fixed_assets_limit")) return { ok: false, message: "Has llegado al máximo de 500 bienes." };
    if (error.code === "23505") return { ok: false, message: "Revisa los campos marcados.", errors: { invoice_id: "Esa factura ya está vinculada a otro bien." } };
    if (error.code === "42501" || error.message?.includes("mfa")) return { ok: false, message: "Necesitas verificar tu segundo factor para guardar el bien." };
    return { ok: false, message: "No se ha podido guardar el bien. Inténtalo de nuevo." };
  }
  if (id && (!written || written.length === 0)) return { ok: false, message: "No se ha encontrado ese bien: puede que ya lo hayas borrado." };
  revalidate();
  if (!amortizationApplies(profile ?? {})) return { ok: true, message: "Bien guardado como registro. En estimación objetiva (módulos) su amortización no entra en tus modelos." };
  return { ok: true, message: id ? "Bien actualizado. El 130 y la renta ya usan la nueva amortización." : "Bien guardado. Su amortización ya cuenta en el 130 y en la renta." };
}

/** Borra un bien del titular (la factura vinculada vuelve a contar como gasto corriente según su deducibilidad). */
export async function deleteAsset(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const id = form.get("id");
  if (typeof id !== "string" || !UUID.test(id)) return;
  await supabase.from("fixed_assets").delete().eq("id", id).eq("owner_id", user.id);
  revalidate();
}
