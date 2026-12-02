import type { Metadata } from "next";
import { Alert, AppIcon, Card, PageHeader, Pill, type PillTone } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { formatMoney } from "@/components/app/ui/money";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { MarkFiledForm } from "@/components/app/MarkFiledForm";
import { formatDate } from "@/lib/format";
import { madridIso } from "@/lib/madrid-date";
import { parseQuarterParams, quarterToClose, type Quarter } from "@/lib/quarter-close";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";
import { buildQuarterClose, isSupportedYear, loadFilings, loadIssued, type CloseStatus } from "@/server/trimestre";

export const metadata: Metadata = { title: "Modo trimestre", robots: { index: false, follow: false } };

const STATUS: Record<CloseStatus, { tone: PillTone; label: string }> = { ok: { tone: "ok", label: "Hecho" }, todo: { tone: "warn", label: "Pendiente" }, info: { tone: "info", label: "Para saber" } };
const OUTCOME = { a_ingresar: "A ingresar", a_compensar: "A compensar", sin_cuota: "Sin cuota" } as const;

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const today = madridIso();
  const def = quarterToClose(today);
  const asked = parseQuarterParams(sp.ano, sp.t);
  // Un trimestre que aún no ha empezado no se puede cerrar: se vuelve al que toca.
  const startsInFuture = asked ? `${asked.year}-${String((asked.quarter - 1) * 3 + 1).padStart(2, "0")}-01` > today : false;
  const { year, quarter } = asked && !startsInFuture ? asked : def;

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const userId = data.user!.id;

  const quarters = ([1, 2, 3, 4] as Quarter[]).filter((q) => `${year}-${String((q - 1) * 3 + 1).padStart(2, "0")}-01` <= today);

  if (!isSupportedYear(year)) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Modo trimestre" title={`${quarter}.º trimestre de ${year}`} description="Cierre guiado del trimestre: qué te falta, qué modelos te tocan y dejar constancia de lo presentado." />
        <Alert tone="info" title="Aún no tenemos las reglas de ese ejercicio">El motor fiscal todavía no tiene parámetros de {year}. Cuando se publiquen, el cierre de este trimestre estará disponible.</Alert>
      </div>
    );
  }

  const [{ profile, invoices, warnings: loadWarnings, assets }, issued, filings] = await Promise.all([loadAccount(supabase, userId), loadIssued(supabase, userId, year), loadFilings(supabase, userId, year, quarter)]);
  const close = buildQuarterClose({ profile: profile!, invoices, assets, issued: issued.rows, issuedTruncated: issued.truncated, filings, year, quarter, today });
  const todo = close.items.filter((i) => i.status === "todo").length;
  const pendingModels = close.models.filter((m) => !m.filing || !["filed", "receipt_received"].includes(m.filing.status)).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Modo trimestre"
        title={`Cierra el ${quarter}.º trimestre de ${year}`}
        description="Tres pasos: deja tus libros en orden, mira qué modelos te tocan y deja constancia de lo que presentes."
        actions={<AppLink href="/app/ano-fiscal/" className="btn btn-secundario">Tu año fiscal</AppLink>}
      />
      <nav aria-label="Trimestre" className="flex flex-wrap gap-2">
        {quarters.map((q) => (
          <AppLink
            key={q}
            href={`/app/trimestre/?ano=${year}&t=${q}`}
            aria-current={q === quarter ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold ${q === quarter ? "border-cuadra bg-cuadra-claro text-cuadra-oscuro" : "border-linea bg-blanco text-tinta-2 hover:border-tinta-3 hover:text-tinta"}`}
          >
            {q}.º trimestre
          </AppLink>
        ))}
      </nav>
      <AccountWarnings warnings={[...loadWarnings, ...close.warnings]} />
      {close.provisional && <Alert tone="info" title="El trimestre aún no ha terminado">Las cifras son provisionales: cambiarán con las facturas que registres hasta el último día.</Alert>}
      <Alert tone="info" title="No presentamos por ti">Aquí preparas el cierre y dejas constancia. La presentación la haces tú (o tu gestor) en la sede electrónica de la Agencia Tributaria.</Alert>

      <Card title="1. Deja tus libros en orden" description={todo === 0 ? "Todo en orden." : `${todo} ${todo === 1 ? "punto pendiente" : "puntos pendientes"}.`} testId="quarter-checklist">
        <ul className="divide-y divide-linea-suave">
          {close.items.map((it) => {
            const st = STATUS[it.status];
            return (
              <li key={it.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {it.title}
                    <Pill tone={st.tone}>{st.label}</Pill>
                  </p>
                  <p className="mt-0.5 max-w-2xl text-tinta-2">{it.text}</p>
                  {it.details && it.details.length > 0 && (
                    <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-tinta-2">
                      {it.details.map((d) => (
                        <li key={d} className="romper">{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
                {it.action && it.status !== "ok" && (
                  <AppLink href={it.action.href} className="btn btn-secundario shrink-0">
                    {it.action.label}
                    <AppIcon name="arrowRight" className="size-4" />
                  </AppLink>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card title="2. Los modelos que te tocan" description="Con los plazos del calendario fiscal del motor y las cifras que salen de tus facturas confirmadas.">
        {close.models.length === 0 ? (
          <p className="text-tinta-2">Con los datos de tu perfil no te toca ningún modelo trimestral este trimestre. <AppLink href="/app/ano-fiscal/" className="font-semibold text-cuadra underline underline-offset-2">Revisa tu año fiscal</AppLink> si crees que falta alguno.</p>
        ) : (
          <ul className="space-y-4">
            {close.models.map((m) => {
              const done = m.filing && ["filed", "receipt_received"].includes(m.filing.status);
              return (
                <li key={m.model} className="rounded-xl border border-linea p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-lg font-[700]">Modelo {m.model} · {m.title}</h3>
                      <p className="mt-0.5 text-tinta-2">Plazo hasta el {formatDate(m.due)}{m.due < today && !done ? " (vencido)" : ""}</p>
                    </div>
                    {m.amount ? (
                      <div className="sm:text-right">
                        <p className="text-sm font-medium text-tinta-2">{OUTCOME[m.amount.outcome]} <Pill tone="warn">{close.provisional ? "Provisional" : "Estimación"}</Pill></p>
                        <p className="cifra text-2xl font-[750]">{formatMoney(m.amount.euros)}</p>
                      </div>
                    ) : (
                      m.calculatorHref && (
                        <p className="max-w-sm text-sm text-tinta-2">
                          {m.amountNote && <span className="mb-1 block">{m.amountNote}</span>}
                          Importe: <AppLink href={m.calculatorHref} className="font-semibold text-cuadra underline underline-offset-2">calcúlalo con tus datos</AppLink>
                        </p>
                      )
                    )}
                  </div>
                  {done ? (
                    <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                      <Pill tone="ok">Presentado</Pill>
                      {m.filing?.filed_at && <span>el {formatDate(m.filing.filed_at.slice(0, 10))}</span>}
                      {m.filing?.receipt_csv && <span>· CSV o justificante <span className="font-mono">{m.filing.receipt_csv}</span></span>}
                      {m.filing?.receipt_document_id && <span>· justificante guardado</span>}
                    </p>
                  ) : (
                    <details className="mt-3">
                      <summary className="inline-flex min-h-10 cursor-pointer items-center font-semibold text-cuadra underline-offset-2 hover:underline">Ya lo he presentado</summary>
                      <MarkFiledForm model={m.model} year={year} quarter={quarter} today={today} />
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {close.annual.length > 0 && (
          <div className="mt-5 border-t border-linea-suave pt-4">
            <h3 className="font-semibold">Tras cerrar el año</h3>
            <ul className="mt-1 space-y-0.5 text-sm text-tinta-2">
              {close.annual.map((a) => (
                <li key={a.model}>
                  Modelo {a.model} · {a.title}: hasta el {formatDate(a.due)} ·{" "}
                  <AppLink href={`/app/impuestos/${a.model}/?ejercicio=${year}`} className="font-medium text-cuadra underline underline-offset-2" data-testid={`hoja-anual-${a.model}`}>
                    Hoja de presentación<span className="sr-only"> del modelo {a.model}</span>
                  </AppLink>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card title="3. Dejar constancia" surface="muted">
        <p className="text-tinta-2">
          {pendingModels === 0 ? "Has dejado constancia de todos los modelos de este trimestre." : `Te quedan ${pendingModels} ${pendingModels === 1 ? "modelo" : "modelos"} por marcar. `}
          Marcar un modelo como presentado solo guarda tu CSV o justificante: no envía nada a Hacienda.
        </p>
      </Card>
    </div>
  );
}
