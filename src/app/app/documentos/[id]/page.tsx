import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { DocumentsResume } from "@/components/app/DocumentsResume";
import { InvoiceForm } from "@/components/app/InvoiceForm";
import { Alert, Card, PageHeader, Pill, formatCents, shortDate } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { docCategoryLabel } from "@/lib/documents/categories";
import { StoredExtraction } from "@/lib/documents/extraction";
import { buildPrefill } from "@/lib/documents/prefill";
import { errorText, STATUS_LABEL, STATUS_TONE } from "@/lib/documents/status";
import { validateExtraction } from "@/lib/documents/validate";
import { categoryLabel } from "@/lib/expense-categories";
import { madridIso } from "@/lib/madrid-date";
import { suggestionsByCategory } from "@/lib/suggestions";
import { documentAiAvailable, resumableIds, type InboxRow } from "@/server/documents/inbox";
import { requireSessionUser } from "@/server/session";
import { archiveDocuments, confirmDocument, deleteDocument, markNotDuplicate, retryDocuments, unarchiveDocument } from "../actions";

export const metadata: Metadata = { title: "Revisar documento", robots: { index: false, follow: false } };

const REVIEWABLE = ["needs_review", "validated", "duplicate"];
const StoredDuplicates = z.array(z.object({ id: z.uuid(), kind: z.enum(["document", "invoice"]), match: z.enum(["exact", "near"]) })).max(20);

interface DocRow extends InboxRow {
  storage_path: string;
  extraction: unknown;
  extraction_model: string | null;
  validation: { duplicates?: unknown; blurry?: boolean } | null;
  quality: { blurry?: boolean; blurScore?: number | null } | null;
  suggested_category: string | null;
  category_source: string | null;
  escalated: boolean;
  pages: number | null;
}

const VAT_OPTIONS = ["21", "10", "4", "0"];

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, user } = await requireSessionUser("/app/documentos/" + id + "/");
  const { data: doc } = await supabase
    .from("documents")
    .select("id,original_name,mime_type,status,created_at,issuer_name,doc_number,doc_date,doc_total_cents,currency,confidence,last_error,processing_started_at,doc_kind,storage_path,extraction,extraction_model,validation,quality,suggested_category,category_source,escalated,pages")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle<DocRow>();
  if (!doc) notFound();

  const isImage = doc.mime_type.startsWith("image/");
  const fileUrl = "/api/documentos/" + doc.id + "/archivo";
  let signedPdf: string | null = null;
  if (!isImage) {
    const { data } = await supabase.storage.from("documents").createSignedUrl(doc.storage_path, 300);
    signedPdf = data?.signedUrl ?? null;
  }
  const preview = (
    <Card title="Documento original" headingLevel={2}>
      {isImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- archivo privado servido por nuestra ruta con sesión; next/image no aplica
        <img src={fileUrl} alt={"Documento original: " + doc.original_name} className="max-h-[75vh] w-full rounded-lg border border-linea object-contain" data-testid="document-preview" />
      ) : (
        <div className="space-y-3 text-[0.95rem]">
          <p className="text-tinta-2">PDF{doc.pages ? " de " + doc.pages + (doc.pages === 1 ? " página" : " páginas") : ""}. Por seguridad no lo mostramos dentro de la aplicación.</p>
          {signedPdf && (
            <a className="btn btn-secundario" href={signedPdf} target="_blank" rel="noopener noreferrer">
              Abrir el PDF original (enlace válido 5 minutos)
            </a>
          )}
          <p>
            <a className="font-semibold underline underline-offset-2" href={fileUrl} download>
              Descargar el PDF
            </a>
          </p>
        </div>
      )}
      <p className="mt-3 text-sm text-tinta-2">{doc.original_name} · subido el {shortDate(doc.created_at)}</p>
    </Card>
  );

  const header = (
    <PageHeader
      back={{ href: "/app/documentos/", label: "Documentos" }}
      title={doc.issuer_name ?? doc.original_name}
      description={
        <span className="inline-flex flex-wrap items-center gap-2">
          <Pill tone={STATUS_TONE[doc.status] ?? "neutral"}>{STATUS_LABEL[doc.status] ?? doc.status}</Pill>
          {doc.doc_date && <span>{shortDate(doc.doc_date)}</span>}
          {doc.doc_total_cents !== null && (!doc.currency || doc.currency === "EUR") && <span className="cifra">{formatCents(Number(doc.doc_total_cents))}</span>}
        </span>
      }
    />
  );

  const deleteForm = (
    <form action={deleteDocument} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="id" value={doc.id} />
      <label className="inline-flex items-center gap-2 text-sm">
        <input type="checkbox" name="confirmar" className="size-5 accent-cuadra" />
        Sí, quiero borrar este documento
      </label>
      <button className="btn btn-secundario">Borrar</button>
    </form>
  );

  if (!REVIEWABLE.includes(doc.status) || !doc.extraction) {
    const pending = doc.status === "uploaded" || doc.status === "processing";
    const enabled = documentAiAvailable();
    let invoices: Array<{ id: string; number: string | null; total_cents: number }> = [];
    if (doc.status === "confirmed") {
      const { data } = await supabase.from("invoices").select("id,number,total_cents").eq("owner_id", user.id).eq("document_id", doc.id).neq("status", "void");
      invoices = (data ?? []) as typeof invoices;
    }
    return (
      <div className="space-y-6">
        {header}
        {pending && (
          <>
            <Alert tone={doc.last_error ? "warn" : "info"} title={doc.last_error ? "Pendiente" : "Leyendo el documento"}>
              {errorText(doc.last_error) ?? "Estamos leyendo los datos. Suele tardar menos de un minuto; puedes salir y volver."}
            </Alert>
            <DocumentsResume pendingIds={enabled ? resumableIds([doc]) : []} active={enabled && !doc.last_error} />
          </>
        )}
        {doc.status === "error" && (
          <Alert tone="error" title="No se ha podido leer">
            <p>{errorText(doc.last_error)}</p>
            <form action={retryDocuments} className="mt-3">
              <input type="hidden" name="id" value={doc.id} />
              <button className="btn btn-secundario">Volver a intentarlo</button>
            </form>
          </Alert>
        )}
        {doc.status === "archived" && (
          <Alert tone="info" title="Documento archivado">
            <form action={unarchiveDocument} className="mt-2">
              <input type="hidden" name="id" value={doc.id} />
              <button className="btn btn-secundario">Sacar del archivo</button>
            </form>
          </Alert>
        )}
        {doc.status === "confirmed" && (
          <Alert tone="success" title="Incorporado a tus ingresos y gastos">
            <ul className="mt-1 space-y-1">
              {invoices.map((i) => (
                <li key={i.id}>
                  <AppLink href={"/app/facturas/" + i.id + "/"} className="font-semibold underline underline-offset-2">
                    Ver el apunte{i.number ? " " + i.number : ""} ({formatCents(Number(i.total_cents))})
                  </AppLink>
                </li>
              ))}
            </ul>
          </Alert>
        )}
        <div className="grid gap-6 lg:grid-cols-2">{preview}</div>
        {doc.status !== "confirmed" && doc.status !== "processing" && deleteForm}
      </div>
    );
  }

  const parsed = StoredExtraction.safeParse(doc.extraction);
  if (!parsed.success) {
    return (
      <div className="space-y-6">
        {header}
        <Alert tone="error">No podemos mostrar lo leído de este documento. Regístralo a mano en «Ingresos y gastos» o vuelve a subirlo.</Alert>
        <div className="grid gap-6 lg:grid-cols-2">{preview}</div>
        {deleteForm}
      </div>
    );
  }
  const extraction = parsed.data;
  const { data: profile } = await supabase.from("profiles").select("tax_id,home_office_percent").eq("id", user.id).maybeSingle<{ tax_id: string | null; home_office_percent: number | null }>();
  // La validación se recalcula aquí (determinista): siempre con las reglas vigentes y el NIF actual del perfil.
  const validation = validateExtraction(extraction, { today: madridIso(), userTaxId: profile?.tax_id ?? null });
  const { prefill, extraLines, hints } = buildPrefill(extraction, validation, { category: doc.suggested_category ?? "otros", categoryFromRule: doc.category_source === "regla" });
  const duplicates = StoredDuplicates.safeParse(doc.validation?.duplicates ?? []);
  const dups = duplicates.success ? duplicates.data : [];
  const blurry = Boolean(doc.quality?.blurry);

  const extra =
    extraLines.length > 0 ? (
      <fieldset className="space-y-3 rounded-xl border border-linea p-4" data-testid="extra-lines">
        <legend className="px-1 font-semibold">Otros tipos de IVA de esta factura</legend>
        <p className="text-sm text-tinta-2">La factura tiene más de un tipo de IVA. Cada tipo se registra como un apunte más, con la misma fecha, proveedor y retención. Deja la base vacía para no registrarlo.</p>
        {extraLines.map((l, i) => (
          <div key={i} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={"extra_base_" + i} className="campo-etiqueta">Base imponible {i + 2}</label>
              <input id={"extra_base_" + i} name={"extra_base_" + i} inputMode="decimal" className="campo cifra-tab" defaultValue={l.base} />
            </div>
            <div>
              <label htmlFor={"extra_vat_" + i} className="campo-etiqueta">IVA {i + 2}</label>
              <select id={"extra_vat_" + i} name={"extra_vat_" + i} className="campo" defaultValue={l.vat_rate}>
                {VAT_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r} %
                  </option>
                ))}
              </select>
            </div>
          </div>
        ))}
      </fieldset>
    ) : null;

  return (
    <div className="space-y-6">
      {header}
      {dups.length > 0 && (
        <Alert tone="warn" title="Posible duplicado" testId="duplicate-warning">
          <p>Ya tienes algo muy parecido (mismo proveedor e importe en fechas cercanas). Compruébalo antes de confirmar para no contarlo dos veces.</p>
          <ul className="mt-2 space-y-1">
            {dups.map((d) => (
              <li key={d.id}>
                <AppLink className="font-semibold underline underline-offset-2" href={d.kind === "invoice" ? "/app/facturas/" + d.id + "/" : "/app/documentos/" + d.id + "/"}>
                  {d.kind === "invoice" ? "Apunte ya registrado" : "Otro documento subido"}
                </AppLink>
                {d.match === "exact" ? " (mismo número, fecha e importe)" : " (mismo importe, fecha cercana)"}
              </li>
            ))}
          </ul>
          {doc.status === "duplicate" && (
            <form action={markNotDuplicate} className="mt-3">
              <input type="hidden" name="id" value={doc.id} />
              <button className="btn btn-secundario">No es un duplicado</button>
            </form>
          )}
        </Alert>
      )}
      {blurry && (
        <Alert tone="warn" title="Foto borrosa" testId="blurry-warning">
          La foto parece borrosa: compara con atención cada dato con el documento. Si no se lee bien, haz otra foto con más luz y la cámara recta.
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-6 lg:sticky lg:top-6 lg:self-start">{preview}</div>
        <div className="space-y-6">
          {(validation.issues.length > 0 || validation.notes.length > 0) && (
            <Card title="Qué revisar" testId="review-issues">
              {validation.issues.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-[0.95rem]">
                  {validation.issues.map((i, k) => (
                    <li key={k} className={i.level === "low" ? "text-aviso" : "text-hacienda-fuerte"}>
                      {i.message}
                    </li>
                  ))}
                </ul>
              )}
              {validation.notes.length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-[0.95rem] text-tinta-2">
                  {validation.notes.map((n, k) => (
                    <li key={k}>{n}</li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          <Card title="Datos para registrar" description="Revisa y corrige lo que haga falta. Los campos marcados son los que hemos leído con dudas. Nada se registra hasta que pulses «Confirmar y registrar».">
            <p className="mb-4 text-sm text-tinta-2" data-testid="category-source">
              {doc.category_source === "regla"
                ? "Categoría según tu regla para este proveedor: «" + categoryLabel(prefill.category) + "»."
                : "Lo hemos clasificado como «" + docCategoryLabel(extraction.category) + "» (categoría «" + categoryLabel(prefill.category) + "»). La deducibilidad no la decide la IA: queda pendiente de que la revises."}
            </p>
            <InvoiceForm
              suggestions={suggestionsByCategory(profile?.home_office_percent)}
              review={{
                prefill,
                hints,
                action: confirmDocument,
                hidden: { document_id: doc.id },
                extra,
                submitLabel: "Confirmar y registrar",
              }}
            />
          </Card>
          <div className="flex flex-wrap items-center gap-3">
            <form action={archiveDocuments}>
              <input type="hidden" name="id" value={doc.id} />
              <button className="btn btn-secundario">Archivar sin registrar</button>
            </form>
          </div>
          {deleteForm}
          <p className="text-xs text-tinta-2">
            Leído con IA ({doc.extraction_model ?? "modelo desconocido"}{doc.escalated ? ", revisado con un segundo modelo" : ""}). La IA puede equivocarse: los importes y fechas se comprueban de forma automática, pero la decisión es tuya.
          </p>
        </div>
      </div>
    </div>
  );
}
