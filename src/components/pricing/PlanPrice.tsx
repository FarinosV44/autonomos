import { IVA_PERCENT, priceBreakdown, type Plan } from "@/content/pricing";
import { formatEur } from "@/lib/format";

/** Precio de un plan con IVA transparente: precio sin IVA, IVA y total (mensual) y anual. Compartido por /precios/ y /app/plan/. */
export function PlanPrice({ plan, size = "lg" }: { plan: Plan; size?: "lg" | "md" }) {
  const big = size === "lg" ? "text-4xl" : "text-3xl";
  if (plan.monthly === 0) {
    return (
      <p className="mt-2">
        <span className={`cifra ${big} font-[750]`}>0 €</span>
        <span className="text-tinta-2"> para siempre</span>
      </p>
    );
  }
  const m = priceBreakdown(plan.monthly);
  const y = priceBreakdown(plan.yearly);
  return (
    <div className="mt-2">
      <p>
        {plan.fromPrice && <span className="text-sm text-tinta-2">desde </span>}
        <span className={`cifra ${big} font-[750]`}>{formatEur(m.net)}</span>
        <span className="text-tinta-2">/mes</span>
        <span className="block text-sm text-tinta-2">sin IVA</span>
      </p>
      <p className="cifra mt-1 text-sm text-tinta-2" data-testid={`iva-${plan.id}`}>
        + IVA {IVA_PERCENT} % ({formatEur(m.vat)}) = <strong className="text-tinta">{formatEur(m.total)}</strong> al mes
      </p>
      <p className="cifra text-sm text-tinta-3">
        o {formatEur(y.net)} al año sin IVA ({formatEur(y.total)} con IVA)
      </p>
    </div>
  );
}
