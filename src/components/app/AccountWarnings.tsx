/** Avisos sobre datos que no se han podido usar tal cual en los cálculos (tipo de IVA no reconocido, importes fuera de rango, carga incompleta). */
export function AccountWarnings({ warnings }: { warnings: readonly string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div role="status" className="mt-4 space-y-2" data-testid="account-warnings">
      {warnings.map((w) => (
        <p key={w} className="rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">{w}</p>
      ))}
    </div>
  );
}
