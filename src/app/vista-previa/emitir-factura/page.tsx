import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IssueInvoiceScreen, type IssueBlocker } from "@/components/app/IssueInvoiceScreen";
import { SITE } from "@/content/site";
import { fieldErrors } from "@/lib/invoice-input";
import { makeIssueInvoiceInput, outcomeSentence, verifactuErrorMessage, type IssueState } from "@/lib/issue-invoice";
import { madridIso } from "@/lib/madrid-date";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa de emitir factura", robots: { index: false, follow: false } };

/**
 * Vista previa de /app/facturas/emitir/ SIN sesión, solo para las pruebas end-to-end (accesibilidad, desbordes y errores
 * traducidos). Solo existe con UI_PREVIEW=1 (lo fija playwright.config.ts) y nunca en producción. La acción valida con el mismo
 * esquema que la real y, si todo es correcto, devuelve el error simulado de `?error=` (lista cerrada) ya traducido: no reserva
 * números, no escribe nada y no registra nada.
 *   ?bloqueo=certificado|caducado|perfil|caja → avisos que bloquean el botón.
 *   ?error=issuer_unverified|number_not_unique|invalid_series|period_filed|sif_not_configured|chain_busy → error tras emitir, con lo
 *   que habría pasado con la factura (no creada; anulada si el error es definitivo tras crearla; pendiente si es pasajero).
 */
const ERRORS = ["issuer_unverified", "number_not_unique", "invalid_record:invalid_series", "period_filed", "sif_not_configured", "chain_busy"] as const;
const BLOCKERS: Record<string, IssueBlocker[]> = {
  certificado: ["certificate_none"],
  caducado: ["certificate_expired"],
  perfil: ["certificate_none", "profile_incomplete"],
  caja: ["cash_basis"],
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]);
  const wanted = one("error") === "invalid_series" ? "invalid_record:invalid_series" : one("error");
  const code: string = ERRORS.find((e) => e === wanted) ?? "issuer_unverified";
  const blockers = BLOCKERS[one("bloqueo") ?? ""] ?? [];

  async function previewIssue(_prev: IssueState, form: FormData): Promise<IssueState> {
    "use server";
    if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) return { ok: false, message: "No disponible." };
    const parsed = makeIssueInvoiceInput(madridIso()).safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
    if (!parsed.success) return { ok: false, message: "Revisa los campos marcados.", errors: fieldErrors(parsed.error) };
    const outcome = code === "number_not_unique" ? outcomeSentence("voided", "2026-0007") : code === "chain_busy" ? outcomeSentence("pending", "2026-0007") : outcomeSentence("not_created");
    return { ok: false, code: code.replace("invalid_record:", ""), message: `${verifactuErrorMessage(code)} ${outcome}` };
  }

  return (
    <main id="contenido" className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <IssueInvoiceScreen blockers={blockers} action={previewIssue} today={madridIso()} requestId={randomUUID()} issuerAddress={one("domicilio") === "no" ? "" : "Calle Mayor 1, 46001 Valencia"} />
    </main>
  );
}
