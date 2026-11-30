import { Badge, Cell, DataTable, DefinitionList, Empty, Kpi, KpiGrid, PageHeader, Row, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { logAdmin } from "@/server/admin/audit";
import { contentInventory, KIND_LABEL, parseKind, SEO_LIMITS, seoFlags } from "@/server/admin/content-inventory";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { listHref } from "@/server/admin/query";
import { fmtDate } from "@/server/admin/format";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Contenido y SEO");

export default async function AdminContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const kind = parseKind(sp.tipo);
  await logAdmin(admin, "content.view", "/admin/contenido/", { meta: { kind } });
  const inv = contentInventory(undefined, kind);
  const flagged = inv.entries.filter((e) => {
    const f = seoFlags(e);
    return f.title || f.description;
  }).length;

  return (
    <>
      <PageHeader title="Contenido y SEO" lead="Páginas públicas que se anuncian a buscadores y asistentes de IA: son las mismas del sitemap, de /llms.txt y de las versiones Markdown." />

      <KpiGrid>
        <Kpi label="Páginas en el sitemap" value={inv.sitemapEntries} sub={`Última actualización: ${fmtDate(inv.newest)}`} />
        {inv.byKind.map((k) => (
          <Kpi key={k.kind} label={k.label} value={k.count} />
        ))}
      </KpiGrid>

      <Section title="Sitemap y descubrimiento">
        <DefinitionList
          items={[
            { label: "Sitemap", value: <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="text-cuadra-oscuro underline underline-offset-4">{inv.sitemapUrl}</a> },
            { label: "Entradas del sitemap", value: `${inv.sitemapEntries} (sale del catálogo único, sin páginas sueltas)` },
            { label: "robots.txt", value: <a href="/robots.txt" target="_blank" rel="noopener noreferrer" className="text-cuadra-oscuro underline underline-offset-4">/robots.txt</a> },
            { label: "Resumen para IA", value: <a href="/llms.txt" target="_blank" rel="noopener noreferrer" className="text-cuadra-oscuro underline underline-offset-4">/llms.txt</a> },
            { label: "Rutas repetidas en el catálogo", value: inv.duplicatePaths.length === 0 ? <Badge tone="ok">Ninguna</Badge> : <Badge tone="fail">{inv.duplicatePaths.join(", ")}</Badge> },
          ]}
        />
      </Section>

      <Section
        title="Páginas"
        hint={`Aviso orientativo: título de más de ${SEO_LIMITS.titleMax} caracteres o descripción fuera de ${SEO_LIMITS.descMin}-${SEO_LIMITS.descMax}. ${flagged} con aviso en este listado.`}
      >
        <nav aria-label="Filtrar por tipo" className="mb-3 flex flex-wrap gap-2 text-sm">
          <SiteLink href="/admin/contenido/" aria-current={kind === null ? "true" : undefined} className={`rounded-md border px-3 py-1.5 no-underline ${kind === null ? "border-cuadra bg-cuadra-claro font-semibold text-cuadra-oscuro" : "border-linea bg-blanco text-tinta-2 hover:border-tinta-3"}`}>
            Todas ({inv.total})
          </SiteLink>
          {inv.byKind.map((k) => (
            <SiteLink
              key={k.kind}
              href={listHref("/admin/contenido/", { tipo: k.kind })}
              aria-current={kind === k.kind ? "true" : undefined}
              className={`rounded-md border px-3 py-1.5 no-underline ${kind === k.kind ? "border-cuadra bg-cuadra-claro font-semibold text-cuadra-oscuro" : "border-linea bg-blanco text-tinta-2 hover:border-tinta-3"}`}
            >
              {k.label} ({k.count})
            </SiteLink>
          ))}
        </nav>
        {inv.entries.length === 0 ? (
          <Empty>No hay páginas de este tipo.</Empty>
        ) : (
          <DataTable caption="Páginas públicas" minWidth="56rem" head={[{ label: "Ruta" }, { label: "Título" }, { label: "Tipo" }, { label: "Actualizada" }, { label: "Título / descr." }]}>
            {inv.entries.map((e) => {
              const f = seoFlags(e);
              return (
                <Row key={e.path}>
                  <Cell>
                    <a href={e.path} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-cuadra-oscuro underline underline-offset-4 [overflow-wrap:anywhere]">
                      {e.path}
                      <span className="sr-only"> (se abre en una pestaña nueva)</span>
                    </a>
                  </Cell>
                  <Cell>{e.title}</Cell>
                  <Cell>{KIND_LABEL[e.kind]}</Cell>
                  <Cell nowrap>{fmtDate(e.updatedAt)}</Cell>
                  <Cell nowrap>
                    <span className="flex gap-1">
                      <Badge tone={f.title ? "warn" : "ok"}>{f.titleLen}</Badge>
                      <Badge tone={f.description ? "warn" : "ok"}>{f.descLen}</Badge>
                    </span>
                  </Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Section>
    </>
  );
}
