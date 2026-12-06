"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { formatEurGrouped } from "@/lib/format";
import type { InvoiceSplitAmounts, Region } from "@/lib/invoice-split";

/** El motor fiscal (decimal.js) se descarga solo cuando hace falta: al interactuar o al acercarse el puntero. */
const loadSplit = () => import("@/lib/invoice-split");

/**
 * Pieza central de la home: de lo que cobras cada mes, qué parte es de Hacienda,
 * qué parte de la Seguridad Social, qué parte son gastos y qué parte es tuya.
 * Usa el motor fiscal real (src/lib/invoice-split.ts). El reparto inicial llega calculado desde el servidor (mismo HTML,
 * sin salto de diseño); el motor se carga en el navegador con import() dinámico al usar el control.
 */
export function InvoiceSplit({ initial }: { initial: { monthly: number; region: Region; amounts: InvoiceSplitAmounts } }) {
  const id = useId();
  const [monthly, setMonthly] = useState(initial.monthly);
  const [region, setRegion] = useState<Region>(initial.region);
  const [amounts, setAmounts] = useState<InvoiceSplitAmounts>(initial.amounts);
  const touched = useRef(false);

  useEffect(() => {
    // Sin interacción se conserva el reparto del servidor y no se descarga el motor.
    if (!touched.current) return;
    let current = true;
    loadSplit()
      .then((m) => {
        if (current) setAmounts(m.computeInvoiceSplit(monthly, region));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [monthly, region]);

  const split = useMemo(
    () => ({
      collected: amounts.collected,
      parts: [
        { key: "tuyo", label: "Tuyo", amount: amounts.tuyo, className: "bg-cuadra", text: "text-cuadra" },
        { key: "gastos", label: "Tus gastos", amount: amounts.gastos, className: "bg-tinta-3/50", text: "text-tinta-2" },
        { key: "ss", label: "Cuota de autónomos", amount: amounts.ss, className: "bg-ss", text: "text-ss" },
        { key: "irpf", label: "IRPF (Hacienda)", amount: amounts.irpf, className: "bg-hacienda", text: "text-hacienda-fuerte" },
        { key: "iva", label: "IVA (Hacienda)", amount: amounts.iva, className: "bg-hacienda/55", text: "text-hacienda-fuerte" },
      ],
    }),
    [amounts],
  );

  return (
    <div className="rounded-md border border-linea bg-blanco p-5 sm:p-7" onPointerEnter={() => void loadSplit()} onFocusCapture={() => void loadSplit()}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <label htmlFor={`${id}-m`} className="text-sm text-tinta-2">
            Si facturas al mes, sin IVA
          </label>
          <p className="cifra text-4xl font-[750] tracking-[-0.03em] sm:text-5xl" aria-hidden>
            {formatEurGrouped(monthly, true)}
          </p>
        </div>
        <div>
          <label htmlFor={`${id}-r`} className="sr-only">
            Comunidad autónoma
          </label>
          <select id={`${id}-r`} className="campo w-auto text-sm" value={region} onChange={(e) => {
              touched.current = true;
              setRegion(e.target.value as Region);
            }}>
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
        onChange={(e) => {
          touched.current = true;
          setMonthly(Number(e.target.value));
        }}
        className="mt-4 w-full accent-[var(--color-cuadra)]"
        aria-valuetext={`${formatEurGrouped(monthly, true)} al mes`}
      />

      <p className="mt-5 text-sm text-tinta-2">
        Cobras <span className="cifra font-semibold text-tinta">{formatEurGrouped(split.collected, true)}</span> con IVA. Así se reparte:
      </p>
      <div className="mt-2 flex h-12 w-full overflow-hidden rounded-md" role="img" aria-label={split.parts.map((p) => `${p.label}: ${formatEurGrouped(p.amount, true)}`).join(", ")}>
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
            <dd className={`cifra font-semibold ${p.key === "tuyo" ? "text-2xl" : "text-lg"} ${p.text}`}>{formatEurGrouped(p.amount, true)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 border-t border-linea-suave pt-3 text-sm text-tinta-3">
        Estimación 2026 con un 10 % de gastos y sin retenciones. <Link href="/calculadora-autonomos/" className="text-cuadra underline underline-offset-2">Ajusta tu caso</Link>
      </p>
    </div>
  );
}
