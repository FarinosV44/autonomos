import type { Metadata } from "next";
import Link from "next/link";
import { Code, PageShell } from "@/components/content/PageShell";
import { STATIC_PAGES } from "@/content/catalog";
import { SITE } from "@/content/site";
import { MCP_SERVER_INFO } from "@/server/mcp-info";
import { PUBLIC_TOOLS } from "@/server/public-tools";

export const metadata: Metadata = {
  title: { absolute: STATIC_PAGES.mcp.title },
  description: STATIC_PAGES.mcp.description,
  alternates: { canonical: "/mcp/", types: { "text/markdown": "/mcp.md" } },
};

export default function Page() {
  const url = SITE.mcpUrl;
  const name = MCP_SERVER_INFO.name;
  return (
    <PageShell
      title="Fiscalidad española para tu asistente de IA"
      lead="Nuestro servidor MCP da a Claude, ChatGPT, Cursor y otros asistentes acceso a calculadoras fiscales reales. Tu IA conversa; nosotros ponemos los números, con fuentes y desglose."
      crumbs={[{ href: "/mcp/", label: "Servidor MCP" }]}
    >
      <h2>Qué te permite hacer</h2>
      <p>
        MCP es la forma estándar de que un asistente de IA (Claude, ChatGPT, Cursor…) use herramientas externas. Conectas nuestro servidor una vez y, desde tu conversación habitual, puedes preguntar cosas como:
      </p>
      <ul>
        <li>«Facturo 45.000 € al año en Valencia y gasto 3.000 €: ¿cuánto me queda al mes?»</li>
        <li>«¿Cuánto me toca ingresar en el modelo 130 de este trimestre?»</li>
        <li>«¿Cuándo vence mi próximo 303?»</li>
      </ul>
      <p>
        El asistente no se inventa la cifra: llama a nuestro motor fiscal, que es determinista y está versionado, y te responde con el desglose, la versión de las reglas y las fuentes oficiales. Con los mismos datos, el resultado es el mismo en esta web, en la <Link href="/developers/">API</Link> y en tu IA.
      </p>

      <h2>Qué hace diferente a este servidor</h2>
      <ul>
        <li><strong>Cálculo con fuentes, no texto improvisado.</strong> Cada resultado incluye el desglose, las hipótesis, las limitaciones y las normas de las que sale.</li>
        <li><strong>Motor versionado y reproducible.</strong> Cada cálculo lleva la versión del motor y un identificador para repetirlo.</li>
        <li><strong>Solo lectura y sin cuenta.</strong> Las herramientas públicas no piden registro, no reciben tus datos personales y no pueden cambiar nada.</li>
        <li><strong>Tu cuenta, solo con tu permiso.</strong> El acceso de tu IA a tu cuenta con permisos que concedes y revocas está en preparación (ver más abajo). Hoy el servidor no puede leer tu cuenta.</li>
      </ul>

      <h2>Por qué conectarlo</h2>
      <p>
        Los modelos de lenguaje se equivocan con los tipos impositivos, los tramos y los plazos. Con este servidor, cuando preguntas «¿cuánto pagaré de autónomos si gano 2.500 € al mes?», el asistente llama a nuestro motor fiscal y te responde con la misma cifra que verías en esta web, citando la norma.
      </p>

      <h2>Dirección del servidor</h2>
      <Code>{url}</Code>
      <p>
        Transporte Streamable HTTP, sin autenticación. Nombre del servidor: <code>{name}</code>. Las herramientas públicas no necesitan cuenta ni envían datos personales.
      </p>
      <p>
        Ficha del servidor para clientes y directorios (MCP server card): <a href="/.well-known/mcp/server-card.json">/.well-known/mcp/server-card.json</a>. Índice del sitio para asistentes: <a href="/llms.txt">/llms.txt</a>.
      </p>

      <h2>Cómo conectarlo</h2>
      <h3>Claude (web y escritorio)</h3>
      <ol>
        <li>Abre Ajustes → Conectores → Añadir conector personalizado.</li>
        <li>Llámalo «Asesoría Fiscal Digital», pega la dirección del servidor y guarda. No necesita autenticación.</li>
        <li>En una conversación, activa el conector desde el menú de herramientas.</li>
      </ol>
      <h3>Claude Code</h3>
      <Code>{`claude mcp add --transport http ${name} ${url}`}</Code>
      <h3>ChatGPT</h3>
      <p>
        En los planes que permiten conectores personalizados, activa el modo desarrollador en Ajustes → Conectores y crea un conector llamado «Asesoría Fiscal Digital» con la dirección del servidor y sin autenticación. La disponibilidad depende de tu plan de ChatGPT.
      </p>
      <h3>Cursor</h3>
      <p>
        En Ajustes → MCP → Añadir servidor, o en el archivo <code>mcp.json</code> de Cursor (global o de tu proyecto):
      </p>
      <Code label="mcp.json">{`{
  "mcpServers": {
    "${name}": { "url": "${url}" }
  }
}`}</Code>
      <h3>VS Code</h3>
      <Code label="Terminal">{`code --add-mcp '{"name":"${name}","type":"http","url":"${url}"}'`}</Code>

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
