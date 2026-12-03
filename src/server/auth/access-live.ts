import "server-only";
import { randomUUID } from "node:crypto";
import { clientIp } from "@cuadra/shared";
import { headers } from "next/headers";
import { SITE } from "@/content/site";
import { supabaseConfig } from "@/lib/supabase/config";
import { createServiceClient } from "@/lib/supabase/server";
import { runAfterResponse } from "@/server/email/account-emails";
import { deliverAccountEmail, failOpenStore, supabaseEmailLogStore } from "@/server/email/deliver";
import { isEmailConfigured, sendEmail } from "@/server/email/resend";
import { limiters } from "@/server/http";
import type { AccessDeps, AdminLinkApi, LimitScope } from "./email-access";

/** "app": la app envía los correos de acceso (Resend + generateLink). "supabase": los formularios llaman a Supabase desde el navegador. */
export type AccessEmailMode = "app" | "supabase";

/** Modo Resend solo con RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY y Supabase configurado (generateLink exige service role). */
export function accessEmailMode(): AccessEmailMode {
  return isEmailConfigured() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) && supabaseConfig() ? "app" : "supabase";
}

const LIMITERS: Record<LimitScope, { check(key: string): { ok: boolean } }> = {
  ip: limiters.authEmailIp,
  email: limiters.authEmailAddress,
  email_strict: limiters.authEmailAddressNoIp,
  global: limiters.authEmailGlobal,
};

/** Dependencias reales de los correos de acceso (src/server/auth/email-access.ts). */
export async function liveAccessDeps(): Promise<AccessDeps> {
  const h = await headers();
  const service = accessEmailMode() === "app" ? createServiceClient() : null;
  return {
    admin: service ? (service.auth.admin as unknown as AdminLinkApi) : null,
    queueEmail: (req) => {
      if (!service) return;
      // Si email_log no responde, el correo sale igual: lo acota el tope global (authEmailGlobal), que se comprueba antes.
      runAfterResponse(() =>
        deliverAccountEmail(
          { isConfigured: () => isEmailConfigured(), store: failOpenStore(supabaseEmailLogStore(service), randomUUID), send: (msg) => sendEmail(msg) },
          req,
        ),
      );
    },
    allow: (scope, key) => LIMITERS[scope].check(`auth-email:${scope}:${key}`).ok,
    ip: clientIp(h),
    siteUrl: SITE.url,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    newId: randomUUID,
  };
}
