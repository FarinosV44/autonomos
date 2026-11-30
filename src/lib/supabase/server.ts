import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { supabaseConfig } from "./config";

/** Cliente de sesión ligado a las cookies: toda consulta se ejecuta como el usuario (RLS). */
export async function createSessionClient() {
  await connection();
  const config = supabaseConfig();
  if (!config) return null;
  const store = await cookies();
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        // Los Server Components no pueden escribir cookies; el proxy refresca la sesión.
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {}
      },
    },
  });
}

/**
 * Cliente con service role SOLO para procesos de servidor tras comprobar permisos
 * (webhooks de Stripe, tareas programadas). Nunca importarlo desde código de cliente.
 */
export function createServiceClient() {
  const config = supabaseConfig();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !key) return null;
  return createClient(config.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
