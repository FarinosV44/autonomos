import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { SESSION_COOKIE_OPTIONS } from "./cookie-options";
import { supabaseConfig } from "./config";

/**
 * Cliente de sesión ligado a las cookies: toda consulta se ejecuta como el usuario (RLS).
 *
 * Velocidad: en un render de servidor (layout + página) se reutiliza el MISMO cliente (React cache, por petición) y su
 * `auth.getUser()` se resuelve una sola vez, en lugar de una llamada HTTP a Supabase Auth por cada componente. Fuera del
 * render (acciones, rutas API) `cache` no memoriza: cada llamada crea su cliente, como antes. Un cambio de sesión
 * (entrar, salir, MFA) olvida el usuario memorizado.
 */
export const createSessionClient = cache(buildSessionClient);

async function buildSessionClient() {
  await connection();
  const config = supabaseConfig();
  if (!config) return null;
  const store = await cookies();
  const client = createServerClient(config.url, config.anonKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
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
  return memoizeGetUser(client);
}

export function memoizeGetUser<T extends { auth: { getUser: (jwt?: string) => Promise<{ error: unknown }>; onAuthStateChange: (cb: (event: string) => void) => unknown } }>(client: T): T {
  const original = client.auth.getUser.bind(client.auth);
  let memo: ReturnType<typeof original> | null = null;
  client.auth.getUser = ((jwt?: string) => {
    if (jwt) return original(jwt);
    memo ??= original().then(
      (r) => {
        if (r.error) memo = null;
        return r;
      },
      (e: unknown) => {
        memo = null;
        throw e;
      },
    );
    return memo;
  }) as T["auth"]["getUser"];
  // INITIAL_SESSION llega sola al suscribirse y no cambia de usuario: no invalida. Entrar, salir, refrescar o verificar MFA, sí.
  // (Ojo: mfa.enroll/unenroll no emiten evento; en servidor no se listan factores después de inscribir con el mismo cliente.)
  client.auth.onAuthStateChange((event: string) => {
    if (event !== "INITIAL_SESSION") memo = null;
  });
  return client;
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
