"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/server";
import { logAdmin } from "@/server/admin/audit";
import { BACKUP_COOKIE, BACKUP_COOKIE_TTL_S, backupPasswordConfigured, checkBackupPassword, sameOriginRequest, signBackupCookie } from "@/server/admin/backup";
import { adminPendingStrongAuth } from "@/server/admin/guard";

export interface BackupState {
  error?: string;
}

const GENERIC = "No se ha podido verificar. Comprueba la contraseña e inténtalo de nuevo.";

/**
 * Contraseña de emergencia para el paso del segundo factor de /admin (ver src/server/admin/backup.ts).
 * Exige: origen propio, opción configurada, sesión de un staff admin activo al que solo le falta el segundo
 * factor, y no estar bloqueado (5 fallos / 15 min por usuario). Todo intento (éxito, fallo, bloqueo) queda en
 * admin_audit_log. Respuestas genéricas: no dice por qué falla nada que no sea la contraseña o el bloqueo.
 */
export async function submitBackupPassword(_prev: BackupState, form: FormData): Promise<BackupState> {
  const h = await headers();
  if (!sameOriginRequest(h.get("origin"), h.get("x-forwarded-host") ?? h.get("host"))) return { error: GENERIC };
  if (!backupPasswordConfigured(process.env)) return { error: GENERIC };
  const admin = await adminPendingStrongAuth();
  if (!admin) return { error: GENERIC };
  const db = createServiceClient();
  if (!db) return { error: GENERIC };
  const ctx = { user: admin, db };

  // El intento se reserva ANTES de comparar: peticiones en paralelo no pueden pasar del límite.
  const { data: allowed, error } = await db.rpc("admin_backup_reserve", { p_user: admin.id });
  if (error) return { error: GENERIC };
  if (allowed !== true) {
    await logAdmin(ctx, "admin.backup.locked", "/acceso/mfa/");
    return { error: "Demasiados intentos. Espera 15 minutos y vuelve a probar." };
  }
  if (!checkBackupPassword(form.get("password"), process.env)) {
    await logAdmin(ctx, "admin.backup.fail", "/acceso/mfa/");
    return { error: GENERIC };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const value = signBackupCookie(admin.id, process.env, nowSec);
  if (!value) return { error: GENERIC };
  // Registro obligatorio antes de conceder nada: si no se puede escribir, falla y no hay cookie.
  await logAdmin(ctx, "admin.backup.ok", "/acceso/mfa/");
  await db.rpc("admin_backup_clear", { p_user: admin.id });
  (await cookies()).set(BACKUP_COOKIE, value, { httpOnly: true, secure: true, sameSite: "strict", path: "/admin", maxAge: BACKUP_COOKIE_TTL_S });
  redirect("/admin/");
}
