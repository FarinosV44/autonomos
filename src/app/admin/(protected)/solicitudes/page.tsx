import { Badge, Cell, DataTable, Empty, FilterField, inputClass, PageHeader, Pager, Row, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { REQUEST_STATUS_LABEL, REQUEST_STATUSES, serviceLabel, tierLabel } from "@/lib/advisory-request";
import { listAdvisoryRequests } from "@/server/admin/advisory";
import { parseRequestStatus, REQUEST_STATUS_TONE as STATUS_TONE } from "@/server/admin/advisory-query";
import { logAdmin } from "@/server/admin/audit";
import { fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { encodeCursor, listHref, parseCursor, parseSearch } from "@/server/admin/query";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Solicitudes Con asesor");

const PAGE_SIZE = 50;

export default async function AdminAdvisoryRequests({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const status = parseRequestStatus(sp.estado);
  const q = parseSearch(sp.q);
  const after = parseCursor(sp.after);
  // Del texto buscado solo se registra su longitud (puede contener un correo).
  await logAdmin(admin, "advisory.list", "/admin/solicitudes/", { meta: { status, q_len: q.length, paged: after !== null } });

  const page = await listAdvisoryRequests(admin, { status, q, after, limit: PAGE_SIZE });
  const filters = { estado: status, q: q || null };

  return (
    <>
      <PageHeader
        title="Solicitudes Con asesor"
        lead="Solicitudes del servicio profesional enviadas desde /con-asesor/. Respuesta comprometida: 24 horas laborables. Después se envía la hoja de encargo y, con ella, el enlace de pago de Stripe."
      />

      <Section title="Listado">
        <form method="get" action="/admin/solicitudes/" role="search" aria-label="Filtrar solicitudes" className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-linea bg-blanco p-3">
          <FilterField id="f-q" label="Buscar (nombre, correo o id)">
            <input id="f-q" name="q" type="search" maxLength={100} defaultValue={q} className={inputClass} autoComplete="off" />
          </FilterField>
          <FilterField id="f-estado" label="Estado">
            <select id="f-estado" name="estado" defaultValue={status ?? ""} className={inputClass}>
              <option value="">Todos</option>
              {REQUEST_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {REQUEST_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </FilterField>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
              Filtrar
            </button>
            {(status || q) && (
              <SiteLink href="/admin/solicitudes/" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm no-underline">
                Limpiar
              </SiteLink>
            )}
          </div>
        </form>

        {page.rows.length === 0 ? (
          <Empty>{status || q ? "Ninguna solicitud coincide con el filtro." : "Todavía no hay solicitudes."}</Empty>
        ) : (
          <>
            <DataTable caption="Solicitudes del servicio profesional" minWidth="56rem" head={[{ label: "Nombre" }, { label: "Correo" }, { label: "Necesita" }, { label: "Nivel" }, { label: "Estado" }, { label: "Recibida" }]}>
              {page.rows.map((r) => {
                const s = parseRequestStatus(r.status);
                return (
                  <Row key={r.id}>
                    <Cell>
                      <SiteLink href={`/admin/solicitudes/${r.id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                        {r.name}
                      </SiteLink>
                    </Cell>
                    <Cell>
                      <span className="[overflow-wrap:anywhere]">{r.email}</span>
                    </Cell>
                    <Cell>{serviceLabel(r.service_id)}</Cell>
                    <Cell>{tierLabel(r.tier)}</Cell>
                    <Cell>
                      <span className="flex flex-wrap gap-1">
                        <Badge tone={s ? STATUS_TONE[s] : "muted"}>{s ? REQUEST_STATUS_LABEL[s] : r.status}</Badge>
                        {r.has_payment_link && <Badge tone="info">Enlace de pago</Badge>}
                      </span>
                    </Cell>
                    <Cell nowrap>{fmtDateTime(r.created_at)}</Cell>
                  </Row>
                );
              })}
            </DataTable>
            <Pager
              shown={page.rows.length}
              isFirst={after === null}
              firstHref={listHref("/admin/solicitudes/", filters)}
              nextHref={page.next ? listHref("/admin/solicitudes/", { ...filters, after: encodeCursor(page.next) }) : null}
            />
          </>
        )}
      </Section>
    </>
  );
}
