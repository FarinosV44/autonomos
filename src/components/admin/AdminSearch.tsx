import { SiteLink } from "@/components/layout/SiteLink";
import { MAX_SEARCH } from "@/server/admin/query";

/**
 * Buscador superior (patrón de DECA): busca usuarios por correo, nombre o identificador. Es un formulario
 * GET normal hacia /admin/usuarios/: funciona sin JavaScript y no necesita ninguna API de búsqueda.
 */
export function AdminSearch() {
  return (
    <div className="flex w-full items-center gap-3">
      <form role="search" action="/admin/usuarios/" method="get" className="flex w-full max-w-xl items-center gap-2">
        <label htmlFor="admin-q" className="sr-only">
          Buscar usuarios por correo, nombre o identificador
        </label>
        <input id="admin-q" name="q" type="search" maxLength={MAX_SEARCH} autoComplete="off" placeholder="Buscar usuario: correo, nombre o identificador" className="campo min-h-10 py-1.5 text-sm" />
        <button type="submit" className="btn btn-secundario min-h-10 shrink-0 px-4 py-1.5 text-sm">
          Buscar
        </button>
      </form>
      <a href="/" className="ml-auto hidden shrink-0 text-sm text-tinta-2 underline-offset-4 hover:underline sm:block">
        Ver el sitio
      </a>
      <SiteLink href="/app/" className="hidden shrink-0 text-sm text-tinta-2 underline-offset-4 hover:underline xl:block">
        Mi cuenta
      </SiteLink>
    </div>
  );
}
