import "server-only";
import { randomUUID } from "node:crypto";
import { clientIp } from "@cuadra/shared";
import { headers } from "next/headers";
import { SITE } from "@/content/site";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";
import { runAfterResponse } from "@/server/email/account-emails";
import { deliverAccountEmail, failOpenStore, supabaseEmailLogStore } from "@/server/email/deliver";
import { isEmailConfigured, sendEmail } from "@/server/email/resend";
import { limiters } from "@/server/http";
import type { AccessDeps, AdminLinkApi, SessionAuthApi } from "./email-access";

/**
 * Dependencias reales de los correos de acceso (src/server/auth/email-access.ts). Modo Resend solo con RESEND_API_KEY y
 * SUPABASE_SERVICE_ROLE_KEY (generateLink exige service role); si falta cualquiera, modo Supabase con el cliente de sesión.
 */
export async function liveAccessDeps(): Promise<AccessDeps> {
  const h = await headers();
  const session = await createSessionClient();
  const service = isEmailConfigured() ? createServiceClient() : null;
  return {
    admin: service ? (service.auth.admin as unknown as AdminLinkApi) : null,
    session: session ? (session.auth as unknown as SessionAuthApi) : null,
    queueEmail: (req) => {
      if (!service) return;
      runAfterResponse(() =>
        deliverAccountEmail(
          { isConfigured: () => isEmailConfigured(), store: failOpenStore(supabaseEmailLogStore(service), randomUUID), send: (msg) => sendEmail(msg) },
          req,
        ),
      );
    },
    allow: (scope, key) => (scope === "ip" ? limiters.authEmailIp.check(`auth-email-ip:${key}`) : limiters.authEmailAddress.check(`auth-email:${key}`)).ok,
    ip: clientIp(h),
    siteUrl: SITE.url,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    newId: randomUUID,
  };
}
