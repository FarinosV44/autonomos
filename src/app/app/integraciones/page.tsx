import type { Metadata } from "next";
import { Card, EmptyState, PageHeader, Pill } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { createSessionClient } from "@/lib/supabase/server";
import { SITE } from "@/content/site";

export const metadata: Metadata = { title: "Conexiones con IA", robots: { index: false, follow: false } };

interface Conn { id: string; client_name: string; scopes: string[]; created_at: string; last_used_at: string | null }

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data: conns } = await supabase.from("ai_connections").select("id,client_name,scopes,created_at,last_used_at").is("revoked_at", null).returns<Conn[]>();
  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/app/ajustes/", label: "Ajustes" }} title="Conexiones con asistentes de IA" description="Decide qué asistentes y aplicaciones pueden acceder a tu cuenta, con qué permisos, y revócalos cuando quieras." />

      <Card title="Aplicaciones conectadas" padded>
        {conns && conns.length > 0 ? (
          <ul className="divide-y divide-linea-suave">
            {conns.map((c) => (
              <li key={c.id} className="py-3 first:pt-0 last:pb-0">
                <p className="romper font-semibold">{c.client_name}</p>
                <p className="text-sm text-tinta-2">Permisos: {c.scopes.join(", ")} · conectada el {c.created_at.slice(0, 10)}{c.last_used_at ? ` · último uso ${c.last_used_at.slice(0, 10)}` : ""}</p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="plug" title="Ninguna aplicación tiene acceso a tu cuenta" className="py-6" />
        )}
      </Card>

      <Card title="Usa las calculadoras desde tu IA" description="Conecta Claude, ChatGPT o Cursor a nuestras calculadoras públicas con esta dirección. No necesitan acceso a tu cuenta.">
        <pre tabIndex={0} className="max-w-full overflow-x-auto rounded-xl bg-marino p-4 text-sm text-[#e6efe9]"><code>{SITE.mcpUrl}</code></pre>
        <p className="mt-3 text-sm"><AppLink className="font-medium text-cuadra underline underline-offset-2" href="/mcp/">Instrucciones para cada asistente</AppLink></p>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Acceso de tu IA a tu cuenta" actions={<Pill tone="warn">En preparación</Pill>}>
          <p className="text-tinta-2">
            Podrás autorizar a un asistente a consultar tu resumen, tus facturas o tus borradores, con permisos separados (por ejemplo, solo lectura de impuestos). Las acciones sensibles, como contratar o enviar documentación definitiva, siempre las confirmarás aquí. Ninguna IA podrá presentar declaraciones.
          </p>
        </Card>
        <Card title="Claves de API" actions={<Pill tone="warn">Próximamente</Pill>}>
          <p className="text-tinta-2">Para conectar tus propios programas con tu cuenta. Llegarán con los planes para desarrolladores.</p>
        </Card>
      </div>
    </div>
  );
}
