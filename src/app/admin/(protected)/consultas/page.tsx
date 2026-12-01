import { Badge, Cell, DataTable, Empty, FilterField, inputClass, Notice, PageHeader, Pager, Row, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { logAdmin } from "@/server/admin/audit";
import { listCases } from "@/server/admin/cases";
import { CASE_ORIGIN_LABEL, CASE_STATUS_LABEL, CASE_STATUSES, caseOrigin, parseCaseStatus, type CaseStatus } from "@/server/admin/cases-query";
import { fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { encodeCursor, listHref, parseCursor, parseSearch } from "@/server/admin/query";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Consultas");

const PAGE_SIZE = 50;
const STATUS_TONE: Record<CaseStatus, "ok" | "info" | "warn" | "muted"> = {
  requested: "warn",
  quoted: "info",
  accepted: "info",
  in_progress: "info",
  waiting_client: "muted",
  closed: "ok",
  cancelled: "muted",
};

export default async function AdminCases({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const status = parseCaseStatus(sp.estado);
  const q = parseSearch(sp.q);
  const after = parseCursor(sp.after);
  // Del texto buscado solo se registra su longitud (puede contener un correo).
  await logAdmin(admin, "cases.list", "/admin/consultas/", { meta: { status, q_len: q.length, paged: after !== null } });

  const page = await listCases(admin, { status, q, after, limit: PAGE_SIZE });
  const filters = { estado: status, q: q || null };

  return (
    <>
      <PageHeader title="Consultas" lead="Consultas de soporte abiertas por los clientes o por el asistente fiscal. Puedes responder desde la ficha; el correo todavía no se envía desde aquí." />

      <div className="mb-6">
        <Notice tone="info" title="Las respuestas quedan «pendientes de enviar por correo»">
          La respuesta se guarda y el cliente la ve en su área privada. El envío por correo electrónico no está implementado: escríbele tú desde tu correo y marca la respuesta como enviada.
        </Notice>
      </div>

      <Section title="Listado">
        <form method="get" action="/admin/consultas/" role="search" aria-label="Filtrar consultas" className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-linea bg-blanco p-3">
          <FilterField id="f-q" label="Buscar (asunto, correo o id)">
            <input id="f-q" name="q" type="search" maxLength={100} defaultValue={q} className={inputClass} autoComplete="off" />
          </FilterField>
          <FilterField id="f-estado" label="Estado">
            <select id="f-estado" name="estado" defaultValue={status ?? ""} className={inputClass}>
              <option value="">Todos</option>
              {CASE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {CASE_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </FilterField>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
              Filtrar
            </button>
            {(status || q) && (
              <SiteLink href="/admin/consultas/" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm no-underline">
                Limpiar
              </SiteLink>
            )}
          </div>
        </form>

        {page.rows.length === 0 ? (
          <Empty>{status || q ? "Ninguna consulta coincide con el filtro." : "Todavía no hay consultas."}</Empty>
        ) : (
          <>
            <DataTable
              caption="Consultas"
              minWidth="56rem"
              head={[{ label: "Asunto" }, { label: "Cliente" }, { label: "Origen" }, { label: "Estado" }, { label: "Avisos" }, { label: "Mensajes", align: "right" }, { label: "Actualizada" }]}
            >
              {page.rows.map((c) => {
                const s = (CASE_STATUSES as readonly string[]).includes(c.status) ? (c.status as CaseStatus) : null;
                return (
                  <Row key={c.id}>
                    <Cell>
                      <SiteLink href={`/admin/consultas/${c.id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                        {c.title}
                      </SiteLink>
                    </Cell>
                    <Cell>
                      <span className="[overflow-wrap:anywhere]">{c.client_email ?? "sin correo"}</span>
                    </Cell>
                    <Cell>{CASE_ORIGIN_LABEL[caseOrigin(c.service_id)]}</Cell>
                    <Cell>
                      <Badge tone={s ? STATUS_TONE[s] : "muted"}>{s ? CASE_STATUS_LABEL[s] : c.status}</Badge>
                    </Cell>
                    <Cell>
                      <span className="flex flex-wrap gap-1">
                        {c.awaiting_reply && <Badge tone="warn">Espera respuesta</Badge>}
                        {c.email_pending && <Badge tone="info">Correo pendiente</Badge>}
                        {!c.awaiting_reply && !c.email_pending && <span className="text-tinta-3">—</span>}
                      </span>
                    </Cell>
                    <Cell right>{c.messages}</Cell>
                    <Cell nowrap>{fmtDateTime(c.updated_at)}</Cell>
                  </Row>
                );
              })}
            </DataTable>
            <Pager
              shown={page.rows.length}
              isFirst={after === null}
              firstHref={listHref("/admin/consultas/", filters)}
              nextHref={page.next ? listHref("/admin/consultas/", { ...filters, after: encodeCursor(page.next) }) : null}
            />
          </>
        )}
      </Section>
    </>
  );
}
