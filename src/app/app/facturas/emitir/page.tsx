import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { IssueInvoiceScreen, type IssueBlocker } from "@/components/app/IssueInvoiceScreen";
import { madridIso } from "@/lib/madrid-date";
import { getCertificateStatus } from "@/server/verifactu/certificate";
import { sifFromEnv } from "@/server/verifactu/config";
import { requireSessionUser } from "@/server/session";
import { issueInvoice } from "../verifactu-actions";

export const metadata: Metadata = { title: "Emitir factura", robots: { index: false, follow: false } };

/**
 * Emisión de una factura con VERI*FACTU. Lo que impide emitir se explica arriba y desactiva el botón (la acción y issue_invoice lo
 * vuelven a comprobar). El token del formulario (request_id) hace que un doble envío devuelva la misma factura.
 */
export default async function Page() {
  const { supabase, user } = await requireSessionUser("/app/facturas/emitir/");
  const [cert, { data: profile }] = await Promise.all([
    getCertificateStatus(supabase, user.id),
    supabase
      .from("profiles")
      .select("tax_id,full_name,vat_regime,fiscal_address")
      .eq("id", user.id)
      .maybeSingle<{ tax_id: string | null; full_name: string | null; vat_regime: string | null; fiscal_address: string | null }>(),
  ]);
  const blockers: IssueBlocker[] = [];
  if (!sifFromEnv()) blockers.push("sif_not_configured");
  if (cert.state === "none") blockers.push("certificate_none");
  else if (cert.state === "expired") blockers.push("certificate_expired");
  else if (cert.state === "mismatch") blockers.push("certificate_mismatch");
  if (!profile?.tax_id?.trim() || !profile.full_name?.trim()) blockers.push("profile_incomplete");
  if (profile?.vat_regime === "criterio_caja") blockers.push("cash_basis");
  return <IssueInvoiceScreen blockers={blockers} action={issueInvoice} today={madridIso()} requestId={randomUUID()} issuerAddress={profile?.fiscal_address ?? ""} />;
}
