import { PROFESSIONAL_PROVIDER, providerFacts } from "@/content/provider";

/**
 * Datos del prestador del servicio profesional (LSSI, art. 10.1.d, y seguro de la Ley 17/2009, art. 22) en un solo
 * bloque reutilizable. Los datos salen de src/content/provider.ts; aquí solo se pintan.
 */
export function ProfessionalProviderDetails({ headingId, compact = false }: { headingId?: string; compact?: boolean }) {
  const p = PROFESSIONAL_PROVIDER;
  return (
    <div data-testid="professional-provider" className={compact ? "text-sm" : ""}>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]" aria-labelledby={headingId}>
        {providerFacts().map((f) => (
          <div key={f.label} className="contents">
            <dt className="font-semibold text-tinta">{f.label}</dt>
            <dd className="m-0 text-tinta-2 [overflow-wrap:anywhere]">
              {f.value.startsWith("https://") ? (
                <a href={f.value} rel="noopener noreferrer" className="inline-block py-1 font-medium text-cuadra underline underline-offset-4">
                  {f.value.replace("https://", "")}
                </a>
              ) : (
                f.value
              )}
            </dd>
          </div>
        ))}
        <div className="contents">
          <dt className="font-semibold text-tinta">Normas profesionales</dt>
          <dd className="m-0 text-tinta-2">
            <ul className="m-0 list-none space-y-2 p-0">
              {p.rules.map((r) => (
                <li key={r.url}>
                  <a href={r.url} rel="noopener noreferrer" className="inline-block py-1 font-medium text-cuadra underline underline-offset-4">
                    {r.name}
                  </a>
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
    </div>
  );
}
