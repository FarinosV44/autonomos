import { notFound } from "next/navigation";

// Aún no hay área /admin/: 404 dinámica para que, bajo su CSP estricta, reciba el nonce de la petición.
// Cuando exista, sus páginas exactas ganarán a esta; retirar este archivo si estorba.
export const dynamic = "force-dynamic";

export default function Page() {
  notFound();
}
