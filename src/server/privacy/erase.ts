/**
 * Borrado de cuenta (art. 17 RGPD), reanudable. El estado vive en public.account_erasures (migración 20261202000100) y cada paso
 * es idempotente: si algo falla, se anota un código corto, el proceso se detiene y se puede repetir (el usuario, o el cron de
 * reanudación) desde el último paso completado. Nunca se salta un paso.
 *
 *  1. begin       abre la solicitud (o recupera la que está en curso); rechaza cuentas del equipo y con encargos abiertos. Al
 *                 reanudar, y antes de cada paso irreversible (Stripe, bloqueo, archivos), vuelve a comprobarlo (erase_account_recheck):
 *                 si ha cambiado la situación se detiene SIN tocar nada más y el cron deja de reintentar hasta que cambie otra vez.
 *  2. stripe      cancela de inmediato, sin prorrateo ni factura final, TODAS las suscripciones no terminadas del cliente y caduca sus
 *                 Checkout abiertos (decisión en docs/PRIVACY-RIGHTS.md). Es el paso más propenso a fallar y va primero: mientras no se
 *                 complete, la cuenta sigue intacta y con acceso.
 *  3. locked      bloquea el acceso (ban en Auth): una cuenta a medias no puede volver a entrar ni crear datos nuevos. Hasta aquí la
 *                 persona puede anular la solicitud (cancelErasure).
 *  4. storage     borra los archivos del bucket (carpeta del titular y subcarpetas).
 *  5. data        erase_account_data: conserva lo que la ley obliga a guardar y borra el resto (una transacción).
 *     storage     de nuevo: lo subido entre el paso 4 y el borrado de los datos no queda huérfano (no se anota: es idempotente).
 *  6. auth        borra el usuario de Auth con service_role.
 *  7. finish      desvincula la solicitud del titular y deja la auditoría sin datos personales.
 */
export type ErasureErrorCode =
  | "staff_account"
  | "open_cases"
  | "user_not_found"
  | "begin_failed"
  | "stripe_unavailable"
  | "stripe_failed"
  | "lock_failed"
  | "storage_failed"
  | "data_failed"
  | "auth_delete_failed"
  | "finish_failed";

export type ErasureStep = "started" | "stripe_done" | "locked" | "storage_done" | "data_erased";
const ORDER: ErasureStep[] = ["started", "stripe_done", "locked", "storage_done", "data_erased"];
const reached = (step: string, wanted: ErasureStep) => ORDER.indexOf(step as ErasureStep) >= ORDER.indexOf(wanted);

export interface ErasurePorts {
  /** Llamada a una función SQL de service_role. */
  rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
  /** Último paso completado de la solicitud. */
  stepOf(request: string): Promise<string | null>;
  /** Id del cliente de Stripe del usuario, si lo hay. */
  stripeCustomerOf(userId: string): Promise<string | null>;
  /** Hay cliente de Stripe configurado. */
  stripeConfigured(): boolean;
  /**
   * Cierra todo lo vivo de un cliente en Stripe: caduca sus Checkout abiertos y cancela TODAS sus suscripciones no terminadas
   * (no solo la que consta en nuestra base). Idempotente; falla si tras cancelar queda alguna viva.
   */
  closeCustomerBilling(customerId: string): Promise<{ canceled: number; expired: number }>;
  /** Marca la suscripción local como cancelada (el webhook lo haría igual; así lo conservado refleja el estado real). */
  markSubscriptionCanceled(userId: string): Promise<void>;
  /** Bloquea el acceso del usuario. Si ya no existe, no es un error. */
  lockUser(userId: string): Promise<void>;
  /** Quita el bloqueo (solo al anular una solicitud). Si ya no existe, no es un error. */
  unlockUser(userId: string): Promise<void>;
  /** Borra TODOS los archivos bajo la carpeta del titular en el bucket, también en subcarpetas (idempotente). */
  removeStoredFiles(userId: string): Promise<void>;
  /** Borra el usuario de Auth. Si ya no existe, no es un error. */
  deleteAuthUser(userId: string): Promise<void>;
  /** Registro del fallo: solo códigos. */
  log(event: string, detail: Record<string, string | number>): void;
}

export type ErasureResult = { ok: true; request: string } | { ok: false; code: ErasureErrorCode; request: string | null; step: string | null };

const BEGIN_ERRORS: [string, ErasureErrorCode][] = [
  ["staff_account", "staff_account"],
  ["open_cases", "open_cases"],
  ["user_not_found", "user_not_found"],
];

/** El acceso ya está bloqueado: la persona no puede volver a entrar para reintentar, el cron termina el proceso solo. */
const INTERRUPTED_AFTER_LOCK =
  "El borrado se ha interrumpido, pero tu acceso ya está bloqueado y tu solicitud está guardada: se completará sola en unos minutos, sin que tengas que hacer nada. No podrás volver a entrar con esta cuenta.";

/** Mensaje al usuario para cada código (sin detalles técnicos). */
export const ERASURE_MESSAGES: Record<ErasureErrorCode, string> = {
  staff_account: "Las cuentas del equipo no se pueden borrar desde aquí.",
  open_cases: "Tienes una consulta o un encargo en curso. Ciérrala o cancélala antes de borrar la cuenta (si ya habías empezado el borrado, se reanudará cuando lo cierres).",
  user_not_found: "No encontramos tu cuenta. Si acabas de borrarla, ya está hecho.",
  begin_failed: "No hemos podido empezar el borrado. No se ha tocado nada: inténtalo de nuevo en unos minutos.",
  stripe_unavailable: "No hemos podido contactar con el sistema de pagos para cancelar tu suscripción. No se ha borrado nada: inténtalo de nuevo en unos minutos.",
  stripe_failed: "No hemos podido cancelar tu suscripción. No se ha borrado nada: inténtalo de nuevo en unos minutos.",
  lock_failed: "El borrado se ha interrumpido antes de bloquear el acceso. Tu solicitud está guardada y se reanudará sola en unos minutos; puedes volver a intentarlo ahora o anularla desde Ajustes.",
  storage_failed: INTERRUPTED_AFTER_LOCK,
  data_failed: INTERRUPTED_AFTER_LOCK,
  auth_delete_failed: INTERRUPTED_AFTER_LOCK,
  finish_failed: "Tu cuenta ya está borrada, pero no hemos podido cerrar el registro. Lo cerraremos de forma automática.",
};

class Stop extends Error {
  constructor(readonly code: ErasureErrorCode) {
    super(code);
  }
}

export async function runErasure(p: ErasurePorts, userId: string): Promise<ErasureResult> {
  let request: string | null = null;
  let step: string | null = null;

  const stage = async (code: ErasureErrorCode, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      const final = e instanceof Stop ? e.code : code;
      p.log("erase.step_failed", { code: final, error: e instanceof Error ? e.name : "unknown" });
      // Un código «de usuario» (cuenta del equipo, encargos abiertos) no es un fallo del proceso: no cuenta como intento fallido.
      if (request && !NON_RETRYABLE.includes(final)) await p.rpc("erase_account_fail", { p_request: request, p_code: final }).catch(() => undefined);
      throw new Stop(final);
    }
  };
  const progress = async (name: "stripe_done" | "locked" | "storage_done") => {
    const r = await p.rpc("erase_account_progress", { p_request: request, p_step: name });
    if (r.error) throw new Error("progress");
    step = name;
  };

  try {
    const begun = await p.rpc("erase_account_begin", { p_user: userId });
    if (begun.error || typeof begun.data !== "string") {
      const hit = BEGIN_ERRORS.find(([needle]) => begun.error?.message.includes(needle));
      throw new Stop(hit ? hit[1] : "begin_failed");
    }
    request = begun.data;
    step = (await p.stepOf(request)) ?? "started";

    // Reanudar no salta las comprobaciones de begin: antes de cada paso irreversible se repiten (lo que pasó mientras tanto cuenta).
    const guard = () =>
      stage("begin_failed", async () => {
        const r = await p.rpc("erase_account_recheck", { p_request: request });
        if (r.error) throw new Error("recheck");
        if (r.data === "staff_account" || r.data === "open_cases") throw new Stop(r.data);
      });

    if (!reached(step, "stripe_done")) {
      await guard();
      await stage("stripe_failed", async () => {
        const customer = await p.stripeCustomerOf(userId);
        if (customer) {
          if (!p.stripeConfigured()) throw new Stop("stripe_unavailable");
          await p.closeCustomerBilling(customer);
          await p.markSubscriptionCanceled(userId);
        }
        await progress("stripe_done");
      });
    }
    if (!reached(step, "locked")) {
      await guard();
      await stage("lock_failed", async () => {
        await p.lockUser(userId);
        await progress("locked");
      });
    }
    if (!reached(step, "storage_done")) {
      await guard();
      await stage("storage_failed", async () => {
        await p.removeStoredFiles(userId);
        await progress("storage_done");
      });
    }
    if (!reached(step, "data_erased")) {
      await stage("data_failed", async () => {
        const r = await p.rpc("erase_account_data", { p_request: request });
        if (r.error) {
          const hit = BEGIN_ERRORS.find(([needle]) => r.error?.message.includes(needle));
          if (hit) throw new Stop(hit[1]);
          throw new Error("data");
        }
        step = "data_erased";
      });
    }
    // Lo subido entre el borrado de archivos y el de los datos (una sesión anterior al bloqueo sigue siendo válida un rato).
    await stage("storage_failed", () => p.removeStoredFiles(userId));
    await stage("auth_delete_failed", () => p.deleteAuthUser(userId));
    await stage("finish_failed", async () => {
      const r = await p.rpc("erase_account_finish", { p_request: request });
      if (r.error) throw new Error("finish");
    });
    return { ok: true, request };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, code: e.code, request, step };
    throw e;
  }
}

/** Códigos tras los que NO tiene sentido reintentar sin que el usuario haga algo. */
export const NON_RETRYABLE: readonly ErasureErrorCode[] = ["staff_account", "open_cases", "user_not_found"];

export type CancelOutcome = "canceled" | "none" | "too_late" | "failed";

/**
 * La persona anula su solicitud mientras el acceso NO está bloqueado (pasos «started» y «stripe_done»). Una suscripción que Stripe ya
 * canceló no se reactiva. Por si una reanudación en curso llegó a bloquear justo antes, se desbloquea siempre al anular.
 */
export async function cancelErasure(p: Pick<ErasurePorts, "rpc" | "unlockUser" | "log">, userId: string): Promise<CancelOutcome> {
  const r = await p.rpc("erase_account_cancel", { p_user: userId });
  if (r.error) {
    p.log("erase.cancel_failed", { error: "rpc" });
    return "failed";
  }
  if (r.data !== "canceled") return r.data === "too_late" ? "too_late" : "none";
  try {
    await p.unlockUser(userId);
  } catch {
    p.log("erase.unlock_failed", { error: "unlock" });
  }
  return "canceled";
}
