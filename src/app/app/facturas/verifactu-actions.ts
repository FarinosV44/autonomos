"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { fieldErrors } from "@/lib/invoice-input";
import { invoiceAmounts, lineBaseCents, toCents } from "@/lib/invoice-row";
import {
  formatInvoiceNumber,
  isDefinitiveRegistrationError,
  issueRpcCode,
  makeIssueInvoiceInput,
  outcomeSentence,
  verifactuErrorMessage,
  type IssueState,
} from "@/lib/issue-invoice";
import { madridIso } from "@/lib/madrid-date";
import { createServiceClient } from "@/lib/supabase/server";
import { VerifactuError, buildRegistroAlta, numSerieFactura, type DesgloseLinea } from "@/lib/verifactu";
import { checkManualOperations, planLimitMessage } from "@/server/billing/limits";
import { getCertificateStatus } from "@/server/verifactu/certificate";
import { aeatEnvironmentFromEnv, sifFromEnv } from "@/server/verifactu/config";
import { registerIssuedInvoice, voidRegisteredInvoice, type RegisterResult } from "@/server/verifactu/register";
import { supabaseVerifactuStore } from "@/server/verifactu/store";
import { requireSessionUser } from "@/server/session";

/**
 * Emisión, reintento y anulación de facturas con VERI*FACTU (fase 2-B).
 *
 * Seguridad: sesión y segundo factor con requireSessionUser (la misma barrera que el alta y la anulación de facturas); el titular
 * sale SIEMPRE de la sesión. La factura la crea issue_invoice con el cliente de SESIÓN (auth.uid() y segundo factor comprobados
 * otra vez en SQL). El registro usa service_role (verifactu_append_record solo lo admite a él) tras esas comprobaciones, y
 * registerIssuedInvoice vuelve a comprobar que la factura es del titular.
 *
 * Orden: validación → certificado → configuración → perfil → límite del plan → prueba en seco con el núcleo → issue_invoice (una
 * transacción: cadena verificada, trimestre no presentado, importes, número y alta; sin huecos si falla; idempotente por el token
 * del formulario) → registro. Si el registro no sale:
 *  - error definitivo (el dato ya no se puede corregir en esa factura): se anula, COMPROBANDO que la anulación se ha hecho;
 *  - error pasajero o excepción (red, base de datos, cadena ocupada, certificado, configuración): queda PENDIENTE DE REGISTRO con
 *    el mismo número y se reintenta desde su ficha (el registro es idempotente).
 * Cada mensaje dice lo que de verdad ha pasado (outcomeSentence).
 */

type Session = { supabase: SupabaseClient; userId: string };

function revalidate(id?: string) {
  revalidatePath("/app/");
  revalidatePath("/app/facturas/");
  revalidatePath("/app/impuestos/");
  revalidatePath("/app/libros/");
  if (id) revalidatePath(`/app/facturas/${id}/`);
}

const before = (code: string, field?: string): IssueState => ({ ok: false, code, message: `${verifactuErrorMessage(code, field)} ${outcomeSentence("not_created")}` });

/** Registro con todas sus salidas posibles: hecho, pasajero (o excepción) o definitivo. */
async function tryRegister(s: Session, invoiceId: string): Promise<{ kind: "ok" } | { kind: "transient"; code: string } | { kind: "definitive"; code: string; field?: string }> {
  const sif = sifFromEnv();
  const service = createServiceClient();
  if (!sif || !service) return { kind: "transient", code: "sif_not_configured" };
  let res: RegisterResult;
  try {
    res = await registerIssuedInvoice(supabaseVerifactuStore(service), { ownerId: s.userId, invoiceId, tipoFactura: "F1" }, { now: () => new Date(), sif, environment: aeatEnvironmentFromEnv() });
  } catch {
    // store.ts lanza ante un fallo de base de datos o de red: no sabemos si se guardó. El registro es idempotente: se reintenta.
    return { kind: "transient", code: "unavailable" };
  }
  if (res.ok) return { kind: "ok" };
  return isDefinitiveRegistrationError(res.code) ? { kind: "definitive", code: res.code, field: res.field } : { kind: "transient", code: res.code };
}

/** Anula una factura que no se ha podido registrar. true solo si la base de datos confirma la anulación. */
async function voidUnregistered(s: Session, invoiceId: string): Promise<boolean> {
  try {
    const { data, error } = await s.supabase.from("invoices").update({ status: "void" }).eq("id", invoiceId).eq("owner_id", s.userId).eq("status", "confirmed").is("vf_hash", null).select("id");
    return !error && Array.isArray(data) && data.length === 1;
  } catch {
    return false;
  }
}

/** Tras crear la factura: registra y decide qué contar. Redirige si queda registrada o pendiente; si no, devuelve el estado. */
async function settle(s: Session, invoiceId: string, number: string): Promise<IssueState> {
  const r = await tryRegister(s, invoiceId);
  if (r.kind === "ok") {
    revalidate(invoiceId);
    redirect(`/app/facturas/${invoiceId}/?aviso=emitida`);
  }
  // Reenvío del mismo formulario cuya factura ya se anuló (issue_invoice devolvió la existente).
  if (r.code === "not_confirmed") return { ok: false, code: r.code, invoiceId, message: `Este formulario ya se envió y su factura ${number} está anulada. No se ha creado otra: vuelve a cargar la página para emitir una nueva.` };
  if (r.kind === "transient") {
    revalidate(invoiceId);
    redirect(`/app/facturas/${invoiceId}/?aviso=pendiente_registro`);
  }
  const voided = await voidUnregistered(s, invoiceId);
  revalidate(invoiceId);
  return { ok: false, code: r.code, invoiceId, message: `${verifactuErrorMessage(r.code, r.field)} ${outcomeSentence(voided ? "voided" : "pending", number)}` };
}

export async function issueInvoice(_prev: IssueState, form: FormData): Promise<IssueState> {
  const { supabase, user } = await requireSessionUser("/app/facturas/emitir/");
  const s: Session = { supabase, userId: user.id };
  const parsed = makeIssueInvoiceInput(madridIso()).safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) return { ok: false, message: "Revisa los campos marcados. No se ha creado ninguna factura.", errors: fieldErrors(parsed.error) };
  const v = parsed.data;

  const cert = await getCertificateStatus(supabase, user.id);
  if (cert.state !== "valid") return before(cert.state === "expired" ? "certificate_expired" : cert.state === "mismatch" ? "certificate_mismatch" : "issuer_unverified");
  const sif = sifFromEnv();
  if (!sif || !createServiceClient()) return before("sif_not_configured");

  const { data: profile } = await supabase.from("profiles").select("tax_id,full_name,vat_regime").eq("id", user.id).maybeSingle<{ tax_id: string | null; full_name: string | null; vat_regime: string | null }>();
  if (!profile?.tax_id?.trim()) return before("issuer_tax_id_missing");
  if (!profile.full_name?.trim()) return before("issuer_name_missing");
  if (profile.vat_regime === "criterio_caja") return before("cash_basis_unsupported");

  const quota = await checkManualOperations(supabase, user.id);
  if (!quota.ok) return { ok: false, code: "plan_limit", message: `${quota.message} ${outcomeSentence("not_created")}` };

  const unitCents = toCents(v.unit_price);
  const base = lineBaseCents(v.quantity, unitCents);
  const a = invoiceAmounts({ direction: "issued", base_cents: base, vat_rate: v.vat_rate, withholding_rate: v.withholding_rate, withholding_kind: null });
  const zero = v.vat_rate === 0 ? (v.zero_rate ?? null) : null;
  const linea: DesgloseLinea = zero === "E1" ? { tipo: "exenta", causa: "E1", baseCents: a.base } : zero === "N1" ? { tipo: "N1", baseCents: a.base } : { tipo: "S1", tipoImpositivo: v.vat_rate, baseCents: a.base, cuotaCents: a.vat };

  // Prueba en seco con un número de muestra del mismo formato: lo que la AEAT rechazaría no llega a crear la factura.
  try {
    buildRegistroAlta(
      {
        emisor: { nif: profile.tax_id, nombreRazon: profile.full_name },
        numSerieFactura: numSerieFactura(v.series, formatInvoiceNumber(Number(v.issue_date.slice(0, 4)), 9999)),
        fechaExpedicion: v.issue_date,
        fechaOperacion: v.operation_date ?? null,
        tipoFactura: "F1",
        descripcionOperacion: v.concept,
        destinatarios: [{ nombreRazon: v.counterparty_name, nif: v.counterparty_tax_id }],
        desglose: [linea],
      },
      { previous: null, generatedAt: new Date(), sistemaInformatico: sif },
    );
  } catch (e) {
    if (e instanceof VerifactuError) return before(`invalid_record:${e.code}`, e.field);
    throw e;
  }

  const { data, error } = await supabase.rpc("issue_invoice", {
    p_request_id: v.request_id,
    p_series: v.series ?? "",
    p_issue_date: v.issue_date,
    p_operation_date: v.operation_date && v.operation_date !== v.issue_date ? v.operation_date : null,
    p_issuer_address: v.issuer_address,
    p_counterparty_name: v.counterparty_name,
    p_counterparty_tax_id: v.counterparty_tax_id,
    p_counterparty_address: v.counterparty_address,
    p_concept: v.concept,
    p_quantity: v.quantity,
    p_unit_price_cents: unitCents,
    p_base_cents: a.base,
    p_vat_rate: v.vat_rate,
    p_vat_cents: a.vat,
    p_vat_zero_reason: zero,
    p_withholding_rate: v.withholding_rate,
    p_withholding_cents: a.wh,
    p_total_cents: a.total,
    p_payment_status: v.payment_status,
    p_due_date: v.payment_status === "pending" ? (v.due_date ?? null) : null,
  });
  const row = (Array.isArray(data) ? data[0] : data) as { invoice_id: string; invoice_number: string; created: boolean } | undefined;
  if (error || !row) {
    const limit = error ? planLimitMessage(error) : null;
    if (limit) return { ok: false, code: "plan_limit", message: `${limit} ${outcomeSentence("not_created")}` };
    return before(issueRpcCode(error?.message) ?? "store_rejected");
  }
  return settle(s, row.invoice_id, row.invoice_number);
}

const Id = z.uuid();

/** Reintenta el registro de una factura emitida que quedó pendiente (mismo número; el registro es idempotente). */
export async function retryRegistration(_prev: IssueState, form: FormData): Promise<IssueState> {
  const { supabase, user } = await requireSessionUser("/app/facturas/");
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return { ok: false, message: verifactuErrorMessage("invoice_not_found") };
  const { data: inv } = await supabase.from("invoices").select("id,number,status,issue_request_id").eq("id", id.data).eq("owner_id", user.id).maybeSingle<{ id: string; number: string | null; status: string; issue_request_id: string | null }>();
  if (!inv || !inv.issue_request_id) return { ok: false, message: verifactuErrorMessage("invoice_not_found") };
  if (inv.status !== "confirmed") return { ok: false, message: verifactuErrorMessage("not_confirmed") };
  const s: Session = { supabase, userId: user.id };
  const r = await tryRegister(s, inv.id);
  if (r.kind === "ok") {
    revalidate(inv.id);
    redirect(`/app/facturas/${inv.id}/?aviso=emitida`);
  }
  if (r.kind === "transient") {
    return { ok: false, code: r.code, message: `${verifactuErrorMessage(r.code)} ${outcomeSentence("pending", inv.number ?? "")}` };
  }
  const voided = await voidUnregistered(s, inv.id);
  revalidate(inv.id);
  return { ok: false, code: r.code, message: `${verifactuErrorMessage(r.code, r.field)} ${outcomeSentence(voided ? "voided" : "pending", inv.number ?? "")}` };
}

const VoidForm = z.object({ id: z.uuid(), confirmar: z.literal("si") });

/** Anulación de una factura registrada: registro de anulación encadenado (la factura pasa a anulada en la misma transacción). */
export async function voidRegistered(_prev: IssueState, form: FormData): Promise<IssueState> {
  const { user } = await requireSessionUser("/app/facturas/");
  const parsed = VoidForm.safeParse({ id: form.get("id"), confirmar: form.get("confirmar") });
  if (!parsed.success) return { ok: false, message: "Confirma la anulación para continuar." };
  const sif = sifFromEnv();
  const service = createServiceClient();
  const notVoided = "La factura sigue vigente.";
  if (!sif || !service) return { ok: false, code: "sif_not_configured", message: `${verifactuErrorMessage("sif_not_configured")} ${notVoided}` };
  let res: RegisterResult;
  try {
    res = await voidRegisteredInvoice(supabaseVerifactuStore(service), { ownerId: user.id, invoiceId: parsed.data.id }, { now: () => new Date(), sif, environment: aeatEnvironmentFromEnv() });
  } catch {
    return { ok: false, code: "unavailable", message: `No se ha podido anular ahora mismo. Si al recargar la ficha sigue vigente, vuelve a intentarlo.` };
  }
  if (!res.ok) return { ok: false, code: res.code, message: `${verifactuErrorMessage(res.code, res.field, "void")} ${notVoided}` };
  revalidate(parsed.data.id);
  redirect(`/app/facturas/${parsed.data.id}/?aviso=anulada_vf`);
}
