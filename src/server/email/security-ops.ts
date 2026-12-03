import { validateNewPassword } from "@/lib/form-validation";
import { disableTotp, translateMfaError, validateTotp, type MfaApi } from "@/lib/mfa";
import { isUuid, verifiedTotps, type AuthUserLike } from "./session-events";

/**
 * Cambios de seguridad hechos EN EL SERVIDOR con el cliente de sesión del titular, que avisan por correo solo si la operación
 * sale bien (así el titular no puede provocar avisos sin un cambio real). Sin Next: las acciones (src/app/app/ajustes/seguridad/
 * actions.ts) les pasan el cliente de Supabase y la función que programa el correo; las pruebas, dobles.
 */
export type SecurityResult = { ok: true } | { ok: false; message: string };

const PASSWORD_FAILED = "No se ha podido cambiar. Pide un enlace nuevo.";

export interface PasswordOpsDeps {
  updatePassword(password: string): Promise<{ error: unknown | null }>;
  onChanged(): void;
}

export async function changePasswordCore(deps: PasswordOpsDeps, raw: unknown): Promise<SecurityResult> {
  if (typeof raw !== "string" || raw.length > 200) return { ok: false, message: PASSWORD_FAILED };
  const invalid = validateNewPassword(raw);
  if (invalid) return { ok: false, message: invalid };
  let error: unknown;
  try {
    ({ error } = await deps.updatePassword(raw));
  } catch {
    error = true;
  }
  if (error) return { ok: false, message: PASSWORD_FAILED };
  deps.onChanged();
  return { ok: true };
}

export interface DisableOpsDeps {
  /** Factores del titular según Auth (getUser), nunca del cliente. */
  factors: AuthUserLike["factors"];
  mfa: Pick<MfaApi, "challengeAndVerify" | "unenroll">;
  onDisabled(factorId: string): void;
}

/** Desactiva el 2FA con un código vigente: el factor debe ser un TOTP verificado del titular. */
export async function disableTwoFactorCore(deps: DisableOpsDeps, factorId: unknown, code: unknown): Promise<SecurityResult> {
  const codeText = typeof code === "string" ? code : "";
  const invalid = validateTotp(codeText);
  if (invalid) return { ok: false, message: invalid };
  if (!isUuid(factorId) || !verifiedTotps({ id: "", factors: deps.factors }).some((f) => f.id === factorId)) {
    return { ok: false, message: "No se ha podido completar. Recarga la página e inténtalo de nuevo." };
  }
  try {
    await disableTotp(deps.mfa as MfaApi, factorId, codeText);
  } catch (e) {
    return { ok: false, message: translateMfaError(e instanceof Error ? e.message : "") };
  }
  deps.onDisabled(factorId);
  return { ok: true };
}
