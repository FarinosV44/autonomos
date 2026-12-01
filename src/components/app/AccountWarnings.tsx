import { Alert } from "./ui/Alert";

/** Avisos sobre datos que no se han podido usar tal cual en los cálculos (tipo de IVA no reconocido, importes fuera de rango, carga incompleta). */
export function AccountWarnings({ warnings }: { warnings: readonly string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="account-warnings">
      {warnings.map((w) => (
        <Alert key={w} tone="error" live={false}>{w}</Alert>
      ))}
    </div>
  );
}
