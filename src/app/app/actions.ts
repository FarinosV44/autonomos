"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseEsNumber } from "@/lib/es-number";
import { createSessionClient } from "@/lib/supabase/server";

async function requireUser() {
  const supabase = await createSessionClient();
  if (!supabase) redirect("/acceso/");
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/acceso/");
  return { supabase, user: data.user };
}

export async function signOut() {
  const supabase = await createSessionClient();
  await supabase?.auth.signOut();
  redirect("/");
}

const money = z
  .string({ error: "Indica un importe." })
  .transform((v, ctx) => {
    const n = parseEsNumber(v);
    // Como mucho dos decimales (céntimos).
    if (n === null || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
      ctx.addIssue({ code: "custom", message: "Escribe un importe válido, por ejemplo 1.234,56." });
      return z.NEVER;
    }
    return n;
  })
  .pipe(z.number().min(-10_000_000, "Importe demasiado bajo.").max(10_000_000, "Importe demasiado alto."));
/** Redondeo half-away-from-zero, igual que el motor: un abono anula exactamente su factura. */
const roundHalfAway = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
const toCents = (n: number) => roundHalfAway(n * 100);

const InvoiceForm = z.object({
  direction: z.enum(["issued", "received"]),
  issue_date: z.iso.date(),
  number: z.string().trim().max(60).optional().transform((v) => v || null),
  counterparty_name: z.string().trim().max(200).optional().transform((v) => v || null),
  counterparty_tax_id: z.string().trim().toUpperCase().max(20).optional().transform((v) => v || null),
  concept: z.string().trim().max(500).optional().transform((v) => v || null),
  base: money,
  vat_rate: z.coerce.number().refine((v) => [0, 4, 10, 21].includes(v), "Tipo de IVA no válido"),
  withholding_rate: z.coerce.number().refine((v) => [0, 7, 15, 19].includes(v), "Retención no válida"),
  category: z.string().trim().max(60).optional().transform((v) => v || null),
  deductibility: z.enum(["pending_review", "deductible", "partial", "not_deductible", "not_applicable"]).default("pending_review"),
  deductible_share: z.coerce.number().int("Usa un porcentaje entero.").min(1, "Entre 1 y 99 %.").max(99, "Entre 1 y 99 %.").optional(),
}).refine((v) => v.direction === "issued" || v.deductibility !== "partial" || v.deductible_share !== undefined, {
  path: ["deductible_share"],
  message: "Indica qué porcentaje del gasto corresponde a la actividad.",
});

export type ActionState = { ok: boolean; message?: string; errors?: Record<string, string> };

/** Alta manual de ingreso o gasto. RLS impide escribir a nombre de otro usuario. */
export async function createInvoice(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  const parsed = InvoiceForm.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) {
    return { ok: false, message: "Revisa los campos marcados.", errors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  }
  const v = parsed.data;
  const base = toCents(v.base);
  const vat = roundHalfAway((base * v.vat_rate) / 100);
  const wh = v.direction === "issued" ? roundHalfAway((base * v.withholding_rate) / 100) : 0;
  const { error } = await supabase.from("invoices").insert({
    owner_id: user.id,
    direction: v.direction,
    issue_date: v.issue_date,
    number: v.number,
    counterparty_name: v.counterparty_name,
    counterparty_tax_id: v.counterparty_tax_id,
    concept: v.concept,
    base_cents: base,
    vat_rate: v.vat_rate,
    vat_cents: vat,
    withholding_rate: v.direction === "issued" ? v.withholding_rate : 0,
    withholding_cents: wh,
    total_cents: base + vat - wh,
    category: v.category,
    // Un ingreso no es "deducible"; un gasto queda pendiente de revisión salvo que el usuario lo confirme.
    deductibility: v.direction === "issued" ? "not_applicable" : v.deductibility,
    deductible_share: v.deductibility === "partial" ? (v.deductible_share ?? null) : null,
    status: "confirmed",
  });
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
});

export async function saveProfile(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  const parsed = Onboarding.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) return { ok: false, message: "Revisa los datos." };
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
      onboarding_step: "done",
    })
    .eq("id", user.id);
  if (error) return { ok: false, message: "No se ha podido guardar." };
  revalidatePath("/app/");
  return { ok: true, message: "Datos guardados." };
}
