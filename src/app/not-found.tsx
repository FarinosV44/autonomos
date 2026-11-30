import type { Metadata } from "next";

// Next añade noindex a las páginas 404; se declara también aquí para que no dependa de ese detalle.
export const metadata: Metadata = { title: "Página no encontrada", robots: { index: false, follow: false } };

/**
 * 404 global. ESTÁTICA y ligera a propósito: Next incluye el not-found raíz en el árbol de TODAS las
 * páginas, así que cualquier API dinámica aquí (headers, connection…) volvería dinámico todo el sitio.
 * Por eso no lleva cabecera ni pie y usa <a> simples.
 * Las 404 bajo rutas con CSP estricta (/acceso/x/, /app/x/…) se sirven desde páginas «[...rest]» dinámicas
 * que llaman a notFound(): así reciben el nonce de la petición.
 */
export default function NotFound() {
  return (
    <main id="contenido" className="mx-auto max-w-2xl px-4 py-24 sm:px-6">
      <p className="font-semibold text-cuadra">Error 404</p>
      <h1 className="mt-2 text-3xl font-[750]">No encontramos esta página</h1>
      <p className="mt-3 text-tinta-2">La dirección no existe o ha cambiado. Puedes volver al inicio o usar alguna de las calculadoras.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <a href="/" className="btn btn-primario px-5">
          Ir al inicio
        </a>
        <a href="/herramientas/" className="btn btn-secundario px-5">
          Ver calculadoras
        </a>
      </div>
    </main>
  );
}
