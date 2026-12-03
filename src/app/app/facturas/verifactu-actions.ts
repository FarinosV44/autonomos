"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { fieldErrors } from "@/lib/invoice-input";
import { buildInvoiceRow, duplicateInvoiceMessage, invoiceAmounts, toCents } from "@/lib/invoice-row";
import { formatInvoiceNumber, makeIssueInvoiceInput, verifactuErrorMessage, type IssueState } from "@/lib/issue-invoice";
import { madridIso } from "@/lib/madrid-date";
import { createServiceClient } from "@/lib/supabase/server";
import { VerifactuError, buildRegistroAlta, numSerieFactura, type DesgloseLinea } from "@/lib/verifactu";
import { checkManualOperations, planLimitMessage } from "@/server/billing/limits";
import { getCertificateStatus } from "@/server/verifactu/certificate";
import { aeatEnvironmentFromEnv, sifFromEnv } from "@/server/verifactu/config";
import { registerIssuedInvoice, voidRegisteredInvoice, type ZeroRateTreatment } from "@/server/verifactu/register";
import { reserveInvoiceNumber, supabaseVerifactuStore } from "@/server/verifactu/store";
import { requireSessionUser } from "@/server/session";

/**
 * Emisión y anulación de facturas con VERI*FACTU (fase 2-B).
 *
 * Seguridad: sesión y segundo factor con requireSessionUser (la misma barrera que el alta y la anulación de facturas); el titular
 * sale SIEMPRE de la sesión. La factura se inserta con el cliente de SESIÓN (RLS: owner_id = auth.uid()); el número y el registro
 * usan service_role (reserve_invoice_number y verifactu_append_record solo lo admiten a él) tras esas comprobaciones, y
 * registerIssuedInvoice vuelve a comprobar que la factura es del titular.
 *
 * Orden: validación → certificado → configuración del sistema → perfil → límite del plan → prueba en seco del registro con el núcleo
 * (atrapa NIF, textos o fechas que la AEAT rechazaría ANTES de gastar un número) → reserva del número → alta de la factura
 * confirmada → registro. Si el registro falla después del alta (carrera rara: número ocupado a mano, cadena ocupada), la factura
 * se anula en el acto para que no quede una emitida sin registro, y se explica el error.
 */

const fail = (code: string, field?: string): IssueState => ({ ok: false, code, message: verifactuErrorMessage(code, field) });

function revalidate() {
  revalidatePath("/app/");
  revalidatePath("/app/facturas/");
  revalidatePath("/app/impuestos/");
  revalidatePath("/app/libros/");
}

const zeroRateOf = (c: "E1" | "N1" | undefined): ZeroRateTreatment | undefined => (c === "E1" ? { kind: "exenta", causa: "E1" } : c === "N1" ? { kind: "no_sujeta", causa: "N1" } : undefined);

export async function issueInvoice(_prev: IssueState, form: FormData): Promise<IssueState> {
  const { supabase, user } = await requireSessionUser("/app/facturas/emitir/");
  const parsed = makeIssueInvoiceInput(madridIso()).safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) return { ok: false, message: "Revisa los campos marcados.", errors: fieldErrors(parsed.error) };
  const v = parsed.data;

  const cert = await getCertificateStatus(supabase, user.id);
  if (cert.state !== "valid") return fail(cert.state === "expired" ? "certificate_expired" : cert.state === "mismatch" ? "certificate_mismatch" : "issuer_unverified");
  const sif = sifFromEnv();
  if (!sif) return fail("sif_not_configured");
  const service = createServiceClient();
  if (!service) return fail("sif_not_configured");

  const { data: profile } = await supabase.from("profiles").select("tax_id,full_name").eq("id", user.id).maybeSingle<{ tax_id: string | null; full_name: string | null }>();
  if (!profile?.tax_id?.trim()) return fail("issuer_tax_id_missing");
  if (!profile.full_name?.trim()) return fail("issuer_name_missing");

  const quota = await checkManualOperations(supabase, user.id);
  if (!quota.ok) return { ok: false, code: "plan_limit", message: quota.message };

  const a = invoiceAmounts({ direction: "issued", base_cents: toCents(v.base), vat_rate: v.vat_rate, withholding_rate: v.withholding_rate, withholding_kind: null });
  const year = Number(v.issue_date.slice(0, 4));
  const zeroRate = v.vat_rate === 0 ? zeroRateOf(v.zero_rate) : undefined;
  const linea: DesgloseLinea =
    zeroRate?.kind === "exenta" ? { tipo: "exenta", causa: zeroRate.causa, baseCents: a.base } : zeroRate?.kind === "no_sujeta" ? { tipo: zeroRate.causa, baseCents: a.base } : { tipo: "S1", tipoImpositivo: v.vat_rate, baseCents: a.base, cuotaCents: a.vat };

  // Prueba en seco con un número de muestra del mismo formato: si la AEAT lo rechazaría, no se reserva nada.
  try {
    buildRegistroAlta(
      {
        emisor: { nif: profile.tax_id, nombreRazon: profile.full_name },
        numSerieFactura: numSerieFactura(v.series, formatInvoiceNumber(year, 9999)),
        fechaExpedicion: v.issue_date,
        tipoFactura: "F1",
        descripcionOperacion: v.concept,
        destinatarios: [{ nombreRazon: v.counterparty_name, nif: v.counterparty_tax_id }],
        desglose: [linea],
      },
      { previous: null, generatedAt: new Date(), sistemaInformatico: sif },
    );
  } catch (e) {
    if (e instanceof VerifactuError) return fail(`invalid_record:${e.code}`, e.field);
    throw e;
  }

  let n: number;
  try {
    n = await reserveInvoiceNumber(service, user.id, v.series, year);
  } catch {
    return fail("number_reservation_failed");
  }
  const number = formatInvoiceNumber(year, n);

  const { data: inserted, error } = await supabase
    .from("invoices")
    .insert(
      buildInvoiceRow(user.id, {
        direction: "issued",
        issue_date: v.issue_date,
        number,
        series: v.series,
        counterparty_name: v.counterparty_name,
        counterparty_tax_id: v.counterparty_tax_id,
        concept: v.concept,
        base_cents: a.base,
        vat_rate: v.vat_rate,
        withholding_rate: v.withholding_rate,
        withholding_kind: null,
        category: null,
        deductibility: "not_applicable",
        deductible_share: null,
        payment_status: v.payment_status,
        due_date: v.payment_status === "pending" ? (v.due_date ?? null) : null,
      }),
    )
    .select("id")
    .single<{ id: string }>();
  if (error || !inserted) {
    const limit = error ? planLimitMessage(error) : null;
    if (limit) return { ok: false, code: "plan_limit", message: limit };
    const duplicate = error ? duplicateInvoiceMessage(error) : null;
    if (duplicate) return { ok: false, code: "number_not_unique", message: duplicate };
    return fail("store_rejected");
  }

  const res = await registerIssuedInvoice(
    supabaseVerifactuStore(service),
    { ownerId: user.id, invoiceId: inserted.id, tipoFactura: "F1", ...(zeroRate ? { zeroRate } : {}) },
    { now: () => new Date(), sif, environment: aeatEnvironmentFromEnv() },
  );
  if (!res.ok) {
    // Sin registro no hay factura VERI*FACTU: se anula la fila (no tiene vf_hash, así que la base de datos lo permite).
    await supabase.from("invoices").update({ status: "void" }).eq("id", inserted.id).eq("owner_id", user.id).eq("status", "confirmed");
    revalidate();
    return fail(res.code, res.field);
  }
  revalidate();
  redirect(`/app/facturas/${inserted.id}/?aviso=emitida`);
}

const VoidForm = z.object({ id: z.uuid(), confirmar: z.literal("si") });

/** Anulación de una factura registrada: registro de anulación encadenado (la factura pasa a anulada en la misma transacción). */
export async function voidRegistered(_prev: IssueState, form: FormData): Promise<IssueState> {
  const { user } = await requireSessionUser("/app/facturas/");
  const parsed = VoidForm.safeParse({ id: form.get("id"), confirmar: form.get("confirmar") });
  if (!parsed.success) return { ok: false, message: "Confirma la anulación para continuar." };
  const sif = sifFromEnv();
  const service = createServiceClient();
  if (!sif || !service) return fail("sif_not_configured");
  const res = await voidRegisteredInvoice(supabaseVerifactuStore(service), { ownerId: user.id, invoiceId: parsed.data.id }, { now: () => new Date(), sif, environment: aeatEnvironmentFromEnv() });
  if (!res.ok) return fail(res.code, res.field);
  revalidate();
  revalidatePath(`/app/facturas/${parsed.data.id}/`);
  redirect(`/app/facturas/${parsed.data.id}/?aviso=anulada_vf`);
}
