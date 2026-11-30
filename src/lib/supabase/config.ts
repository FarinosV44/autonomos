/**
 * Configuración de Supabase (adaptado de mobility-european-work/src/lib/supabase/config.ts).
 * `null` = no configurado: las áreas privadas muestran un estado "no disponible" en lugar de
 * datos falsos. La anon key es pública por diseño; todas las tablas están protegidas por RLS.
 */
export function supabaseConfig(env: NodeJS.ProcessEnv = process.env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL || undefined;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined;
  return url && anonKey ? { url, anonKey } : null;
}

export function isSupabaseConfigured(): boolean {
  return supabaseConfig() !== null;
}
