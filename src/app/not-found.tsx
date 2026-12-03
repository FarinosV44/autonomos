import type { Metadata } from "next";
import { ErrorScreen } from "@/components/errors/ErrorScreen";

// Next añade noindex a las páginas 404; se declara también aquí para que no dependa de ese detalle.
export const metadata: Metadata = { title: "Página no encontrada", robots: { index: false, follow: false } };

/**
 * 404 global. ESTÁTICA y ligera a propósito: Next incluye el not-found raíz en el árbol de TODAS las
 * páginas, así que cualquier API dinámica aquí (headers, connection…) volvería dinámico todo el sitio.
 * Por eso no lleva cabecera ni pie y usa <a> simples (ErrorScreen).
 * Las 404 bajo rutas con CSP estricta (/acceso/x/, /app/x/…) se sirven desde páginas «[...rest]» dinámicas
 * que llaman a notFound(): así reciben el nonce de la petición.
 */
export default function NotFound() {
  return (
    <ErrorScreen
      code="Error 404"
      title="No encontramos esta página"
      text="La dirección no existe o ha cambiado. Puedes volver al inicio o usar alguna de las calculadoras."
      primary={{ href: "/", label: "Volver al inicio" }}
      secondary={{ href: "/herramientas/", label: "Ver calculadoras" }}
    />
  );
}
