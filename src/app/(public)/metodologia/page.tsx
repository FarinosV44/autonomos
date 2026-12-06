import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/content/PageShell";
import { ENGINE_VERSION, listParamSets } from "@cuadra/tax-engine";

export const metadata: Metadata = {
  title: { absolute: "Cómo calculamos: motor fiscal con fuentes oficiales" },
  description: "Así funciona el motor fiscal de Asesoría Fiscal Digital: reglas versionadas, fuentes del BOE y la AEAT, aritmética decimal y revisión de cada cambio normativo.",
  alternates: { canonical: "/metodologia/" },
};

const STATUS: Record<string, string> = { verified: "Contrastado con la fuente oficial", pending_verification: "Pendiente de verificación final", provisional: "Provisional" };

export default function Page() {
  return (
    <PageShell title="Cómo calculamos" lead="Ninguna cifra de Asesoría Fiscal Digital la inventa una inteligencia artificial. Todas salen de un motor fiscal que puedes auditar." crumbs={[{ href: "/metodologia/", label: "Metodología" }]}>
      <h2>Reglas escritas, versionadas y con fuente</h2>
      <p>
        Cada parámetro (tramos del IRPF, bases de cotización, tipos de IVA, porcentajes de los modelos) está escrito en código con la norma de la que procede. Cuando cambia la ley no sobrescribimos nada: creamos una versión nueva. Por eso podemos reproducir cualquier cálculo antiguo con las reglas que estaban vigentes.
      </p>
      <h2>Aritmética decimal</h2>
      <p>Los importes se calculan con aritmética decimal exacta y se redondean a céntimos solo al final, como en una autoliquidación.</p>
      <h2>Cada resultado se explica</h2>
      <p>Debajo de cada cálculo verás el desglose paso a paso, las fuentes oficiales, las hipótesis y lo que no se ha tenido en cuenta.</p>
      <h2>Normas que aún no son definitivas</h2>
      <p>
        Distinguimos entre propuesta, anteproyecto, proyecto, norma publicada, norma vigente y norma derogada. Un real decreto-ley publicado pero pendiente de convalidación se aplica con aviso explícito, porque puede decaer.
      </p>
      <h2>Estado actual de las reglas</h2>
      <ul>
        {listParamSets().map((p) => (
          <li key={p.year}>
            Ejercicio {p.year}: versión {p.version}, {STATUS[p.status]} (revisado el {p.updatedAt.split("-").reverse().join("/")}).
          </li>
        ))}
      </ul>
      <p>Versión del motor: {ENGINE_VERSION}.</p>
      <h2>Revisión profesional</h2>
      <p>
        Los criterios de las calculadoras están pendientes de revisión por un profesional colegiado. Lo indicamos en cada resultado hasta que esa revisión se haya hecho; no lo daremos por revisado antes.
      </p>
      <p>
        ¿Has encontrado un error? Nos tomamos cada aviso en serio. Puedes contrastar cualquier cálculo con la <Link href="/developers/">API pública</Link>.
      </p>
    </PageShell>
  );
}
