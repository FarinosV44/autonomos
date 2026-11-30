"use client";

import { calculateAutonomoNetIncome, type Region } from "@cuadra/tax-engine";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { formatEur } from "@/lib/format";

/**
 * Pieza central de la home: de lo que cobras cada mes, qué parte es de Hacienda,
 * qué parte de la Seguridad Social, qué parte son gastos y qué parte es tuya.
 * Usa el motor fiscal real (calculateAutonomoNetIncome).
 */
export function InvoiceSplit() {
  const id = useId();
  const [monthly, setMonthly] = useState(3000);
  const [region, setRegion] = useState<Region>("madrid");

  const split = useMemo(() => {
    const expensesMonthly = Math.round(monthly * 0.1);
    const r = calculateAutonomoNetIncome({ annualRevenue: monthly * 12, annualExpenses: expensesMonthly * 12, region }).result;
    const vat = monthly * 0.21;
    const collected = monthly + vat;
    const irpf = r.irpfAnnual / 12;
    const ss = r.socialSecurityMonthly;
    // Mismo neto que la calculadora de autónomos (evita diferencias de redondeo entre páginas).
    const yours = Math.max(0, r.netIncomeMonthly);
    return {
      collected,
      parts: [
        { key: "tuyo", label: "Tuyo", amount: yours, className: "bg-cuadra", text: "text-cuadra" },
        { key: "gastos", label: "Tus gastos", amount: expensesMonthly, className: "bg-tinta-3/50", text: "text-tinta-2" },
        { key: "ss", label: "Cuota de autónomos", amount: ss, className: "bg-ss", text: "text-ss" },
        { key: "irpf", label: "IRPF (Hacienda)", amount: irpf, className: "bg-hacienda", text: "text-hacienda-fuerte" },
        { key: "iva", label: "IVA (Hacienda)", amount: vat, className: "bg-hacienda/55", text: "text-hacienda-fuerte" },
      ],
    };
  }, [monthly, region]);

  return (
    <div className="rounded-lg border border-linea bg-blanco p-5 shadow-[0_1px_0_rgba(20,35,31,0.04),0_12px_32px_-16px_rgba(20,35,31,0.18)] sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <label htmlFor={`${id}-m`} className="text-sm text-tinta-2">
            Si facturas al mes, sin IVA
          </label>
          <p className="cifra text-4xl font-[750] tracking-[-0.03em] sm:text-5xl" aria-hidden>
            {formatEur(monthly, true)}
          </p>
        </div>
        <div>
          <label htmlFor={`${id}-r`} className="sr-only">
            Comunidad autónoma
          </label>
          <select id={`${id}-r`} className="campo w-auto text-sm" value={region} onChange={(e) => setRegion(e.target.value as Region)}>
            <option value="madrid">Madrid</option>
            <option value="cataluna">Cataluña</option>
            <option value="valencia">C. Valenciana</option>
            <option value="andalucia">Andalucía</option>
            <option value="otra">Otra comunidad</option>
          </select>
        </div>
      </div>
      <input
        id={`${id}-m`}
        type="range"
        min={800}
        max={12000}
        step={100}
        value={monthly}
        onChange={(e) => setMonthly(Number(e.target.value))}
        className="mt-4 w-full accent-[var(--color-cuadra)]"
        aria-valuetext={`${formatEur(monthly, true)} al mes`}
      />

      <p className="mt-5 text-sm text-tinta-2">
        Cobras <span className="cifra font-semibold text-tinta">{formatEur(split.collected, true)}</span> con IVA. Así se reparte:
      </p>
      <div className="mt-2 flex h-12 w-full overflow-hidden rounded-md" role="img" aria-label={split.parts.map((p) => `${p.label}: ${formatEur(p.amount, true)}`).join(", ")}>
        {split.parts.map((p) => (
          <div key={p.key} className={`${p.className} h-full transition-[width] duration-300 ease-out`} style={{ width: `${(p.amount / split.collected) * 100}%` }} />
        ))}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        {split.parts.map((p) => (
          <div key={p.key} className={p.key === "tuyo" ? "col-span-2 sm:col-span-1" : ""}>
            <dt className="flex items-center gap-2 text-sm text-tinta-2">
              <span aria-hidden className={`size-2.5 rounded-sm ${p.className}`} />
              {p.label}
            </dt>
            <dd className={`cifra font-semibold ${p.key === "tuyo" ? "text-2xl" : "text-lg"} ${p.text}`}>{formatEur(p.amount, true)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 border-t border-linea-suave pt-3 text-sm text-tinta-3">
        Estimación 2026 con un 10 % de gastos y sin retenciones. <Link href="/calculadora-autonomos/" className="text-cuadra underline underline-offset-2">Ajusta tu caso</Link>
      </p>
    </div>
  );
}
