import { Cell, DataTable, Empty, FilterField, inputClass, PageHeader, Pager, Row } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { listAudit, logAdmin } from "@/server/admin/audit";
import { fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { listHref } from "@/server/admin/query";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Auditoría");

const PAGE_SIZE = 50;
const ACTIONS = ["overview.view", "users.list", "users.export", "user.view", "subscriptions.list", "content.view", "system.view", "audit.view", "admin.backup.ok", "admin.backup.fail", "admin.backup.locked"] as const;

export default async function AdminAudit({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const rawAction = Array.isArray(sp.accion) ? sp.accion[0] : sp.accion;
  const action = (ACTIONS as readonly string[]).includes(rawAction ?? "") ? (rawAction as string) : null;
  const rawAfter = Array.isArray(sp.after) ? sp.after[0] : sp.after;
  const after = rawAfter && /^\d{1,15}$/.test(rawAfter) ? Number(rawAfter) : null;
  await logAdmin(admin, "audit.view", "/admin/auditoria/", { meta: { action, paged: after !== null } });

  const page = await listAudit(admin, { after, action, limit: PAGE_SIZE });

  return (
    <>
      <PageHeader title="Auditoría" lead="Registro de accesos y acciones del backoffice, solo de inserción: ni los administradores pueden modificarlo ni borrarlo." />

      <form method="get" action="/admin/auditoria/" role="search" aria-label="Filtrar el registro" className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-linea bg-blanco p-3">
        <FilterField id="f-accion" label="Acción">
          <select id="f-accion" name="accion" defaultValue={action ?? ""} className={inputClass}>
            <option value="">Todas</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </FilterField>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
            Filtrar
          </button>
          {action && (
            <SiteLink href="/admin/auditoria/" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm no-underline">
              Limpiar
            </SiteLink>
          )}
        </div>
      </form>

      {page.rows.length === 0 ? (
        <Empty>No hay entradas con este filtro.</Empty>
      ) : (
        <>
          <DataTable caption="Registro de auditoría del backoffice" minWidth="54rem" head={[{ label: "Fecha (Madrid)" }, { label: "Administrador" }, { label: "Acción" }, { label: "Ruta" }, { label: "Objetivo" }, { label: "Detalle" }]}>
            {page.rows.map((r) => (
              <Row key={r.id}>
                <Cell nowrap>{fmtDateTime(r.at)}</Cell>
                <Cell>
                  <span className="[overflow-wrap:anywhere]">{r.admin_email ?? r.admin_id}</span>
                </Cell>
                <Cell mono>{r.action}</Cell>
                <Cell mono>{r.path ?? "—"}</Cell>
                <Cell mono>{r.target_id ?? "—"}</Cell>
                <Cell mono>{r.meta && Object.keys(r.meta).length > 0 ? JSON.stringify(r.meta) : "—"}</Cell>
              </Row>
            ))}
          </DataTable>
          <Pager
            shown={page.rows.length}
            isFirst={after === null}
            firstHref={listHref("/admin/auditoria/", { accion: action })}
            nextHref={page.next ? listHref("/admin/auditoria/", { accion: action, after: String(page.next) }) : null}
          />
        </>
      )}
    </>
  );
}
