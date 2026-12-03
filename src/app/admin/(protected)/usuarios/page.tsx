import { Badge, Cell, DataTable, Empty, FilterField, inputClass, PageHeader, Pager, Row } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { logAdmin } from "@/server/admin/audit";
import { readOverridesFor } from "@/server/admin/courtesy";
import { courtesyState } from "@/server/admin/courtesy-form";
import { listUsers } from "@/server/admin/data";
import { fmtDate, fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { listOverrides } from "@/server/admin/plans";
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
  const onlyCourtesy = (Array.isArray(sp.cortesia) ? sp.cortesia[0] : sp.cortesia) === "1";
  // El texto buscado no se guarda en el registro (puede ser un correo): solo su longitud.
  await logAdmin(admin, "users.list", "/admin/usuarios/", { meta: { q_len: q.length, plan, paged: after !== null, courtesy: onlyCourtesy } });

  const filters = { q: q || null, plan, cortesia: onlyCourtesy ? "1" : null };
  const exportHref = listHref("/admin/usuarios/export/", { q: q || null, plan });
  const now = new Date();

  const filterForm = (
    <form method="get" action="/admin/usuarios/" role="search" aria-label="Filtrar usuarios" className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-linea bg-blanco p-3">
      <FilterField id="f-q" label="Correo, nombre o identificador">
        <input id="f-q" name="q" type="search" defaultValue={q} maxLength={100} autoComplete="off" className={inputClass} />
      </FilterField>
      <FilterField id="f-plan" label={onlyCourtesy ? "Plan de la cortesía" : "Plan"}>
        <select id="f-plan" name="plan" defaultValue={plan ?? ""} className={inputClass}>
          <option value="">Todos</option>
          {PLANS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </FilterField>
      <label className="flex min-h-10 items-center gap-2 pb-1 text-sm">
        <input type="checkbox" name="cortesia" value="1" defaultChecked={onlyCourtesy} className="size-5" />
        Solo con cortesía activa
      </label>
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
          Filtrar
        </button>
        {(q || plan || onlyCourtesy) && (
          <SiteLink href="/admin/usuarios/" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm no-underline">
            Limpiar
          </SiteLink>
        )}
      </div>
    </form>
  );

  const header = (
    <PageHeader
      title="Usuarios"
      lead="Cuentas registradas, más recientes primero. Solo lectura: no se editan datos fiscales de nadie desde aquí; la cortesía se gestiona en la ficha de cada usuario."
      action={
        <a href={exportHref} download className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm no-underline">
          Exportar CSV
        </a>
      }
    />
  );

  if (onlyCourtesy) {
    // Filtro «con cortesía»: la lista paginada de usuarios no conoce las excepciones, así que se muestran las excepciones con cortesía activa
    // (las 200 más recientes), sin paginar. Si hay más, se acota con el buscador.
    const needle = q.toLowerCase();
    const rows = (await listOverrides(admin))
      .map((o) => ({ o, c: courtesyState(o, now) }))
      .filter((r) => r.c.state === "active")
      .filter((r) => !plan || (r.c.state === "active" && r.c.plan === plan))
      .filter((r) => !needle || (r.o.email ?? "").toLowerCase().includes(needle) || r.o.user_id.includes(needle));
    return (
      <>
        {header}
        {filterForm}
        {rows.length === 0 ? (
          <Empty>Ningún usuario tiene una cortesía activa con este filtro.</Empty>
        ) : (
          <>
            <DataTable caption="Usuarios con cortesía activa" minWidth="40rem" head={[{ label: "Correo" }, { label: "Cortesía" }, { label: "Hasta" }, { label: "Motivo" }]}>
              {rows.map(({ o, c }) => (
                <Row key={o.user_id}>
                  <Cell>
                    <SiteLink href={`/admin/usuarios/${o.user_id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                      {o.email ?? "sin correo"}
                    </SiteLink>
                  </Cell>
                  <Cell>
                    <Badge tone="info">Cortesía {c.state === "active" ? (PLAN_LABEL[c.plan] ?? c.plan) : ""}</Badge>
                  </Cell>
                  <Cell nowrap>{c.state === "active" && c.expiresAt ? fmtDate(c.expiresAt) : "Sin fecha"}</Cell>
                  <Cell>
                    <span className="[overflow-wrap:anywhere]">{o.note ?? "—"}</span>
                  </Cell>
                </Row>
              ))}
            </DataTable>
            <p className="mt-2 text-xs text-tinta-3">Se muestran las excepciones más recientes (hasta 200), sin paginar.</p>
          </>
        )}
      </>
    );
  }

  const page = await listUsers(admin, { q, plan, after, limit: PAGE_SIZE });
  // La insignia de cortesía es un añadido: si la tabla de excepciones no se puede leer, la lista sigue.
  const overrides = await readOverridesFor(
    admin,
    page.rows.map((u) => u.id),
  ).catch(() => new Map<string, { plan_override: string | null; expires_at: string | null }>());

  return (
    <>
      {header}
      {filterForm}

      {page.rows.length === 0 ? (
        <Empty>{q || plan ? "Ningún usuario coincide con el filtro." : "Todavía no hay usuarios registrados."}</Empty>
      ) : (
        <>
          <DataTable
            caption="Usuarios registrados"
            minWidth="52rem"
            head={[{ label: "Correo" }, { label: "Nombre" }, { label: "Alta" }, { label: "Último acceso" }, { label: "Plan" }, { label: "Suscripción" }, { label: "Facturas", align: "right" }]}
          >
            {page.rows.map((u) => {
              const c = courtesyState(overrides.get(u.id), now);
              return (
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
                    {c.state !== "none" && (
                      <div className="mt-1">
                        <Badge tone={c.state === "active" ? "info" : "muted"}>
                          {c.state === "active" ? `Cortesía ${PLAN_LABEL[c.plan] ?? c.plan}${c.expiresAt ? ` hasta ${fmtDate(c.expiresAt)}` : ""}` : `Cortesía caducada`}
                        </Badge>
                      </div>
                    )}
                  </Cell>
                  <Cell>{STATUS_LABEL[u.status as keyof typeof STATUS_LABEL] ?? u.status}</Cell>
                  <Cell right>{u.invoices}</Cell>
                </Row>
              );
            })}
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
