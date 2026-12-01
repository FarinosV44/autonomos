"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseEsNumber } from "@/lib/es-number";
import { InvoiceInput, fieldErrors } from "@/lib/invoice-input";
import { retaBaseRange } from "@cuadra/tax-engine";
import { buildInvoiceRow, toCents } from "@/lib/invoice-row";
import { createSessionClient } from "@/lib/supabase/server";
import { resolveFiscalYear } from "@/server/account";
import { requireSessionUser } from "@/server/session";

// Sesión + segundo factor comprobados en el servidor (una acción puede llamarse sin pasar por el proxy ni el layout).
const requireUser = () => requireSessionUser("/app/");

export async function signOut() {
  const supabase = await createSessionClient();
  await supabase?.auth.signOut();
  redirect("/");
}

export type ActionState = { ok: boolean; message?: string; errors?: Record<string, string> };

/** Alta manual de ingreso o gasto. RLS impide escribir a nombre de otro usuario. */
export async function createInvoice(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  const parsed = InvoiceInput.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) {
    return { ok: false, message: "Revisa los campos marcados.", errors: fieldErrors(parsed.error) };
  }
  const v = parsed.data;
  const { error } = await supabase.from("invoices").insert(
    buildInvoiceRow(user.id, {
      ...v,
      base_cents: toCents(v.base),
      deductible_share: v.deductible_share ?? null,
      withholding_kind: v.withholding_kind ?? null,
      payment_date: v.payment_date ?? null,
      deductible_share_iva: v.deductible_share_iva ?? null,
      due_date: v.direction === "issued" ? (v.due_date ?? null) : undefined,
      payment_status: v.direction === "issued" ? v.payment_status : undefined,
      series: v.direction === "issued" ? v.series : undefined,
    }),
  );
  if (error) {
    if (error.code === "23505") return { ok: false, message: "Ya tienes registrada una factura con ese número, fecha y contraparte." };
    return { ok: false, message: "No se ha podido guardar. Inténtalo de nuevo." };
  }
  revalidatePath("/app/");
  revalidatePath("/app/facturas/");
  return { ok: true, message: v.direction === "issued" ? "Ingreso guardado." : "Gasto guardado." };
}

const Onboarding = z.object({
  full_name: z.string().trim().max(120).optional(),
  region: z.enum(["madrid", "cataluna", "valencia", "andalucia", "otra"]),
  entity_type: z.enum(["autonomo", "sociedad", "particular"]),
  activity_description: z.string().trim().max(300).optional(),
  irpf_regime: z.enum(["directa", "modulos", "exento_130"]),
  has_employees: z.literal("on").optional(),
  rents_premises: z.literal("on").optional(),
  intra_eu: z.literal("on").optional(),
  birth_year: z.coerce.number().int().min(new Date().getFullYear() - 100).max(new Date().getFullYear() - 16).optional(),
  activity_start_date: z.iso.date().optional(),
  flat_rate_until: z.iso.date().optional(),
  /** Base de cotización mensual del RETA (opcional): dentro de la tabla oficial del ejercicio. */
  reta_base_monthly: z
    .string()
    .transform((v, ctx) => {
      const n = parseEsNumber(v);
      const { min, max } = retaBaseRange(resolveFiscalYear().year);
      if (n === null || n < min || n > max || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
        ctx.addIssue({ code: "custom", message: `Indica una base entre ${min.toLocaleString("es-ES")} y ${max.toLocaleString("es-ES")} € al mes.` });
        return z.NEVER;
      }
      return n;
    })
    .optional(),
});

export async function saveProfile(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  const parsed = Onboarding.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) {
    const base = parsed.error.issues.find((i) => i.path[0] === "reta_base_monthly");
    return { ok: false, message: base ? base.message : "Revisa los datos." };
  }
  const v = parsed.data;
  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: v.full_name ?? null,
      region: v.region,
      entity_type: v.entity_type,
      activity_description: v.activity_description ?? null,
      irpf_regime: v.irpf_regime,
      has_employees: Boolean(v.has_employees),
      rents_premises: Boolean(v.rents_premises),
      intra_eu: Boolean(v.intra_eu),
      birth_year: v.birth_year ?? null,
      reta_base_monthly: v.reta_base_monthly ?? null,
      activity_start_date: v.activity_start_date ?? null,
      flat_rate_until: v.flat_rate_until ?? null,
      onboarding_step: "done",
    })
    .eq("id", user.id);
  if (error) return { ok: false, message: "No se ha podido guardar." };
  revalidatePath("/app/");
  return { ok: true, message: "Datos guardados." };
}
