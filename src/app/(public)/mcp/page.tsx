import type { Metadata } from "next";
import Link from "next/link";
import { Code, PageShell } from "@/components/content/PageShell";
import { SITE } from "@/content/site";
import { PUBLIC_TOOLS } from "@/server/public-tools";

export const metadata: Metadata = {
  title: "Servidor MCP de fiscalidad española para Claude, ChatGPT y Cursor",
  description: "Conecta Asesoría Fiscal Digital a tu asistente de IA: cuota de autónomos, IRPF, IVA, modelos 130 y 303, autónomo o SL y calendario fiscal con cálculos deterministas y fuentes oficiales.",
  alternates: { canonical: "/mcp/" },
};

export default function Page() {
  const url = SITE.mcpUrl;
  return (
    <PageShell
      title="Fiscalidad española para tu asistente de IA"
      lead="Nuestro servidor MCP da a Claude, ChatGPT, Cursor y otros asistentes acceso a calculadoras fiscales reales. Tu IA conversa; nosotros ponemos los números, con fuentes y desglose."
      crumbs={[{ href: "/mcp/", label: "Servidor MCP" }]}
    >
      <h2>Por qué conectarlo</h2>
      <p>
        Los modelos de lenguaje se equivocan con los tipos impositivos, los tramos y los plazos. Con este servidor, cuando preguntas «¿cuánto pagaré de autónomos si gano 2.500 € al mes?», el asistente llama a nuestro motor fiscal y te responde con la misma cifra que verías en esta web, citando la norma.
      </p>

      <h2>Dirección del servidor</h2>
      <Code>{url}</Code>
      <p>Transporte Streamable HTTP. Las herramientas públicas no necesitan cuenta ni envían datos personales.</p>

      <h2>Cómo conectarlo</h2>
      <h3>Claude (web y escritorio)</h3>
      <ol>
        <li>Abre Ajustes → Conectores → Añadir conector personalizado.</li>
        <li>Pega la dirección del servidor y guarda.</li>
        <li>En una conversación, activa el conector desde el menú de herramientas.</li>
      </ol>
      <h3>Claude Code</h3>
      <Code>{`claude mcp add --transport http cuadra ${url}`}</Code>
      <h3>ChatGPT</h3>
      <p>
        En los planes que permiten conectores personalizados, activa el modo desarrollador en Ajustes → Conectores, crea un conector nuevo con la dirección del servidor y sin autenticación. La disponibilidad depende de tu plan de ChatGPT.
      </p>
      <h3>Cursor y VS Code</h3>
      <Code label="mcp.json">{`{
  "mcpServers": {
    "asesoria-fiscal-digital": { "url": "${url}" }
  }
}`}</Code>

      <h2>Herramientas disponibles</h2>
      <ul>
        {PUBLIC_TOOLS.map((t) => (
          <li key={t.name}>
            <code>{t.name}</code>: {t.title}
          </li>
        ))}
      </ul>
      <p>
        Cada resultado incluye el desglose del cálculo, la versión de las reglas fiscales, fuentes oficiales, hipótesis, limitaciones y un identificador reproducible. El mismo cálculo en la web, en la <Link href="/developers/">API</Link> o en tu IA da exactamente el mismo resultado.
      </p>

      <h2>Privacidad</h2>
      <p>
        Las herramientas públicas no guardan lo que envías más allá de los registros técnicos necesarios para seguridad (sin importes ni datos fiscales). Ten en cuenta que lo que escribes en tu asistente lo trata también el proveedor de ese asistente, según su propia política.
      </p>
      <p>
        Próximamente podrás autorizar a tu IA a consultar tu cuenta de Asesoría Fiscal Digital con permisos concretos (por ejemplo, solo leer tu resumen trimestral) y revocarlos cuando quieras. Ninguna IA podrá presentar declaraciones en tu nombre.
      </p>

      <h2>Estado</h2>
      <p>
        Servidor en fase inicial. Aún no figura en directorios oficiales de conectores: lo anunciaremos aquí cuando la publicación esté confirmada.
      </p>
    </PageShell>
  );
}
