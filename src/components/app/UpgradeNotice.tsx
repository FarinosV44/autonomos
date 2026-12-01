import { Card } from "./ui/Card";

/** Aviso de función de otro plan. Solo aparece con el cobro activo: con los cobros cerrados nada se limita. */
export function UpgradeNotice({ name, plan }: { name: string; plan: string }) {
  return (
    <Card surface="amber" testId="upgrade-notice" title={`${name} está en el plan ${plan}`} description="Tu plan actual no la incluye. Compara los planes y cambia cuando quieras, sin permanencia.">
      <a href="/app/plan/#planes" className="btn btn-primario">Ver planes</a>
    </Card>
  );
}
