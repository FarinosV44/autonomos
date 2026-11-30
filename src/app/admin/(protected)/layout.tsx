import { AdminNav } from "@/components/admin/AdminNav";
import { AdminSearch } from "@/components/admin/AdminSearch";
import { adminLayoutMetadata, requireAdmin } from "@/server/admin/guard";

// Backoffice: dinámico (la CSP con nonce se decide por petición) y fuera de los índices.
export const dynamic = "force-dynamic";
// Los metadatos se resuelven aunque la guarda acabe en 404: ver adminLayoutMetadata (vacíos para un no-admin).
export const generateMetadata = adminLayoutMetadata;

/**
 * Carcasa del backoffice. `requireAdmin()` responde 404 a quien no sea admin, así que ni el menú ni el
 * layout se pintan para nadie más. La comprobación se repite en cada página: layout y página se
 * renderizan en paralelo y un `notFound()` solo del layout no protege el contenido de la página.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <div className="min-h-dvh bg-papel lg:flex">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-blanco focus:px-3 focus:py-2">
        Saltar al contenido
      </a>
      <AdminNav email={admin.user.email ?? "sin correo"} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-linea bg-blanco px-4 py-3 lg:px-8">
          <AdminSearch />
        </header>
        <main id="contenido" className="min-w-0 flex-1 px-4 py-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
