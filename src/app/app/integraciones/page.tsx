import Link from "next/link";
import { createSessionClient } from "@/lib/supabase/server";
import { SITE } from "@/content/site";

interface Conn { id: string; client_name: string; scopes: string[]; created_at: string; last_used_at: string | null }

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data: conns } = await supabase.from("ai_connections").select("id,client_name,scopes,created_at,last_used_at").is("revoked_at", null).returns<Conn[]>();
  return (
    <div>
      <h1 className="text-3xl font-[750]">Inteligencia artificial e integraciones</h1>
      <p className="mt-1 max-w-2xl text-tinta-2">Decide qué asistentes y aplicaciones pueden acceder a tu cuenta, con qué permisos, y revócalos cuando quieras.</p>

      <section className="mt-8 rounded-lg border border-linea bg-blanco p-5">
        <h2 className="text-xl font-semibold">Aplicaciones conectadas</h2>
        {conns && conns.length > 0 ? (
          <ul className="mt-3 divide-y divide-linea-suave">
            {conns.map((c) => (
              <li key={c.id} className="py-3">
                <p className="font-medium">{c.client_name}</p>
                <p className="text-sm text-tinta-2">Permisos: {c.scopes.join(", ")} · conectada el {c.created_at.slice(0, 10)}{c.last_used_at ? ` · último uso ${c.last_used_at.slice(0, 10)}` : ""}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-tinta-2">Ninguna aplicación tiene acceso a tu cuenta.</p>
        )}
      </section>

      <section className="mt-6 rounded-lg border border-linea bg-blanco p-5">
        <h2 className="text-xl font-semibold">Usar las calculadoras desde tu IA</h2>
        <p className="mt-2 text-tinta-2">
          Ya puedes conectar Claude, ChatGPT o Cursor a nuestras calculadoras públicas con esta dirección. No necesitan acceso a tu cuenta:
        </p>
        <pre tabIndex={0} className="mt-3 overflow-x-auto rounded-md bg-tinta p-3 text-sm text-[#e6efe9]"><code>{SITE.mcpUrl}</code></pre>
        <p className="mt-3 text-sm text-tinta-2"><Link className="text-cuadra underline" href="/mcp/">Instrucciones para cada asistente</Link></p>
      </section>

      <section className="mt-6 rounded-lg border border-linea bg-blanco p-5">
        <h2 className="text-xl font-semibold">Acceso de tu IA a tu cuenta</h2>
        <p className="mt-2 text-tinta-2">
          En preparación: podrás autorizar a un asistente a consultar tu resumen, tus facturas o tus borradores, con permisos separados (por ejemplo, solo lectura de impuestos). Las acciones sensibles, como contratar o enviar documentación definitiva, siempre se confirmarán aquí, en Asesoría Fiscal Digital. Ninguna IA podrá presentar declaraciones.
        </p>
      </section>

      <section className="mt-6 rounded-lg border border-linea bg-blanco p-5">
        <h2 className="text-xl font-semibold">Claves de API</h2>
        <p className="mt-2 text-tinta-2">Para integraciones máquina a máquina. Disponibles próximamente con los planes para desarrolladores.</p>
      </section>
    </div>
  );
}
