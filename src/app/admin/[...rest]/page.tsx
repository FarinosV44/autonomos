import { notFound } from "next/navigation";

// Cualquier ruta /admin/... que no sea una página real: 404 dinámica para que, bajo su CSP estricta, reciba el nonce.
// Las páginas reales viven en (protected)/ y ganan a esta; esta NO comprueba sesión: un 404 es igual para todos.
export const dynamic = "force-dynamic";

export default function Page() {
  notFound();
}
