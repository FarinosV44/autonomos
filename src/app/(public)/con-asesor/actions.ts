"use server";

import { clientIp } from "@cuadra/shared";
import { after } from "next/server";
import { headers } from "next/headers";
import { createServiceClient } from "@/lib/supabase/server";
import { submitAdvisoryRequest, supabaseAdvisoryStore, type SubmitResult } from "@/server/advisory/submit";
import { sendEmail } from "@/server/email/resend";
import { limiters } from "@/server/http";

/**
 * Envío del formulario de /con-asesor/. Toda la validación se repite aquí (src/lib/advisory-request.ts); el límite por IP
 * es de este proceso y el de correo, en SQL. Los correos salen después de responder (after()), sin bloquear al usuario.
 */
export async function sendAdvisoryRequest(raw: unknown): Promise<SubmitResult> {
  const h = await headers();
  const db = createServiceClient();
  return submitAdvisoryRequest(
    {
      store: db ? supabaseAdvisoryStore(db) : null,
      allowIp: () => limiters.advisoryRequest.check(`advisory:${clientIp(h)}`).ok,
      allowInternalNotice: () => limiters.advisoryInternalNotice.check("advisory-internal").ok,
      send: (msg) => sendEmail(msg),
      defer: (task) => after(task),
    },
    raw,
  );
}
