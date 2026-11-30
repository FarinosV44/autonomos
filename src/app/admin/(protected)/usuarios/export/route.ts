import { logAdmin } from "@/server/admin/audit";
import { listAllUsers } from "@/server/admin/data";
import { requireAdmin } from "@/server/admin/guard";
import { parsePlan, parseSearch } from "@/server/admin/query";
import { usersCsv } from "@/server/admin/users-csv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tope de filas por exportación: el CSV lleva correos, así que no se vuelca la base entera de una vez. */
const MAX_ROWS = 5000;

/**
 * GET /admin/usuarios/export/?q=&plan=
 * CSV (UTF-8 con BOM, «;») de los usuarios que cumplen el filtro. Solo admins (404 para el resto, como
 * el resto del backoffice), solo con Sec-Fetch-Site same-origin/none, y cada descarga queda en el registro de
 * auditoría con el nº de filas. El filtro viaja en la URL (?q=): puede aparecer en los registros del servidor web.
 */
export async function GET(req: Request) {
  const admin = await requireAdmin();
  // Solo una navegación del propio sitio (clic en «Exportar CSV») o escrita a mano (none): otro sitio no puede
  // provocar la descarga ni leerla. Sin la cabecera (cliente no navegador), 404.
  if (!["same-origin", "none"].includes(req.headers.get("sec-fetch-site") ?? "")) return new Response(null, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const q = parseSearch(sp.get("q") ?? undefined);
  const plan = parsePlan(sp.get("plan") ?? undefined);

  const { rows, truncated } = await listAllUsers(admin, { q, plan }, MAX_ROWS);
  await logAdmin(admin, "users.export", "/admin/usuarios/export/", { meta: { rows: rows.length, truncated, q_len: q.length, plan } });

  const date = new Date().toISOString().slice(0, 10);
  return new Response(usersCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="usuarios-${date}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      ...(truncated ? { "X-Export-Truncated": `true; max=${MAX_ROWS}` } : {}),
    },
  });
}
