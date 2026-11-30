import { Badge, Cell, DataTable, Empty, FilterField, inputClass, PageHeader, Pager, Row } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { logAdmin } from "@/server/admin/audit";
import { listUsers } from "@/server/admin/data";
import { fmtDate, fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { encodeCursor, listHref, parseCursor, parsePlan, parseSearch, PLAN_LABEL, STATUS_LABEL } from "@/server/admin/query";
import { PLANS } from "@/content/pricing";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Usuarios");

const PAGE_SIZE = 50;

export default async function AdminUsers({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const q = parseSearch(sp.q);
  const plan = parsePlan(sp.plan);
  const after = parseCursor(sp.after);
  // El texto buscado no se guarda en el registro (puede ser un correo): solo su longitud.
  await logAdmin(admin, "users.list", "/admin/usuarios/", { meta: { q_len: q.length, plan, paged: after !== null } });

  const page = await listUsers(admin, { q, plan, after, limit: PAGE_SIZE });
  const filters = { q: q || null, plan };
  const exportHref = listHref("/admin/usuarios/export/", filters);

  return (
    <>
      <PageHeader
        title="Usuarios"
        lead="Cuentas registradas, más recientes primero. Solo lectura: no se editan datos fiscales de nadie desde aquí."
        action={
          <a href={exportHref} download className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm no-underline">
            Exportar CSV
          </a>
        }
      />

      <form method="get" action="/admin/usuarios/" role="search" aria-label="Filtrar usuarios" className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-linea bg-blanco p-3">
        <FilterField id="f-q" label="Correo, nombre o identificador">
          <input id="f-q" name="q" type="search" defaultValue={q} maxLength={100} autoComplete="off" className={inputClass} />
        </FilterField>
        <FilterField id="f-plan" label="Plan">
          <select id="f-plan" name="plan" defaultValue={plan ?? ""} className={inputClass}>
            <option value="">Todos</option>
            {PLANS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </FilterField>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
            Filtrar
          </button>
          {(q || plan) && (
            <SiteLink href="/admin/usuarios/" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm no-underline">
              Limpiar
            </SiteLink>
          )}
        </div>
      </form>

      {page.rows.length === 0 ? (
        <Empty>{q || plan ? "Ningún usuario coincide con el filtro." : "Todavía no hay usuarios registrados."}</Empty>
      ) : (
        <>
          <DataTable
            caption="Usuarios registrados"
            minWidth="52rem"
            head={[{ label: "Correo" }, { label: "Nombre" }, { label: "Alta" }, { label: "Último acceso" }, { label: "Plan" }, { label: "Suscripción" }, { label: "Facturas", align: "right" }]}
          >
            {page.rows.map((u) => (
              <Row key={u.id}>
                <Cell>
                  <SiteLink href={`/admin/usuarios/${u.id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                    {u.email ?? "sin correo"}
                  </SiteLink>
                </Cell>
                <Cell>{u.full_name ?? "—"}</Cell>
                <Cell nowrap>{fmtDate(u.created_at)}</Cell>
                <Cell nowrap>{fmtDateTime(u.last_sign_in_at)}</Cell>
                <Cell>
                  <Badge tone={u.plan === "free" ? "muted" : "ok"}>{PLAN_LABEL[u.plan] ?? u.plan}</Badge>
                </Cell>
                <Cell>{STATUS_LABEL[u.status as keyof typeof STATUS_LABEL] ?? u.status}</Cell>
                <Cell right>{u.invoices}</Cell>
              </Row>
            ))}
          </DataTable>
          <Pager
            shown={page.rows.length}
            isFirst={after === null}
            firstHref={listHref("/admin/usuarios/", filters)}
            nextHref={page.next ? listHref("/admin/usuarios/", { ...filters, after: encodeCursor(page.next) }) : null}
          />
        </>
      )}
    </>
  );
}
