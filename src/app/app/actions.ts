"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { findEpigrafe } from "@/content/iae-epigrafes";
import { parseEsNumber } from "@/lib/es-number";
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
  const { error } = await supabase.from("invoices").insert(
    buildInvoiceRow(user.id, { ...v, base_cents: toCents(v.base), withholding_rate: v.withholding_rate, deductible_share: v.deductible_share ?? null }),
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
  /** Método de estimación; de él y de «más del 70 % con retención» se deriva `irpf_regime` (lo que lee el calendario). */
  estimation_mode: z.enum(["directa_simplificada", "directa_normal", "modulos"]).default("directa_simplificada"),
  vat_regime: z.enum(["general", "recargo_equivalencia", "exento", "criterio_caja"]).default("general"),
  /** Epígrafe del IAE de la lista orientativa («2-763»); vacío = sin indicar. */
  iae_code: z
    .string()
    .refine((v) => findEpigrafe(v) !== undefined, "Epígrafe no válido")
    .optional(),
  bills_companies: z.literal("on").optional(),
  retained_over_70: z.literal("on").optional(),
  expected_net_monthly: z
    .string()
    .transform((v, ctx) => {
      const n = parseEsNumber(v);
      if (n === null || n < 0 || n > 1_000_000 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
        ctx.addIssue({ code: "custom", message: "Indica un rendimiento mensual entre 0 y 1.000.000 €." });
        return z.NEVER;
      }
      return n;
    })
    .optional(),
  /** Tras guardar en la bienvenida se muestra «Tu año fiscal». Solo se admite este valor. */
  then: z.literal("ano-fiscal").optional(),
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
    const specific = parsed.error.issues.find((i) => i.path[0] === "reta_base_monthly" || i.path[0] === "expected_net_monthly");
    return { ok: false, message: specific ? specific.message : "Revisa los datos." };
  }
  const v = parsed.data;
  const billsCompanies = Boolean(v.bills_companies);
  // Más del 70 % con retención: solo actividades profesionales (epígrafe de la sección 2.ª), si facturas a empresas y no estás en módulos (art. 109.2 RIRPF).
  const professional = findEpigrafe(v.iae_code)?.kind === "profesional";
  // No se descarta en silencio una exoneración que la persona ha marcado: se le dice qué falta.
  if (v.retained_over_70 && v.estimation_mode !== "modulos" && !(billsCompanies && professional)) {
    return { ok: false, message: "«Más del 70 % con retención» solo vale si facturas a empresas y tu epígrafe del IAE es profesional (sección 2.ª). Elige tu epígrafe o desmarca la casilla." };
  }
  const irpfRegime = v.estimation_mode === "modulos" ? "modulos" : billsCompanies && v.retained_over_70 && professional ? "exento_130" : "directa";
  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: v.full_name ?? null,
      region: v.region,
      entity_type: v.entity_type,
      activity_description: v.activity_description ?? null,
      irpf_regime: irpfRegime,
      estimation_mode: v.estimation_mode,
      vat_regime: v.vat_regime,
      iae_code: v.iae_code ?? null,
      bills_companies: billsCompanies,
      expected_net_monthly: v.expected_net_monthly ?? null,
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
  revalidatePath("/app/ano-fiscal/");
  revalidatePath("/app/trimestre/");
  if (v.then === "ano-fiscal") redirect("/app/ano-fiscal/");
  return { ok: true, message: "Datos guardados. Tu año fiscal se ha recalculado." };
}
