import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { supabaseConfig } from "./config";

/** Session client bound to the request cookies: every query runs as the signed-in user (RLS). */
export async function createSessionClient() {
  // Request-time only: the Supabase client reads the clock (token expiry), which must never run
  // during a prerender with Cache Components.
  await connection();
  const config = supabaseConfig();
  if (!config) return null;
  const store = await cookies();
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        // Server Components cannot set cookies; the proxy refreshes the session on every /admin request.
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {}
      },
    },
  });
}

/** Service-role client for server-side writes after assertCan() (D-025). Never import from client code. */
export function createServiceClient() {
  const config = supabaseConfig();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !key) return null;
  return createClient(config.url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
