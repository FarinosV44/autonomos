"use client";

import { buildCalendar, toIcs, type CalendarInput } from "@cuadra/tax-engine";
import { useEffect, useMemo, useState } from "react";
import { madridIso } from "@/lib/madrid-date";
import { formatDate } from "@/lib/format";

const OPTIONS: Array<{ key: keyof CalendarInput; label: string }> = [
  { key: "vat", label: "Cobro IVA en mis facturas" },
  { key: "employees", label: "Tengo trabajadores o pago a profesionales con retención" },
  { key: "rentsPremises", label: "Alquilo un local u oficina" },
  { key: "intraEu", label: "Vendo o compro a empresas de otros países de la UE" },
  { key: "operations3005", label: "Algún cliente o proveedor supera 3.005,06 € al año" },
];

export function TaxCalendar() {
  const [input, setInput] = useState<CalendarInput>({ year: 2026, entity: "autonomo", irpfRegime: "directa", vat: true, employees: false, rentsPremises: false, intraEu: false, operations3005: false });
  // "Hoy" se calcula en el navegador tras montar (la página es estática: en el servidor
  // quedaría congelada la fecha de compilación) y en hora de Madrid.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    const t = madridIso();
    setToday(t);
    const y = Number(t.slice(0, 4));
    // Si ya no quedan plazos este año, se abre directamente el calendario del siguiente.
    if (y >= 2025 && y <= 2027) {
      setInput((prev) => {
        const left = buildCalendar({ ...prev, year: y }).deadlines.some((d) => d.date >= t);
        return { ...prev, year: left || y === 2027 ? y : y + 1 };
      });
    }
  }, []);
  const cal = useMemo(() => buildCalendar(input), [input]);
  // Próximo plazo: aunque el año elegido haya terminado, se busca también en el siguiente.
  const next = useMemo(() => {
    if (!today) return undefined;
    const y = Number(today.slice(0, 4));
    return [y, y + 1]
      .filter((v) => v >= 2025 && v <= 2027)
      .flatMap((v) => buildCalendar({ ...input, year: v }).deadlines)
      .filter((d) => d.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
  }, [input, today]);

  const download = () => {
    const blob = new Blob([toIcs(cal.deadlines, new Date().toISOString())], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `calendario-fiscal-${input.year}.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const byMonth = cal.deadlines.reduce<Record<string, typeof cal.deadlines>>((acc, d) => {
    const m = d.date.slice(0, 7);
    (acc[m] ??= []).push(d);
    return acc;
  }, {});

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <form className="space-y-4" onSubmit={(e) => e.preventDefault()} aria-label="Tus obligaciones">
        <div>
          <label htmlFor="cal-year" className="mb-1 block font-medium">Año</label>
          <select id="cal-year" className="campo" value={input.year} onChange={(e) => setInput({ ...input, year: Number(e.target.value) })}>
            {[2025, 2026, 2027].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="cal-entity" className="mb-1 block font-medium">Forma jurídica</label>
          <select id="cal-entity" className="campo" value={input.entity} onChange={(e) => setInput({ ...input, entity: e.target.value as "autonomo" | "sociedad" })}>
            <option value="autonomo">Autónomo</option>
            <option value="sociedad">Sociedad limitada</option>
          </select>
        </div>
        {input.entity === "autonomo" && (
          <div>
            <label htmlFor="cal-irpf" className="mb-1 block font-medium">IRPF</label>
            <select id="cal-irpf" className="campo" value={input.irpfRegime} onChange={(e) => setInput({ ...input, irpfRegime: e.target.value as CalendarInput["irpfRegime"] })}>
              <option value="directa">Estimación directa (modelo 130)</option>
              <option value="exento_130">Profesional: al menos el 70 % de mis ingresos llevan retención</option>
              <option value="modulos">Módulos (modelo 131)</option>
            </select>
          </div>
        )}
        {OPTIONS.map((o) => (
          <label key={o.key} className="flex min-h-[44px] items-start gap-3">
            <input type="checkbox" className="mt-1 size-5 accent-[var(--color-cuadra)]" checked={Boolean(input[o.key])} onChange={(e) => setInput({ ...input, [o.key]: e.target.checked })} />
            <span>{o.label}</span>
          </label>
        ))}
        <button type="button" onClick={download} className="btn btn-primario w-full">
          Añadir a mi calendario (.ics)
        </button>
      </form>

      <section aria-live="polite" aria-label="Plazos">
        {next && (
          <div className="mb-6 rounded-lg border border-hacienda/40 bg-hacienda-claro p-5">
            <p className="text-sm text-hacienda-fuerte">Próximo plazo</p>
            <p className="mt-1 text-2xl font-[750]">{formatDate(next.date)}</p>
            <p className="mt-1">Modelo {next.model} · {next.title} ({next.period})</p>
          </div>
        )}
        <ol className="space-y-8">
          {Object.entries(byMonth).map(([month, items]) => (
            <li key={month}>
              <h3 className="text-lg font-semibold capitalize">
                {new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`))}
              </h3>
              <ul className="mt-3 divide-y divide-linea-suave rounded-lg border border-linea bg-blanco">
                {items.map((d) => (
                  <li key={d.key} className={`grid grid-cols-[4.5rem_1fr] gap-3 p-4 ${today !== null && d.date < today ? "bg-linea-suave/40" : ""}`}>
                    <span className="cifra text-sm text-tinta-2">
                      <span className={today !== null && d.date < today ? "line-through" : ""}>{d.date.slice(8, 10)}/{d.date.slice(5, 7)}</span>
                      {today !== null && d.date < today && <span className="mt-0.5 block font-sans text-xs">Vencido</span>}
                    </span>
                    <span>
                      <span className="font-semibold">{/^\d/.test(d.model) ? `Modelo ${d.model}` : d.model}</span> · {d.title} <span className="text-tinta-3">({d.period})</span>
                      <span className="mt-0.5 block text-sm text-tinta-2">{d.explanation}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <ul className="mt-6 list-disc space-y-1 pl-5 text-sm text-tinta-3">
          {cal.limitations.map((l) => <li key={l}>{l}</li>)}
          {input.year === 2027 && <li>El calendario oficial de 2027 aún no está publicado: fechas calculadas con las reglas generales.</li>}
        </ul>
      </section>
    </div>
  );
}
