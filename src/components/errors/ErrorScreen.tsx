import { Logo } from "@/components/brand/Logo";

/**
 * Pantalla de error común (fallo inesperado, 404, panel). Sin APIs dinámicas ni datos del servidor: se usa también desde
 * error.tsx (componente cliente) y desde el 404 estático. Enlaces con <a> simple a propósito: si algo ha fallado en el
 * enrutado, una recarga completa es lo más fiable.
 */
export function ErrorScreen({
  code,
  title,
  text,
  primary,
  secondary,
  onRetry,
  reference,
}: {
  code: string;
  title: string;
  text: string;
  primary: { href: string; label: string };
  secondary?: { href: string; label: string };
  onRetry?: () => void;
  /** Código de la incidencia (digest de Next) para citarlo al escribirnos; nunca el mensaje interno del error. */
  reference?: string;
}) {
  return (
    <main id="contenido" data-testid="error-screen" className="flex min-h-dvh items-center justify-center bg-papel px-4 py-16">
      <div className="w-full max-w-lg rounded-xl border border-linea bg-blanco p-8 text-center shadow-sm sm:p-10">
        <a href="/" aria-label="Asesoría Fiscal Digital, ir al inicio" className="inline-flex justify-center">
          <Logo />
        </a>
        <p className="mt-8 text-sm font-semibold uppercase tracking-wide text-cuadra">{code}</p>
        <h1 className="mt-2 text-2xl font-[750] tracking-[-0.02em] sm:text-3xl">{title}</h1>
        <p className="mt-3 text-tinta-2">{text}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {onRetry && (
            <button type="button" onClick={onRetry} className="btn btn-primario px-5">
              Reintentar
            </button>
          )}
          <a href={primary.href} className={`btn px-5 ${onRetry ? "btn-secundario" : "btn-primario"}`}>
            {primary.label}
          </a>
          {secondary && (
            <a href={secondary.href} className="btn btn-secundario px-5">
              {secondary.label}
            </a>
          )}
        </div>
        <p className="mt-8 text-sm text-tinta-3">
          Si se repite, escríbenos a{" "}
          <a href="mailto:comercial@asesoriafiscaldigital.es" className="font-medium text-cuadra underline underline-offset-2">
            comercial@asesoriafiscaldigital.es
          </a>
          {reference ? (
            <>
              {" "}
              indicando el código <code className="rounded bg-papel px-1.5 py-0.5 font-mono text-xs text-tinta-2">{reference}</code>
            </>
          ) : null}
          .
        </p>
      </div>
    </main>
  );
}
