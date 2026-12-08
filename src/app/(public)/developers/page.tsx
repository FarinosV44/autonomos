import type { Metadata } from "next";
import { Code, PageShell } from "@/components/content/PageShell";
import { SITE } from "@/content/site";
import { PUBLIC_TOOLS } from "@/server/public-tools";

export const metadata: Metadata = {
  title: { absolute: "API fiscal para desarrolladores: IRPF, IVA y autónomos" },
  description: "API REST con cálculos fiscales españoles deterministas y versionados. OpenAPI 3.1, resultados con desglose y fuentes oficiales.",
  alternates: { canonical: "/developers/" },
};

export default function Page() {
  const api = SITE.apiUrl;
  return (
    <PageShell
      title="API fiscal española"
      lead="Integra en tu software los mismos cálculos que usa Asesoría Fiscal Digital: IRPF, cuota de autónomos, IVA, facturas, modelos 111, 115, 130, 303, 390 y 347, tarifa plana, Sociedades y más. Sin mantener tablas ni perseguir el BOE."
      crumbs={[{ href: "/developers/", label: "Desarrolladores" }]}
    >
      <h2>Primer cálculo en 30 segundos</h2>
      <Code label="Petición">{`curl -X POST ${api}/tools/autonomo-net-income \\
  -H "Content-Type: application/json" \\
  -d '{"annualRevenue": 36000, "annualExpenses": 4000, "region": "valencia", "fiscalYear": 2026}'`}</Code>
      <Code label="Respuesta (resumida)">{`{
  "calculationId": "calc_…",
  "engineVersion": "0.15.0",
  "rulesetVersion": "2026@2026.1.7",
  "result": { "netIncomeMonthly": …, "socialSecurityMonthly": …, "irpfAnnual": … },
  "breakdown": [ { "ruleId": "RETA.TRAMO", "label": "…", "value": … } ],
  "sources": [ { "title": "Ley 35/2006 del IRPF", "url": "https://www.boe.es/…" } ],
  "assumptions": [ … ], "limitations": [ … ], "warnings": [ … ]
}`}</Code>

      <h2>Referencia</h2>
      <ul>
        <li>
          Especificación OpenAPI 3.1: <a href="/api/v1/openapi.json">/api/v1/openapi.json</a>
        </li>
        <li>
          Catálogo con esquemas JSON: <a href="/api/v1/tools">/api/v1/tools</a>
        </li>
        <li>
          Servidor MCP con las mismas herramientas: <a href="/mcp/">cómo conectarlo</a> y su <a href="/.well-known/mcp/server-card.json">MCP server card</a>
        </li>
        <li>
          Resumen del sitio para LLM: <a href="/llms.txt">/llms.txt</a> y <a href="/llms-full.txt">/llms-full.txt</a>. Cada página tiene versión Markdown añadiendo <code>.md</code> a su URL.
        </li>
      </ul>
      <table className="mt-4 w-full text-left text-[0.95rem]">
        <thead>
          <tr className="border-b border-linea">
            <th className="py-2 pr-4">Endpoint</th>
            <th className="py-2">Qué calcula</th>
          </tr>
        </thead>
        <tbody>
          {PUBLIC_TOOLS.map((t) => (
            <tr key={t.restId} className="border-b border-linea-suave align-top">
              <td className="py-2 pr-4"><code>POST /api/v1/tools/{t.restId}</code></td>
              <td className="py-2">{t.title}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Garantías</h2>
      <ul>
        <li>Determinismo: misma entrada y misma versión de reglas producen el mismo resultado y el mismo <code>calculationId</code>.</li>
        <li>Versionado: cada respuesta indica <code>rulesetVersion</code>. Los cambios normativos crean una versión nueva sin alterar las anteriores.</li>
        <li>Aritmética decimal: sin errores de coma flotante en importes.</li>
        <li>Cambios incompatibles solo en una nueva versión de la API (<code>/v2</code>), con aviso previo.</li>
      </ul>

      <h2>Límites y acceso</h2>
      <p>
        El acceso anónimo está limitado por IP y pensado para pruebas. Las claves de API con cuotas por plan, el entorno sandbox y los SDK de TypeScript y Python están en preparación. Si quieres integrarlo en tu producto, escríbenos desde la <a href="/contacto/">página de contacto</a>.
      </p>
      <p>Los resultados son estimaciones orientativas. Tu integración debe mostrarlos como tales y no presentarlos como asesoramiento.</p>
    </PageShell>
  );
}
