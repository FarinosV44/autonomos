import Link from "next/link";

/** Plantilla sobria para páginas de contenido (legales, metodología, desarrolladores). */
export function PageShell({ title, lead, children, crumbs, wide }: { title: string; lead?: string; children: React.ReactNode; crumbs?: Array<{ href: string; label: string }>; wide?: boolean }) {
  return (
    // Sin «wide», una sola columna de lectura centrada; con «wide», el ancho completo del sitio.
    <div className={`mx-auto px-4 py-12 sm:px-6 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
      {crumbs && (
        <nav aria-label="Migas de pan" className="mb-6 text-sm text-tinta-3">
          <ol className="flex flex-wrap gap-1">
            {[{ href: "/", label: "Inicio" }, ...crumbs].map((c, i, all) => (
              <li key={c.href} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden>/</span>}
                {i < all.length - 1 ? <Link href={c.href} className="hover:text-tinta">{c.label}</Link> : <span aria-current="page">{c.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <h1 className="max-w-3xl text-4xl font-[750] sm:text-5xl">{title}</h1>
      {lead && <p className="mt-4 max-w-2xl text-lg text-tinta-2">{lead}</p>}
      <div className={wide ? "mt-8" : "prosa mt-8 max-w-none"}>{children}</div>
    </div>
  );
}

export function Code({ children, label }: { children: string; label?: string }) {
  return (
    <figure className="my-4 max-w-full">
      {label && <figcaption className="mb-1 text-sm text-tinta-3">{label}</figcaption>}
      <pre tabIndex={0} className="overflow-x-auto rounded-md border border-linea bg-tinta p-4 text-[0.85rem] leading-relaxed text-[#e6efe9]">
        <code>{children}</code>
      </pre>
    </figure>
  );
}
