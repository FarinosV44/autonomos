import type { Metadata } from "next";
import { Alert, PageHeader } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { YearCloseChecklist } from "@/components/app/YearCloseChecklist";
import { madridIso } from "@/lib/madrid-date";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";
import { buildYearClose, closingYear, countTodo } from "@/server/cierre-ano";
import { isSupportedYear, loadIssued } from "@/server/trimestre";

export const metadata: Metadata = { title: "Cierre de año", robots: { index: false, follow: false } };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const today = madridIso();
  const def = closingYear(today).year;
  const asked = first(sp.ano);
  const year = asked && /^\d{4}$/.test(asked) && Number(asked) >= 2025 && Number(asked) <= Number(today.slice(0, 4)) ? Number(asked) : def;

  const header = (
    <PageHeader
      eyebrow="Cierre de año"
      title={`Cierra el año ${year}`}
      description="Lo que conviene revisar antes del 31 de diciembre, generado con los datos de tu cuenta, y lo que vence en enero."
      actions={
        <>
          <AppLink href="/app/ano-fiscal/" className="btn btn-secundario">
            Tu año fiscal
          </AppLink>
          <AppLink href="/cierre-de-ano-autonomos/" className="btn btn-secundario">
            Versión general
          </AppLink>
        </>
      }
    />
  );

  if (!isSupportedYear(year)) {
    return (
      <div className="space-y-6">
        {header}
        <Alert tone="info" title="Aún no tenemos las reglas de ese ejercicio">
          El motor fiscal todavía no tiene parámetros de {year}. Cuando se publiquen, el cierre de ese año estará disponible.
        </Alert>
      </div>
    );
  }

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const userId = data.user!.id;
  const [{ profile, invoices, warnings: loadWarnings, assets }, issued] = await Promise.all([loadAccount(supabase, userId), loadIssued(supabase, userId, year)]);
  const close = buildYearClose({ profile: profile!, invoices, assets, issued: issued.rows, issuedTruncated: issued.truncated, year, today });
  const todo = countTodo(close.items);

  return (
    <div className="space-y-6">
      {header}
      <AccountWarnings warnings={[...loadWarnings, ...close.warnings]} />
      {close.daysLeft !== null ? (
        <Alert tone={todo > 0 ? "warn" : "info"} title={close.daysLeft === 0 ? "Hoy es el último día del año" : `Te quedan ${close.daysLeft} ${close.daysLeft === 1 ? "día" : "días"} para cerrar ${year}`} testId="year-close-summary">
          {todo === 0 ? "No hay nada urgente según tus datos. Repasa los puntos informativos." : `${todo} ${todo === 1 ? "punto pendiente" : "puntos pendientes"} según tus datos.`} Lo que se devenga en {year} cuenta en {year}, aunque lo cobres o pagues en enero.
        </Alert>
      ) : (
        <Alert tone="info" title={`El año ${year} ya ha terminado`} testId="year-close-summary">
          Ya no se puede cambiar lo que se devenga en {year}, pero sí completar lo que falte en tus libros antes de las declaraciones de enero.
        </Alert>
      )}
      <Alert tone="info" title="Orientativo, y no presentamos por ti">
        Es una guía con tus datos de hoy. Los trámites (cambio de base, renuncia a módulos, declaraciones) los haces tú, o tu gestor, en Import@ss y en la sede electrónica de la Agencia Tributaria.
      </Alert>
      <YearCloseChecklist items={close.items} year={year} scope={userId.slice(0, 8)} />
    </div>
  );
}
