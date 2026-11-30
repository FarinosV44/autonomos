/**
 * Supabase settings for the admin panel (D-021). `null` = not configured: /admin renders a
 * "setup blocked" state instead of fake data (#79). The anon key is public by design; every table
 * is protected by RLS (D-025). The service key is read only in server-only modules.
 */
/** The project URL, read the same way by the panel, the lead store and the health check (#166). */
export function supabaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || undefined;
}

export function supabaseConfig(env: NodeJS.ProcessEnv = process.env) {
  const url = supabaseUrl(env);
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}
