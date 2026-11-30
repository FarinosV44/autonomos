import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { MCP_INSTRUCTIONS, MCP_SERVER_INFO, toolAnnotations } from "./mcp-info";
import { PUBLIC_TOOLS, runPublicTool } from "./public-tools";

/**
 * Crea un servidor MCP con el catálogo público. Se crea uno por petición (modo sin estado):
 * no hay sesiones que secuestrar ni estado compartido entre usuarios.
 */
export function createPublicMcpServer(): McpServer {
  const server = new McpServer({ ...MCP_SERVER_INFO }, { instructions: MCP_INSTRUCTIONS, capabilities: { tools: { listChanged: false } } });

  for (const tool of PUBLIC_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
        annotations: toolAnnotations(tool.title),
      },
      async (args: unknown) => {
        const out = runPublicTool(tool.name, args);
        if (!out.ok) {
          return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(out.error) }] };
        }
        const data = out.data as Record<string, unknown>;
        return {
          // Texto para clientes sin soporte de structuredContent; mismo contenido serializado.
          content: [{ type: "text" as const, text: JSON.stringify(data) }],
          structuredContent: data,
        };
      },
    );
  }
  return server;
}
