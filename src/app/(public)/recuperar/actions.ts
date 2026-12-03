"use server";

import { liveAccessDeps } from "@/server/auth/access-live";
import { requestPasswordResetCore, type AccessResult } from "@/server/auth/email-access";

/** «¿Has olvidado tu contraseña?»: misma respuesta exista o no la cuenta. */
export async function requestPasswordReset(input: { email: string }): Promise<AccessResult> {
  return requestPasswordResetCore(await liveAccessDeps(), input);
}
