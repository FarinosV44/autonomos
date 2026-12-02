import { AppLink } from "@/components/app/ui/AppLink";
import type { AnnualParty, AnnualSection, TaxIdState } from "@/lib/annual-sheet";
import { MAX_REFS } from "@/server/presentation";
import { CopyButton } from "./CopyButton";
import { Pill, type PillTone } from "./ui/Pill";
import { formatMoney, shortDate } from "./ui/money";

const NIF: Record<TaxIdState, { label: string; tone: PillTone }> = {
  valid: { label: "NIF válido", tone: "ok" },
  invalid: { label: "NIF no válido", tone: "warn" },
  missing: { label: "Sin NIF", tone: "warn" },
};

/**
 * Filas de contrapartes (347) o perceptores (190 y 180) de una hoja anual. Cada fila es una tarjeta con sus campos y un botón
 * de copiar por cifra; en pantallas estrechas se apila sin desplazamiento lateral. «Sale de estas N facturas» es un
 * desplegable nativo con las facturas de la fila y un enlace para corregir cada una (sobre todo, para poner el NIF que falta).
 */
function PartyCard({ model, party, index }: { model: string; party: AnnualParty; index: number }) {
  const nif = NIF[party.taxIdState];
  const id = `parte-${model}-${index}`;
  return (
    <li className="p-4 sm:p-5" data-testid="party-row" aria-labelledby={`${id}-name`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h4 id={`${id}-name`} className="break-words font-[700]">{party.name}</h4>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <Pill tone={nif.tone}>{nif.label}</Pill>
            {party.tag && <Pill tone="neutral">{party.tag}</Pill>}
            {!party.included && <Pill tone="warn">No se incluye todavía</Pill>}
          </p>
        </div>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {party.fields.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-tinta-3">{f.label}</dt>
            <dd className="mt-0.5 flex items-center gap-2">
              <span className="cifra-tab min-w-0 break-words font-medium">{f.cents !== undefined ? formatMoney(f.cents / 100) : (f.text ?? "—")}</span>
              {f.copy && <CopyButton text={f.copy} label={`${f.label} de ${party.name}`} />}
            </dd>
          </div>
        ))}
      </dl>
      {party.quarters && (
        <div className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-tinta-3">{party.quartersLabel}</p>
          <dl className="mt-1 grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
            {party.quarters.map((c, i) => (
              <div key={i} className="flex items-baseline justify-between gap-2 sm:block">
                <dt className="text-sm text-tinta-3">{i + 1}T</dt>
                <dd className="cifra-tab font-medium">{formatMoney(c / 100)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {party.issues.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-tinta-2" data-testid="party-issues">
          {party.issues.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      {party.invoiceCount > 0 && (
        <details className="mt-3 rounded-lg border border-linea-suave bg-papel/60 px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold text-cuadra-oscuro">
            Sale de {party.invoiceCount === 1 ? "esta factura" : `estas ${party.invoiceCount} facturas`}
            <span className="sr-only"> ({party.name})</span>
          </summary>
          <ul className="mt-2 divide-y divide-linea-suave">
            {party.invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5 text-sm">
                <span className="min-w-0">
                  <span className="text-tinta-3">{shortDate(i.date)}</span> ·{" "}
                  <AppLink href={i.href ?? `/app/facturas/${i.id}/`} className="font-medium underline underline-offset-2 hover:text-cuadra-oscuro">
                    {i.who}{i.number ? ` (Nº ${i.number})` : ""}
                  </AppLink>
                  {i.note && <span className="text-tinta-3"> · {i.note}</span>}
                </span>
                <span className="cifra-tab whitespace-nowrap font-medium">{formatMoney(i.amountCents / 100)}</span>
              </li>
            ))}
          </ul>
          {party.invoiceCount > MAX_REFS && <p className="mt-1 text-xs text-tinta-3">Se muestran las primeras {MAX_REFS} de {party.invoiceCount}.</p>}
        </details>
      )}
    </li>
  );
}

export function PartiesTable({ model, section }: { model: string; section: AnnualSection }) {
  return (
    <section aria-labelledby={`sec-${model}-${section.id}`} className="space-y-2" data-testid={`seccion-${section.id}`}>
      <h3 id={`sec-${model}-${section.id}`} className="text-lg font-[700]">
        {section.title} <span className="font-normal text-tinta-3">({section.parties.length + section.truncated})</span>
      </h3>
      {section.description && <p className="text-tinta-2">{section.description}</p>}
      {section.parties.length === 0 ? (
        <p className="rounded-xl border border-linea bg-blanco p-4 text-tinta-2">Ninguna fila en esta sección.</p>
      ) : (
        <ul className="divide-y divide-linea-suave overflow-hidden rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]">
          {section.parties.map((p, i) => (
            <PartyCard key={p.key} model={model} party={p} index={i} />
          ))}
        </ul>
      )}
      {section.truncated > 0 && <p className="text-sm text-tinta-3">Se muestran las primeras {section.parties.length}; hay {section.truncated} más. Descarga el CSV para verlas todas.</p>}
    </section>
  );
}
