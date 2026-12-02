import "server-only";
import { FREE_UNIT_LIMIT_CENTS, RDL_43_2026, obligationsForProfile, type FiscalYear } from "@cuadra/tax-engine";
import { amortizationApplies, type FixedAssetRow } from "@/lib/fixed-assets";
import { formatDate, formatEurGrouped } from "@/lib/format";
import { findNumberingGaps, type NumberingGap } from "@/lib/quarter-close";
import { profileToObligations } from "@/lib/year-plan";
import { summarize, type InvoiceRow, type ProfileRow } from "./account";
import type { CloseItem, CloseStatus, IssuedRow } from "./trimestre";

/**
 * Lista de cierre del año con los datos de la cuenta (/app/cierre-de-ano/). Las cifras salen de `summarize` (libro registro
 * y motor fiscal) y los plazos de `obligationsForProfile` (calendario del motor); aquí no se calcula ningún impuesto. La
 * versión pública y genérica es /cierre-de-ano-autonomos/ (src/content/cierre-ano.ts).
 */

export type YearCloseItem = CloseItem & { second?: { href: string; label: string } };

export interface YearClose {
  year: number;
  /** Días que quedan hasta el 31 de diciembre del año que se cierra (0 el propio 31); null si ya pasó. */
  daysLeft: number | null;
  items: YearCloseItem[];
  warnings: string[];
}

/** Importe mínimo (céntimos) de una compra de equipos o vehículo para sugerir darla de alta como bien: por encima de la libertad de amortización. */
export const ASSET_REVIEW_MIN_BASE_CENTS = FREE_UNIT_LIMIT_CENTS;
/**
 * Categorías de gasto que suelen ser inmovilizado. Solo "equipos": la categoría "vehiculo" de la app es «Vehículo y
 * desplazamientos» (combustible, renting, taller) y daría falsos positivos; un coche comprado se da de alta a mano.
 */
export const ASSET_CATEGORIES = ["equipos"] as const;

const MAX_DETAILS = 10;
const money = (cents: number) => formatEurGrouped(cents / 100);
const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const label = (i: { number?: string | null; counterparty_name?: string | null; issue_date: string }) => `${i.number ?? "sin número"} · ${i.counterparty_name ?? "sin nombre"} · ${formatDate(i.issue_date)}`;
const more = (rows: readonly unknown[]) => (rows.length > MAX_DETAILS ? [`y ${rows.length - MAX_DETAILS} más`] : []);

const daysBetween = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

/**
 * Compras de equipos del año con base superior a 300 € que no están dadas de alta como bien: siguen contando
 * como gasto corriente entero y no se amortizan. Solo facturas de gasto confirmadas.
 */
export function assetCandidates(invoices: readonly InvoiceRow[], assets: readonly FixedAssetRow[], year: number): InvoiceRow[] {
  const linked = new Set(assets.map((a) => a.invoice_id).filter((v): v is string => Boolean(v)));
  return invoices
    .filter((i) => i.direction === "received" && i.status === "confirmed" && i.issue_date.startsWith(String(year)) && (ASSET_CATEGORIES as readonly string[]).includes(i.category ?? "") && Number(i.base_cents) > ASSET_REVIEW_MIN_BASE_CENTS && !linked.has(i.id))
    .sort((a, b) => a.issue_date.localeCompare(b.issue_date) || a.id.localeCompare(b.id));
}

export function buildYearClose(input: {
  profile: ProfileRow;
  invoices: InvoiceRow[];
  assets?: FixedAssetRow[];
  /** Facturas emitidas del año (para la numeración). */
  issued: IssuedRow[];
  issuedTruncated: boolean;
  year: FiscalYear;
  today: string;
}): YearClose {
  const { profile, invoices, year, today } = input;
  const assets = input.assets ?? [];
  const inYear = (d: string) => d.startsWith(String(year));
  const s = summarize(profile, invoices, year, new Date(`${today}T12:00:00Z`), assets);
  const items: YearCloseItem[] = [];
  const warnings: string[] = [];
  const autonomo = profile.entity_type === "autonomo";
  const december = today.slice(5, 7) === "12";

  // 1. Gastos por revisar.
  const toReview = invoices.filter((i) => i.direction === "received" && i.deductibility === "pending_review" && i.status !== "void" && inYear(i.issue_date));
  items.push(
    toReview.length === 0
      ? { id: "revisar", status: "ok", title: "Ningún gasto por revisar", text: `Todos los gastos de ${year} están marcados como deducibles o no.` }
      : {
          id: "revisar",
          status: "todo",
          title: plural(toReview.length, "gasto por revisar", "gastos por revisar"),
          text: "Mientras no los marques como deducibles o no, no restan de tu beneficio y tu IRPF y tu IVA salen más altos de lo real.",
          details: toReview.slice(0, MAX_DETAILS).map((i) => `${label(i)} · ${money(Number(i.total_cents))}`).concat(more(toReview)),
          action: { href: "/app/facturas/?filtro=revisar", label: "Revisar gastos" },
        },
  );

  // 2. Borradores e ingresos sin emitir: un borrador no entra en el libro ni en el 303 ni en el 130.
  const drafts = invoices.filter((i) => i.status === "draft" && inYear(i.issue_date));
  const draftIncome = drafts.filter((i) => i.direction === "issued");
  const draftExpenses = drafts.length - draftIncome.length;
  items.push(
    drafts.length === 0
      ? { id: "borradores", status: "ok", title: "Sin borradores ni ingresos sin emitir", text: `Todas las facturas de ${year} están confirmadas.` }
      : {
          id: "borradores",
          status: "todo",
          title: plural(drafts.length, "borrador sin confirmar", "borradores sin confirmar"),
          text: `${plural(draftIncome.length, "ingreso sin emitir", "ingresos sin emitir")} y ${plural(draftExpenses, "gasto sin confirmar", "gastos sin confirmar")}. Un borrador no entra en tu libro, ni en el 303 ni en el 130 hasta que lo confirmes: si es de ${year} y lo dejas para enero, el año se cierra sin él.`,
          details: drafts.slice(0, MAX_DETAILS).map((i) => `${i.direction === "issued" ? "Ingreso" : "Gasto"}: ${label(i)}`).concat(more(drafts)),
          action: { href: "/app/facturas/", label: "Ver facturas" },
        },
  );

  // 3 y 4. Cobros y pagos pendientes (de todos los ejercicios: una factura sin cobrar del año pasado sigue pendiente).
  const rec = s.pending.receivables;
  items.push(
    rec.pendingCount === 0
      ? { id: "cobros", status: "ok", title: "Sin facturas pendientes de cobro", text: "No hay facturas emitidas marcadas como pendientes de cobro." }
      : {
          id: "cobros",
          status: "info",
          title: `${plural(rec.pendingCount, "factura pendiente de cobro", "facturas pendientes de cobro")} (${money(rec.pendingTotalCents)})`,
          text: `${rec.overdueCount > 0 ? `${plural(rec.overdueCount, "está vencida", "están vencidas")} (${money(rec.overdueTotalCents)}). ` : ""}No cambian el impuesto de ${year}, pero sí tu caja de enero: el IVA y el IRPF se declaran aunque no hayas cobrado (salvo criterio de caja). Reclama lo vencido.`,
          details: s.pending.receivableItems.map((i) => `${i.number ?? "sin número"} · ${i.name ?? "sin nombre"} · ${money(i.totalCents)}${i.overdueDays !== null ? ` · vencida hace ${i.overdueDays} ${i.overdueDays === 1 ? "día" : "días"}` : ""}`).concat(rec.pendingCount > s.pending.receivableItems.length ? [`y ${rec.pendingCount - s.pending.receivableItems.length} más`] : []),
          action: { href: "/app/facturas/?filtro=pendientes", label: "Ver pendientes de cobro" },
        },
  );
  const pay = s.pending.payables;
  items.push(
    pay.pendingCount === 0
      ? { id: "pagos", status: "ok", title: "Sin facturas pendientes de pago", text: "No hay gastos marcados como pendientes de pago." }
      : {
          id: "pagos",
          status: "info",
          title: `${plural(pay.pendingCount, "factura pendiente de pago", "facturas pendientes de pago")} (${money(pay.pendingTotalCents)})`,
          text: `${pay.overdueCount > 0 ? `${plural(pay.overdueCount, "está vencida", "están vencidas")} (${money(pay.overdueTotalCents)}). ` : ""}Ese dinero sigue en tu cuenta pero es de tus proveedores: no lo cuentes como libre al hacer números de enero.`,
          details: s.pending.payableItems.map((i) => `${i.number ?? "sin número"} · ${i.name ?? "sin nombre"} · ${money(i.totalCents)}${i.overdueDays !== null ? ` · vencida hace ${i.overdueDays} ${i.overdueDays === 1 ? "día" : "días"}` : ""}`).concat(pay.pendingCount > s.pending.payableItems.length ? [`y ${pay.pendingCount - s.pending.payableItems.length} más`] : []),
          action: { href: "/app/facturas/?tipo=gasto&filtro=por-pagar", label: "Ver pendientes de pago" },
        },
  );

  // 5. Bienes comprados en el año sin dar de alta en Amortizaciones (no aplica en módulos: no amortizan por bien).
  if (amortizationApplies(profile)) {
    const candidates = assetCandidates(invoices, assets, year);
    items.push(
      candidates.length === 0
        ? { id: "bienes", status: "ok", title: "Sin compras de inversión por dar de alta", text: `No hay facturas de equipos o vehículo de ${year} de más de ${money(ASSET_REVIEW_MIN_BASE_CENTS)} sin su bien en Amortizaciones.` }
        : {
            id: "bienes",
            status: "todo",
            title: plural(candidates.length, "compra que parece un bien por dar de alta", "compras que parecen bienes por dar de alta"),
            text: `Facturas de equipos o vehículo de más de ${money(ASSET_REVIEW_MIN_BASE_CENTS)} sin un bien vinculado: ahora cuentan enteras como gasto corriente. Un bien que usarás varios años se amortiza; los elementos nuevos de hasta ${money(ASSET_REVIEW_MIN_BASE_CENTS)} por unidad tienen libertad de amortización. Si lo das de alta, la factura deja de contar como gasto corriente y entra el cuadro de amortización.`,
            details: candidates.slice(0, MAX_DETAILS).map((i) => `${label(i)} · base ${money(Number(i.base_cents))}`).concat(more(candidates)),
            action: { href: `/app/informes/amortizaciones/?year=${year}&factura=${candidates[0]!.id}#alta`, label: "Dar de alta el bien" },
            second: { href: "/calculadora-amortizacion/", label: "Calculadora de amortización" },
          },
    );
  }

  // 6. Saltos en la numeración de las facturas emitidas del año.
  const numbered = input.issued.filter((i) => i.status !== "draft" && i.number);
  if (numbered.length < 2) {
    items.push({ id: "numeracion", status: "info", title: "Numeración sin comprobar", text: "Necesitas al menos dos facturas emitidas numeradas para detectar saltos en la numeración." });
  } else {
    const gaps: NumberingGap[] = findNumberingGaps(numbered, { from: `${year}-01-01`, to: `${year}-12-31` });
    items.push(
      gaps.length === 0
        ? { id: "numeracion", status: "ok", title: "Numeración correlativa", text: `No hay saltos entre los números de tus facturas emitidas de ${year}.` }
        : {
            id: "numeracion",
            status: "todo",
            title: plural(gaps.length, "salto en la numeración", "saltos en la numeración"),
            text: "La numeración de las facturas debe ser correlativa. Si falta una, localízala o documenta por qué se anuló.",
            details: gaps.map((g) => `${g.label}: ${g.missingCount === 1 ? "falta" : "faltan"} ${g.missing.join(", ")}${g.missingCount > g.missing.length ? ` y ${g.missingCount - g.missing.length} más` : ""}`),
            action: { href: "/app/facturas/", label: "Ver facturas" },
          },
    );
  }
  if (input.issuedTruncated) warnings.push("Hay más facturas emitidas de las que se pueden comprobar a la vez: la numeración solo se ha revisado en parte.");

  // 7. Base de cotización frente al rendimiento previsto (regularización de la cuota, con el motor).
  if (autonomo) {
    const reg = s.retaRegularization;
    const base = profile.reta_base_monthly;
    const settings = { href: "/app/ajustes/", label: "Indicar mi base de cotización" };
    if (s.retaRegularizationSkipped === "tarifa_plana") {
      items.push({ id: "cuota", status: "info", title: "Cuota de autónomos: estás en tarifa plana", text: "Mientras dure la tarifa plana la cuota no se regulariza con tus rendimientos, así que no calculamos ninguna diferencia. Revisa tu base antes de que termine.", action: { href: "/autonomos/base-de-cotizacion/", label: "Cómo elegir la base" } });
    } else if (base == null) {
      items.push({ id: "cuota", status: "info", title: "Cuota de autónomos: falta tu base de cotización", text: "Indica la base que has elegido en el RETA y la comparamos con los rendimientos previstos del año. " + (december ? "Lo que pidas hasta el 31 de diciembre tiene efectos el 1 de enero." : "En Import@ss puedes ver desde qué fecha tendría efectos un cambio pedido ahora."), action: settings });
    } else if (reg) {
      const r = reg.result;
      const horquilla = `${money(r.expectedBaseMin * 100)} a ${money(r.expectedBaseMax * 100)}`;
      const tail = ` La regularización de este año la hace la Seguridad Social cuando Hacienda le comunica tus datos; ${december ? "lo que cambies ahora (hasta el 31 de diciembre, con efectos el 1 de enero) afecta al año siguiente" : "un cambio de base solo afecta al periodo posterior a la fecha de sus efectos"}. Estimación con tus facturas, no con los datos de la Agencia Tributaria.`;
      items.push(
        r.outcome === "sin_diferencia"
          ? { id: "cuota", status: "ok", title: "Tu base de cotización encaja con tu rendimiento previsto", text: `Tu base de ${money(r.chosenMonthlyBase * 100)}/mes está dentro de la horquilla del tramo ${r.expectedBracket} (${horquilla}) que corresponde a tus rendimientos proyectados (${money(r.projectedAnnualNetIncome * 100)} al año). No se espera regularización.${r.lowConfidence ? " Llevas pocos meses de datos: la proyección es poco fiable." : ""}` }
          : {
              id: "cuota",
              status: "todo",
              title: r.outcome === "a_pagar" ? "Cotizas por debajo de tu rendimiento previsto" : "Cotizas por encima de tu rendimiento previsto",
              text: `Tus rendimientos proyectados (${money(r.projectedAnnualNetIncome * 100)} al año) caen en el tramo ${r.expectedBracket}, con base entre ${horquilla}. Cotizas por ${money(r.chosenMonthlyBase * 100)}/mes: ${r.outcome === "a_pagar" ? `si no cambia nada, te reclamarían unos ${money(r.annualDifference * 100)} al regularizar` : `cotizas de más y te devolverían unos ${money(Math.abs(r.annualDifference) * 100)} al regularizar`}.${tail}${r.lowConfidence ? " Llevas pocos meses de datos: la proyección es poco fiable." : ""}`,
              action: { href: "/autonomos/base-de-cotizacion/", label: "Cómo cambiar la base" },
              second: { href: "/blog/regularizacion-cuota-autonomos/", label: "Cómo funciona la regularización" },
            },
      );
    } else {
      items.push({ id: "cuota", status: "info", title: "Cuota de autónomos: no hemos podido compararla", text: "Con los datos de tu cuenta no podemos proyectar tus rendimientos del año o tu base queda fuera del rango que calculamos (300 a 10.000 euros al mes). Revísala en Ajustes y consulta Import@ss.", action: settings });
    }
  }

  // 8. Renuncia o revocación de módulos (solo si el perfil está en módulos).
  const modulos = profile.estimation_mode === "modulos" || profile.irpf_regime === "modulos";
  if (modulos) {
    const w = RDL_43_2026.modulos.renunciationWindow;
    const open = today <= w.to;
    items.push(
      open
        ? {
            id: "modulos",
            status: "todo",
            title: `Renuncia o revocación de módulos hasta el ${formatDate(w.to)}`,
            text: `La disposición transitoria única del Real Decreto-ley 43/2026 abre un plazo para renunciar a la estimación objetiva para 2027, o revocar una renuncia, del ${formatDate(w.from)} al ${formatDate(w.to)} (${daysBetween(today, w.to) === 0 ? "hoy es el último día" : `te quedan ${plural(daysBetween(today, w.to), "día", "días")}`}). Se hace con una declaración censal (modelo 036). A ${formatDate(today)} no podemos confirmar que el Congreso haya convalidado el real decreto-ley: si no lo convalida, queda derogado. Decide con tus cifras y, si dudas, consulta a un asesor.`,
            action: { href: "/app/decisiones/", label: "Comparar módulos y directa" },
            second: { href: "/blog/renuncia-modulos-2027/", label: "Renunciar a módulos para 2027" },
          }
        : { id: "modulos", status: "info", title: "El plazo de renuncia a módulos para 2027 ha terminado", text: `Terminó el ${formatDate(w.to)}. Si presentaste una renuncia o una revocación, comprueba que figura en tu situación censal.`, action: { href: "/app/decisiones/", label: "Ver el asistente de decisiones" } },
    );
  }

  // 9. Plazos de enero a principios de marzo, del calendario del motor.
  const plan = obligationsForProfile(profileToObligations(profile, year, today));
  const next = String(year + 1);
  const winter = plan.obligations
    .filter((o) => o.applies !== "no")
    .flatMap((o) => o.deadlines.map((d) => ({ ...d, maybe: o.applies === "maybe" })))
    .filter((d) => d.date >= `${next}-01-01` && d.date <= `${next}-03-02` && (d.period === `4T ${year}` || d.period === String(year)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.model.localeCompare(b.model));
  items.push({
    id: "enero",
    status: "info",
    title: winter.length === 0 ? "Plazos de enero" : `${plural(winter.length, "plazo", "plazos")} hasta principios de marzo`,
    text: winter.length === 0 ? "Con los datos de tu perfil no te toca ninguna declaración del cuarto trimestre ni resumen anual. Revisa tu año fiscal si crees que falta alguna." : "Según el calendario fiscal y lo que presentas tú, ya trasladados al siguiente día hábil. Los resúmenes anuales vencen con el cuarto trimestre o poco después.",
    details: winter.map((d) => `Modelo ${d.model} · ${d.title} (${d.period}): hasta el ${formatDate(d.date)}${d.maybe ? " · según tu caso" : ""}`),
    action: { href: "/app/ano-fiscal/", label: "Ver tu año fiscal" },
    second: { href: "/app/trimestre/", label: "Cerrar el trimestre" },
  });

  const left = daysBetween(today, `${year}-12-31`);
  return { year, daysLeft: left >= 0 ? left : null, items, warnings: [...warnings, ...s.warnings] };
}

/** Estado de cada punto para el recuento («pendientes»). */
export const countTodo = (items: readonly { status: CloseStatus }[]) => items.filter((i) => i.status === "todo").length;

/**
 * Año que se cierra: el actual, salvo en enero (todavía se está cerrando el anterior, con el cuarto trimestre por presentar).
 * `show` indica si el resumen debe recordarlo (diciembre y enero).
 */
export function closingYear(today: string): { year: number; show: boolean; daysLeft: number | null } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const year = m === 1 ? y - 1 : y;
  const left = daysBetween(today, `${year}-12-31`);
  return { year, show: m === 12 || m === 1, daysLeft: left >= 0 ? left : null };
}
