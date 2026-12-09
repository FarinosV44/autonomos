import type { Metadata } from "next";
import { z } from "zod";
import { DocumentsResume } from "@/components/app/DocumentsResume";
import { DocumentUploader } from "@/components/app/DocumentUploader";
import { Alert, AppIcon, Card, EmptyState, FilterBar, MOVIMIENTOS_TABS, PageHeader, Pill, RouteTabs, SearchField, formatCents, shortDate } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { categoryLabel } from "@/lib/expense-categories";
import { errorText, STATUS_FILTERS, STATUS_LABEL, STATUS_TONE, type StatusFilter } from "@/lib/documents/status";
import { DOCUMENT_AI_UNAVAILABLE } from "@/server/documents/config";
import { documentAiAvailable, isWaiting, loadInbox, loadQuota, resumableIds, type InboxRow } from "@/server/documents/inbox";
import { documentConsents } from "@/server/documents/store";
import { ocrLimitMessage } from "@/server/billing/document-limits";
import { DocumentAiNotice } from "@/components/app/DocumentAiNotice";
import { requireSessionUser } from "@/server/session";
import { archiveDocuments, createRuleFromDocument, incorporateValidated, retryDocuments } from "./actions";

export const metadata: Metadata = { title: "Documentos", robots: { index: false, follow: false } };

/** Avisos tras una acción (lista cerrada: la página nunca muestra texto que llegue en la URL). */
const AVISOS: Record<string, { tone: "success" | "info" | "warn" | "error"; text: (n: string, o: string) => string }> = {
  incorporado: { tone: "success", text: () => "Documento incorporado: ya cuenta en tus ingresos y gastos y en tus impuestos." },
  incorporados: { tone: "success", text: (n, o) => n + " documento(s) incorporado(s)." + (o !== "0" ? " " + o + " no se han incorporado: ábrelos para revisarlos uno a uno." : "") },
  archivados: { tone: "info", text: (n) => n + " documento(s) archivado(s)." },
  recuperado: { tone: "info", text: () => "Documento recuperado del archivo." },
  reintentando: { tone: "info", text: (n) => (n === "0" ? "No había documentos pendientes o con error que se puedan volver a leer entre los elegidos." : "Volvemos a intentar la lectura de " + n + " documento(s).") },
  borrado: { tone: "info", text: () => "Documento borrado." },
  borrado_bloqueado: { tone: "error", text: () => "No se puede borrar: el documento respalda una factura confirmada. Anula antes la factura si es un error." },
  borrar_sin_confirmar: { tone: "warn", text: () => "Marca la casilla de confirmación para borrar el documento." },
  regla_creada: { tone: "success", text: () => "Regla guardada: las próximas facturas de este proveedor se clasificarán así. Puedes cambiarla en Ajustes." },
  nada_seleccionado: { tone: "warn", text: () => "No has seleccionado ningún documento." },
  no_encontrado: { tone: "error", text: () => "No encontramos ese documento." },
  procesando: { tone: "warn", text: () => "Ese documento se está leyendo ahora mismo: espera a que termine." },
  no_disponible: { tone: "error", text: () => "No disponible ahora mismo. Inténtalo más tarde." },
  demasiados_reintentos: { tone: "warn", text: () => "Has pedido muchos reintentos seguidos: espera un minuto." },
  error: { tone: "error", text: () => "No se ha podido completar la acción. Inténtalo de nuevo." },
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function amount(r: InboxRow): string {
  if (r.doc_total_cents === null) return "—";
  if (r.currency && r.currency !== "EUR") return (r.doc_total_cents / 100).toLocaleString("es-ES", { minimumFractionDigits: 2 }) + " " + r.currency;
  return formatCents(r.doc_total_cents);
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, user } = await requireSessionUser("/app/documentos/");
  const sp = await searchParams;
  const estadoRaw = one(sp.estado);
  const estado: StatusFilter = estadoRaw in STATUS_FILTERS ? (estadoRaw as StatusFilter) : "todos";
  const q = one(sp.q).trim().slice(0, 80);
  const aviso = AVISOS[one(sp.aviso)];
  const avisoN = /^\d{1,4}$/.test(one(sp.n)) ? one(sp.n) : "0";
  const avisoO = /^\d{1,4}$/.test(one(sp.omitidos)) ? one(sp.omitidos) : "0";
  const reglaId = z.uuid().safeParse(one(sp.regla));

  const enabled = documentAiAvailable();
  const [rows, quota, consents] = await Promise.all([loadInbox(supabase, user.id), loadQuota(supabase, user.id), documentConsents(supabase, user.id)]);
  const needsNotice = enabled && !consents.notice;
  let offer: { id: string; issuer: string; category: string } | null = null;
  if (reglaId.success) {
    const { data } = await supabase.from("documents").select("id,issuer_name,issuer_tax_id,final_category").eq("id", reglaId.data).eq("owner_id", user.id).maybeSingle<{ id: string; issuer_name: string | null; issuer_tax_id: string | null; final_category: string | null }>();
    if (data?.issuer_tax_id && data.final_category) offer = { id: data.id, issuer: data.issuer_name ?? data.issuer_tax_id, category: data.final_category };
  }

  const filter = STATUS_FILTERS[estado];
  const needle = q.toLocaleLowerCase("es");
  const shown = rows.filter(
    (r) =>
      (filter.statuses === null ? r.status !== "archived" : (filter.statuses as readonly string[]).includes(r.status)) &&
      (!needle || [r.original_name, r.issuer_name ?? "", r.doc_number ?? ""].some((s) => s.toLocaleLowerCase("es").includes(needle))),
  );
  const count = (f: StatusFilter) => {
    const st = STATUS_FILTERS[f].statuses as readonly string[] | null;
    return rows.filter((r) => (st === null ? r.status !== "archived" : st.includes(r.status))).length;
  };
  const processing = rows.some((r) => r.status === "processing" || (r.status === "uploaded" && !isWaiting(r)));
  const href = (f: StatusFilter) => "/app/documentos/?" + new URLSearchParams({ ...(f !== "todos" ? { estado: f } : {}), ...(q ? { q } : {}) }).toString();
  const quotaText = !quota
    ? null
    : quota.used >= quota.limit && (quota.credits ?? 0) > 0
      ? "Has gastado la cuota de tu plan: usas las " + quota.credits + " lecturas que te quedan de paquetes."
    : quota.used >= quota.limit
      ? ocrLimitMessage(quota)
      : quota.kind === "trial"
        ? "Prueba gratuita: has usado " + quota.used + " de " + quota.limit + " documentos."
        : "Este mes has usado " + quota.used + " de " + quota.limit + " lecturas.";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documentos"
        description="Fotos y PDF de tus tickets y facturas. Los leemos con IA y te los dejamos preparados: tú revisas y confirmas antes de que cuenten en tus impuestos."
        actions={
          <AppLink href="/app/documentos/escanear/" className="btn btn-primario">
            <AppIcon name="camera" className="size-5" />
            Escanear factura o ticket
          </AppLink>
        }
      />
      <RouteTabs label="Ingresos y gastos" items={MOVIMIENTOS_TABS} current="documentos" />
      {aviso && (
        <Alert tone={aviso.tone} testId="aviso-accion">
          {aviso.text(avisoN, avisoO)}
        </Alert>
      )}
      {offer && (
        <Card title="¿Clasificamos así las próximas?" testId="oferta-regla">
          <p className="text-[0.95rem] text-tinta-2">
            Has cambiado ya dos veces la categoría de las facturas de <strong className="text-tinta">{offer.issuer}</strong> a «{categoryLabel(offer.category)}».
          </p>
          <form action={createRuleFromDocument} className="mt-3 flex flex-wrap gap-3">
            <input type="hidden" name="id" value={offer.id} />
            <button className="btn btn-primario">Clasificar futuras facturas de este proveedor como «{categoryLabel(offer.category)}»</button>
            <AppLink href="/app/documentos/" className="btn btn-secundario">Ahora no</AppLink>
          </form>
        </Card>
      )}
      {needsNotice && <DocumentAiNotice back="bandeja" />}
      <DocumentUploader enabled={enabled && consents.notice && consents.privacy} disabledReason={!enabled ? DOCUMENT_AI_UNAVAILABLE : !consents.privacy ? "Acepta la política de privacidad para subir documentos." : "Acepta el aviso de arriba para empezar a escanear."} compact />
      {quotaText && <p className="text-sm text-tinta-2" data-testid="quota">{quotaText} Cuenta cada lectura en la que la IA llega a leer el documento; si el servicio falla sin leerlo, no se descuenta.</p>}
      <DocumentsResume pendingIds={enabled ? resumableIds(rows, new Date(), { quotaLeft: quota ? Math.max(0, quota.limit - quota.used) + (quota.credits ?? 0) : null }) : []} active={enabled && processing} />

      <nav aria-label="Estado de los documentos">
        <ul className="flex flex-wrap gap-2">
          {(Object.keys(STATUS_FILTERS) as StatusFilter[]).map((f) => (
            <li key={f}>
              <AppLink
                href={href(f)}
                aria-current={f === estado ? "page" : undefined}
                className={"inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold " + (f === estado ? "border-cuadra bg-cuadra-claro text-cuadra-oscuro" : "border-linea bg-blanco text-tinta-2 hover:text-tinta")}
              >
                {STATUS_FILTERS[f].label}
                <span className="cifra-tab text-xs">{count(f)}</span>
              </AppLink>
            </li>
          ))}
        </ul>
      </nav>
      <FilterBar action="/app/documentos/" label="Buscar documentos">
        {estado !== "todos" && <input type="hidden" name="estado" value={estado} />}
        <SearchField name="q" label="Buscar por proveedor, número o archivo" defaultValue={q} />
      </FilterBar>

      {shown.length === 0 ? (
        <EmptyState icon="inbox" title={rows.length === 0 ? "Aún no has subido ningún documento" : "No hay documentos con este filtro"}>
          {rows.length === 0 ? "Haz una foto de un ticket o sube el PDF de una factura: te prepararemos el gasto para que solo tengas que revisarlo." : "Prueba con otro estado o borra la búsqueda."}
        </EmptyState>
      ) : (
        <form className="space-y-3" aria-label="Documentos">
          <ul className="space-y-2">
            {shown.map((r) => {
              const err = r.status === "error" || (r.status === "uploaded" && r.last_error) ? errorText(r.last_error) : null;
              return (
                <li key={r.id} className="flex items-start gap-3 rounded-2xl border border-linea bg-blanco p-4" data-testid="document-row">
                  <input type="checkbox" name="ids" value={r.id} id={"sel-" + r.id} className="mt-1 size-5 shrink-0 accent-cuadra" aria-label={"Seleccionar " + (r.issuer_name ?? r.original_name)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AppLink href={"/app/documentos/" + r.id + "/"} className="romper font-semibold text-tinta underline-offset-2 hover:underline">
                        {r.issuer_name ?? r.original_name}
                      </AppLink>
                      <Pill tone={STATUS_TONE[r.status] ?? "neutral"}>{STATUS_LABEL[r.status] ?? r.status}</Pill>
                    </div>
                    <p className="mt-1 text-sm text-tinta-2">
                      {[r.doc_date ? shortDate(r.doc_date) : null, r.doc_number ? "N.º " + r.doc_number : null, r.issuer_name ? r.original_name : null, "Subido el " + shortDate(r.created_at)].filter(Boolean).join(" · ")}
                    </p>
                    {err && <p className="mt-1 text-sm text-tinta">{err}</p>}
                  </div>
                  <p className="cifra shrink-0 text-right font-semibold">{amount(r)}</p>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-3 rounded-2xl border border-linea bg-blanco p-4">
            <p className="w-full text-sm text-tinta-2">Con los seleccionados:</p>
            <button formAction={incorporateValidated} className="btn btn-primario">
              <AppIcon name="check" className="size-5" />
              Incorporar los validados
            </button>
            <button formAction={retryDocuments} className="btn btn-secundario">Volver a intentar la lectura</button>
            <button formAction={archiveDocuments} className="btn btn-secundario">Archivar</button>
          </div>
          <p className="text-sm text-tinta-2">«Incorporar los validados» solo registra los documentos con todas las comprobaciones en verde; los gastos quedan pendientes de revisar si son deducibles. El resto, ábrelos uno a uno.</p>
        </form>
      )}
    </div>
  );
}
