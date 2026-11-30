/** Aviso de función de otro plan. Solo aparece con el cobro activo: con los cobros cerrados nada se limita. */
export function UpgradeNotice({ name, plan }: { name: string; plan: string }) {
  return (
    <div className="rounded-lg border border-hacienda bg-hacienda-claro p-5" data-testid="upgrade-notice">
      <p className="font-semibold">{name} es del plan {plan}</p>
      <p className="mt-1 text-tinta-2">Tu plan actual no lo incluye. Compara los planes y cambia cuando quieras, sin permanencia.</p>
      <a href="/precios/" className="btn btn-primario mt-3">Ver planes</a>
    </div>
  );
}
