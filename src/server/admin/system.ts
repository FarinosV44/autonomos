import "server-only";
import { CALENDAR_VERSION, ENGINE_VERSION, SUPPORTED_YEARS, listParamSets } from "@cuadra/tax-engine";
import pkg from "../../../package.json";
import { SITE } from "@/content/site";
import { supabaseConfig } from "@/lib/supabase/config";
import { mfaRequired, parseAdminEmails } from "./access";

/**
 * Estado del sistema para /admin/sistema. SOLO booleanos y versiones: nunca el valor de una variable
 * de entorno que pueda ser un secreto (claves, URLs con credenciales, correos).
 */
export interface EnvFlag {
  name: string;
  /** Qué significa que esté activa. */
  meaning: string;
  set: boolean;
}

export interface SystemInfo {
  engineVersion: string;
  calendarVersion: string;
  supportedYears: number[];
  params: { year: number; version: string; status: string; updatedAt: string }[];
  app: { name: string; version: string; next: string; node: string; nodeEnv: string; siteEnv: string; production: boolean; startedAt: string };
  flags: EnvFlag[];
  supabaseConfigured: boolean;
  billingEnabled: boolean;
  /** MFA (aal2) exigido hoy para entrar en /admin. */
  mfaRequired: boolean;
}

const has = (v: string | undefined) => Boolean(v && v.trim() !== "");

export function systemInfo(env: NodeJS.ProcessEnv = process.env): SystemInfo {
  const flags: EnvFlag[] = [
    { name: "NEXT_PUBLIC_SUPABASE_URL", meaning: "URL del proyecto Supabase", set: has(env.NEXT_PUBLIC_SUPABASE_URL) },
    { name: "NEXT_PUBLIC_SUPABASE_ANON_KEY", meaning: "Clave pública (anon) de Supabase", set: has(env.NEXT_PUBLIC_SUPABASE_ANON_KEY) },
    { name: "SUPABASE_SERVICE_ROLE_KEY", meaning: "Clave de servicio (solo servidor)", set: has(env.SUPABASE_SERVICE_ROLE_KEY) },
    { name: "STRIPE_SECRET_KEY", meaning: "Clave restringida de Stripe", set: has(env.STRIPE_SECRET_KEY) },
    { name: "STRIPE_WEBHOOK_SECRET", meaning: "Secreto de firma de los webhooks de Stripe", set: has(env.STRIPE_WEBHOOK_SECRET) },
    { name: "BILLING_ENABLED", meaning: "Cobro abierto al público (true)", set: env.BILLING_ENABLED === "true" },
    { name: "ADMIN_EMAILS", meaning: "Lista adicional de correos autorizados para /admin", set: parseAdminEmails(env.ADMIN_EMAILS) !== null },
    { name: "ADMIN_REQUIRE_MFA", meaning: "Relajar el MFA de /admin (solo fuera de producción, con «false»)", set: has(env.ADMIN_REQUIRE_MFA) },
    { name: "SITE_ENV", meaning: "Vale «production» (entorno indexable)", set: env.SITE_ENV === "production" },
  ];
  return {
    engineVersion: ENGINE_VERSION,
    calendarVersion: CALENDAR_VERSION,
    supportedYears: [...SUPPORTED_YEARS],
    params: listParamSets().map((p) => ({ year: p.year, version: p.version, status: p.status, updatedAt: p.updatedAt })),
    app: {
      name: pkg.name,
      version: pkg.version,
      next: String(pkg.dependencies.next),
      node: process.version,
      nodeEnv: env.NODE_ENV ?? "desconocido",
      siteEnv: env.SITE_ENV ?? "no definido",
      production: SITE.isProduction,
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    },
    flags,
    supabaseConfigured: supabaseConfig(env) !== null,
    billingEnabled: env.BILLING_ENABLED === "true" && has(env.STRIPE_SECRET_KEY),
    mfaRequired: mfaRequired(env),
  };
}
