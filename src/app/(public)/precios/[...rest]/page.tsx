import { notFound } from "next/navigation";

// 404 bajo una ruta con CSP estricta: dinámica para recibir el nonce de la petición (src/proxy.ts).
// El not-found raíz es estático y no puede llevarlo. No tapa rutas reales: las exactas ganan a esta.
export const dynamic = "force-dynamic";

export default function Page() {
  notFound();
}
