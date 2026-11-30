import { SITE } from "@/content/site";

/**
 * Derivación al proyecto hermano (docs/BUSINESS-SCOPE.md). Solo se usa donde el cliente
 * tiene una necesidad real de comercio electrónico internacional (SEO-STRATEGY §6.3).
 * La URL no lleva datos personales; `context` solo identifica la página de origen.
 */
export function SisterReferral({ context, className = "", title, body }: { context: string; className?: string; title?: string; body?: string }) {
  const s = SITE.sister;
  const href = `${s.url}?${s.utm}&utm_content=${encodeURIComponent(context)}`;
  return (
    <aside aria-label="Comercio electrónico internacional" className={`rounded-lg border border-linea bg-blanco p-5 ${className}`}>
      <p className="font-semibold">{title ?? "¿Vendes online a otros países, en Amazon o importas productos?"}</p>
      <p className="mt-1 text-tinta-2">
        {body ? `${body} ` : ""}
        Esos casos ({s.covers}) los lleva {s.name}, el despacho especializado de nuestro grupo. Aquí seguimos con tu IRPF, tu IVA nacional y tu cuota de autónomos.
      </p>
      <a href={href} target="_blank" rel="noopener" className="mt-3 inline-block font-medium text-cuadra underline underline-offset-4">
        Ir a {s.name}
        <span className="sr-only"> (se abre en una pestaña nueva)</span>
      </a>
    </aside>
  );
}
