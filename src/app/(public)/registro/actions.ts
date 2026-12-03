"use server";

import { liveAccessDeps } from "@/server/auth/access-live";
import { signUpWithEmailCore, type AccessResult } from "@/server/auth/email-access";

/**
 * Alta con correo y contraseña, y «Reenviar el correo» (resend: true). Todo se valida aquí (no se confía en el formulario):
 * correo, contraseña, aceptación de las condiciones. La respuesta no revela si el correo ya tenía cuenta.
 */
export async function signUpWithEmail(input: { email: string; password: string; consent: boolean; resend?: boolean }): Promise<AccessResult> {
  return signUpWithEmailCore(await liveAccessDeps(), input);
}
