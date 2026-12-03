import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLANS } from "@/content/pricing";
import {
  addMonthsEnd,
  courtesyState,
  endOfMadridDay,
  hasExtras,
  parseReason,
  planGrant,
  planOrigin,
  planRevoke,
  REASON_MAX,
  resolveExpiry,
  type GrantRaw,
  type OverrideRecord,
} from "@/server/admin/courtesy-form";
import { loadEntitlements, resolveEntitlements } from "@/server/billing/entitlements";

const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "99999999-9999-4999-8999-999999999999";
const REF = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-12-03T10:00:00Z"); // 11:00 en Madrid (CET)

const row = (o: Partial<OverrideRecord> = {}): OverrideRecord => ({
  user_id: USER,
  plan_override: null,
  limits: {},
  founder: false,
  locked_monthly_cents: null,
  locked_yearly_cents: null,
  note: null,
  expires_at: null,
  updated_at: "2026-12-01T09:00:00.000Z",
  updated_by: ADMIN,
  ...o,
});
const raw = (o: Partial<GrantRaw> = {}): GrantRaw => ({ plan: "pro", duration: "3m", date: "", reason: "Acuerdo con el cliente", confirm: true, ackExtras: false, seen: "", ...o });

// ---------------------------------------------------------------------------------------------------------------------
describe("cortesía: fechas con los atajos (hora de Madrid)", () => {
  it("final de día con horario de invierno y de verano", () => {
    expect(endOfMadridDay(2027, 1, 3).toISOString()).toBe("2027-01-03T22:59:59.000Z");
    expect(endOfMadridDay(2027, 7, 3).toISOString()).toBe("2027-07-03T21:59:59.000Z");
    // días del cambio de hora
    expect(endOfMadridDay(2027, 3, 28).toISOString()).toBe("2027-03-28T21:59:59.000Z");
    expect(endOfMadridDay(2027, 10, 31).toISOString()).toBe("2027-10-31T22:59:59.000Z");
  });

  it("1 mes, 3, 6 meses y 1 año desde hoy", () => {
    const at = (d: "1m" | "3m" | "6m" | "1y") => {
      const r = resolveExpiry({ duration: d, now: NOW, currentEnd: null });
      return r.ok ? r.value : null;
    };
    expect(at("1m")).toEqual({ expiresAt: "2027-01-03T22:59:59.000Z", extended: false });
    expect(at("3m")?.expiresAt).toBe("2027-03-03T22:59:59.000Z");
    expect(at("6m")?.expiresAt).toBe("2027-06-03T21:59:59.000Z");
    expect(at("1y")?.expiresAt).toBe("2027-12-03T22:59:59.000Z");
  });

  it("un día que no existe en el mes de llegada cae en el último (31 ene + 1 mes = 28 feb)", () => {
    expect(addMonthsEnd(new Date("2027-01-31T10:00:00Z"), 1).toISOString()).toBe("2027-02-28T22:59:59.000Z");
    expect(addMonthsEnd(new Date("2028-01-31T10:00:00Z"), 1).toISOString()).toBe("2028-02-29T22:59:59.000Z");
  });

  it("ampliar: con una cortesía activa los atajos suman desde su fecha de fin, no desde hoy", () => {
    const end = new Date("2027-02-10T22:59:59Z");
    const r = resolveExpiry({ duration: "3m", now: NOW, currentEnd: end });
    expect(r).toEqual({ ok: true, value: { expiresAt: "2027-05-10T21:59:59.000Z", extended: true } });
  });

  it("una fecha de fin ya pasada (caducada) no se amplía: cuenta desde hoy", () => {
    const r = resolveExpiry({ duration: "1m", now: NOW, currentEnd: new Date("2026-11-01T22:59:59Z") });
    expect(r).toEqual({ ok: true, value: { expiresAt: "2027-01-03T22:59:59.000Z", extended: false } });
  });

  it("«sin fin» y una fecha concreta sustituyen a la vigente", () => {
    expect(resolveExpiry({ duration: "none", now: NOW, currentEnd: new Date("2027-02-10T22:59:59Z") })).toEqual({ ok: true, value: { expiresAt: null, extended: false } });
    expect(resolveExpiry({ duration: "date", date: "2027-02-20", now: NOW, currentEnd: new Date("2027-06-01T00:00:00Z") })).toEqual({ ok: true, value: { expiresAt: "2027-02-20T22:59:59.000Z", extended: false } });
  });

  it("la fecha concreta ha de ser real, futura y de menos de 10 años", () => {
    const bad = (date: string) => resolveExpiry({ duration: "date", date, now: NOW, currentEnd: null });
    expect(bad("")).toEqual({ ok: false, error: "fecha" });
    expect(bad("03/12/2027")).toEqual({ ok: false, error: "fecha" });
    expect(bad("2027-02-30")).toEqual({ ok: false, error: "fecha" });
    expect(bad("2026-12-02")).toEqual({ ok: false, error: "fecha" }); // ayer
    expect(bad("2036-12-04")).toEqual({ ok: false, error: "fecha" });
    expect(bad("2026-12-03").ok).toBe(true); // hoy: vale hasta el final del día
    expect(resolveExpiry({ duration: "date", date: "2026-12-03", now: new Date("2026-12-03T23:30:00Z"), currentEnd: null }).ok).toBe(false); // ya es el día siguiente en Madrid
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("cortesía: validación de la entrada", () => {
  it("motivo: obligatorio, 3 a 300 caracteres, sin caracteres de control", () => {
    expect(parseReason("ab").ok).toBe(false);
    expect(parseReason("   ab  ").ok).toBe(false);
    expect(parseReason("abc")).toEqual({ ok: true, reason: "abc" });
    expect(parseReason("x".repeat(REASON_MAX + 1)).ok).toBe(false);
    expect(parseReason("x".repeat(REASON_MAX)).ok).toBe(true);
    expect(parseReason(undefined).ok).toBe(false);
    expect(parseReason("a\u0000b\u0007c")).toEqual({ ok: true, reason: "a b c" });
  });

  it("plan en lista cerrada: free, un plan inventado y vacío se rechazan", () => {
    for (const plan of ["free", "oro", "", "PRO", "pro; drop table"]) expect(planGrant(raw({ plan }), null, NOW)).toEqual({ ok: false, error: "plan" });
    for (const plan of ["digital", "pro", "profesional"]) expect(planGrant(raw({ plan }), null, NOW).ok).toBe(true);
  });

  it("duración desconocida, motivo corto y casilla sin marcar se rechazan", () => {
    expect(planGrant(raw({ duration: "2w" }), null, NOW)).toEqual({ ok: false, error: "duracion" });
    expect(planGrant(raw({ reason: "ok" }), null, NOW)).toEqual({ ok: false, error: "motivo" });
    expect(planGrant(raw({ confirm: false }), null, NOW)).toEqual({ ok: false, error: "confirmar" });
    expect(planGrant(raw({ duration: "date", date: "2020-01-01" }), null, NOW)).toEqual({ ok: false, error: "fecha" });
  });

  it("si la excepción cambió mientras se revisaba, se rechaza", () => {
    const before = row({ plan_override: "digital", expires_at: "2027-01-10T22:59:59Z" });
    expect(planGrant(raw({ seen: "" }), before, NOW)).toEqual({ ok: false, error: "cambiada" });
    expect(planGrant(raw({ seen: before.updated_at }), before, NOW).ok).toBe(true);
  });

  it("con límites propios, cambiar la fecha exige la casilla de aceptación (ser fundador no, porque no caduca con la cortesía)", () => {
    expect(hasExtras(row({ plan_override: "digital", founder: true, expires_at: null }))).toBe(false);
    const before = row({ plan_override: "digital", limits: { storageMb: 5000 }, expires_at: null });
    expect(hasExtras(before)).toBe(true);
    expect(planGrant(raw({ seen: before.updated_at }), before, NOW)).toEqual({ ok: false, error: "extras" });
    expect(planGrant(raw({ seen: before.updated_at, ackExtras: true }), before, NOW).ok).toBe(true);
    // «sin fin» sobre una excepción sin fecha no cambia nada: no hace falta
    expect(planGrant(raw({ seen: before.updated_at, duration: "none" }), before, NOW).ok).toBe(true);
    expect(hasExtras(row({ limits: { storageMb: 10 } }))).toBe(true);
    expect(hasExtras(row())).toBe(false);
  });

  it("retirar: motivo obligatorio y nada que retirar sin cortesía", () => {
    const before = row({ plan_override: "pro", note: "x" });
    expect(planRevoke({ reason: "no", seen: before.updated_at }, before, NOW)).toEqual({ ok: false, error: "motivo" });
    expect(planRevoke({ reason: "baja del cliente", seen: before.updated_at }, null, NOW)).toEqual({ ok: false, error: "nada" });
    expect(planRevoke({ reason: "baja del cliente", seen: before.updated_at }, row(), NOW)).toEqual({ ok: false, error: "nada" });
    expect(planRevoke({ reason: "baja del cliente", seen: "otra" }, before, NOW)).toEqual({ ok: false, error: "cambiada" });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("cortesía: estado y origen del plan", () => {
  it("activa, caducada o ninguna; el plan «free» no es cortesía", () => {
    expect(courtesyState(null, NOW)).toEqual({ state: "none" });
    expect(courtesyState(row({ plan_override: "free" }), NOW)).toEqual({ state: "none" });
    expect(courtesyState(row({ plan_override: "pro", note: "m" }), NOW)).toEqual({ state: "active", plan: "pro", expiresAt: null, reason: "m" });
    expect(courtesyState(row({ plan_override: "pro", expires_at: "2026-12-03T10:00:00Z" }), NOW).state).toBe("expired");
    expect(courtesyState(row({ plan_override: "pro", expires_at: "2026-12-03T10:00:01Z" }), NOW).state).toBe("active");
  });

  const sub = (plan: "digital" | "pro", status = "active") => ({ plan, status });
  const ov = (o: object) => ({ plan_override: "pro", limits: {}, founder: false, locked_monthly_cents: null, locked_yearly_cents: null, expires_at: null, ...o });

  it("Gratis, Suscripción y Cortesía hasta…", () => {
    expect(planOrigin(resolveEntitlements({ subscription: null, override: null, now: NOW }))).toEqual({ kind: "free" });
    expect(planOrigin(resolveEntitlements({ subscription: sub("digital"), override: null, now: NOW }))).toEqual({ kind: "subscription" });
    expect(planOrigin(resolveEntitlements({ subscription: null, override: ov({ expires_at: "2027-01-03T22:59:59Z" }), now: NOW }))).toEqual({ kind: "courtesy", until: "2027-01-03T22:59:59Z" });
    expect(planOrigin(resolveEntitlements({ subscription: null, override: ov({}), now: NOW }))).toEqual({ kind: "courtesy", until: null });
  });

  it("una cortesía caducada no concede nada; una igual o inferior a lo que paga no cambia el origen", () => {
    expect(planOrigin(resolveEntitlements({ subscription: null, override: ov({ expires_at: "2026-12-01T00:00:00Z" }), now: NOW }))).toEqual({ kind: "free" });
    expect(planOrigin(resolveEntitlements({ subscription: sub("pro"), override: ov({ plan_override: "digital" }), now: NOW }))).toEqual({ kind: "subscription" });
    expect(planOrigin(resolveEntitlements({ subscription: sub("pro"), override: ov({ plan_override: "pro" }), now: NOW }))).toEqual({ kind: "subscription" });
    // suscripción impagada: no cuenta como suscripción, la cortesía sí
    expect(resolveEntitlements({ subscription: sub("digital", "past_due"), override: ov({ plan_override: "digital" }), now: NOW }).granted).toBe(true);
  });

  it("la cortesía por encima de lo que paga prevalece (el plan más alto)", () => {
    const e = resolveEntitlements({ subscription: sub("digital"), override: ov({ plan_override: "pro" }), now: NOW });
    expect(e.plan).toBe("pro");
    expect(e.subscriptionPlan).toBe("digital");
    expect(planOrigin(e)).toEqual({ kind: "courtesy", until: null });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
/** Base de datos simulada: la excepción, la auditoría y las funciones SQL que usan las cortesías. */
interface FakeState {
  override: OverrideRecord | null;
  audit: Record<string, unknown>[];
  rpcs: { name: string; args: Record<string, unknown> }[];
  grants: { session: string; pack: string; pi: unknown }[];
  auditFails: boolean;
  tick: number;
  packs: { id: string; label: string; metric: string; quantity: number; price_cents: number; validity_days: number | null; active: boolean }[];
  email: string | null;
  seenGrantSessions: Set<string>;
}

function makeDb(init: Partial<FakeState> = {}) {
  const s: FakeState = { override: null, audit: [], rpcs: [], grants: [], auditFails: false, tick: 0, packs: [{ id: "scans_25", label: "25 lecturas con IA", metric: "ai_documents", quantity: 25, price_cents: 490, validity_days: 365, active: false }], email: "cliente@x.test", seenGrantSessions: new Set(), ...init };
  const db = {
    from(table: string) {
      return {
        select() {
          const q: Record<string, unknown> = {
            eq: () => q,
            in: () => q,
            order: () => q,
            limit: () => q,
            maybeSingle: async () => ({ data: table === "user_plan_overrides" ? s.override : null, error: null }),
            then: (resolve: (v: unknown) => unknown) => resolve({ data: table === "addon_packs" ? s.packs : [], error: null }),
          };
          return q;
        },
        insert: async (r: Record<string, unknown>) => {
          if (table !== "admin_audit_log") return { error: null };
          if (s.auditFails) return { error: { message: "boom" } };
          s.audit.push(r);
          return { error: null };
        },
      };
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      s.rpcs.push({ name, args });
      if (name === "admin_user_detail") {
        return {
          data: { id: USER, email: s.email, email_confirmed_at: null, last_sign_in_at: null, created_at: "2026-01-01T00:00:00Z", full_name: null, entity_type: "autonomo", region: null, onboarding_step: "done", marketing_consent_at: null, privacy_accepted_at: null, privacy_policy_version: null, subscription: null, invoices_total: 0, invoices_confirmed: 0, invoices_draft: 0, documents_total: 0, api_keys_active: 0, ai_connections_active: 0 },
          error: null,
        };
      }
      if (name === "admin_set_user_override") {
        s.tick += 1;
        s.override = {
          user_id: USER,
          plan_override: args.p_plan_override as string | null,
          limits: args.p_limits as Record<string, unknown>,
          founder: args.p_founder as boolean,
          locked_monthly_cents: args.p_locked_monthly as number | null,
          locked_yearly_cents: args.p_locked_yearly as number | null,
          note: args.p_note as string | null,
          expires_at: args.p_expires as string | null,
          updated_at: new Date(Date.UTC(2026, 11, 3, 9, 0, s.tick)).toISOString(),
          updated_by: args.p_admin as string,
        };
        s.audit.push({ action: "plan.override_set", admin_id: args.p_admin });
        return { data: USER, error: null };
      }
      if (name === "grant_addon_purchase") {
        const session = String(args.p_session);
        s.grants.push({ session, pack: String(args.p_pack), pi: args.p_payment_intent });
        if (s.seenGrantSessions.has(session)) return { data: null, error: null };
        s.seenGrantSessions.add(session);
        return { data: "purchase-1", error: null };
      }
      return { data: null, error: { message: `rpc desconocida ${name}` } };
    },
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "admin@asesoria.test" } } }) } },
  };
  return { s, db };
}

const stripeCalls = vi.fn();
vi.mock("@/server/billing/stripe", () => ({
  stripe: (...a: unknown[]) => {
    stripeCalls(...a);
    throw new Error("Stripe no se toca desde las cortesías");
  },
  billingEnabled: () => true,
  CHECKOUT_INTEGRATION_ID: "x",
}));

const adminCtx = (db: unknown) => ({ user: { id: ADMIN, email: "admin@asesoria.test" }, db }) as never;

describe("cortesía: concesión, ampliación y retirada (servidor)", () => {
  beforeEach(() => stripeCalls.mockClear());

  it("concede: escribe plan, fecha y motivo en la excepción, y deja el detalle en la auditoría", async () => {
    const { grantCourtesy } = await import("@/server/admin/courtesy");
    const { s, db } = makeDb();
    const res = await grantCourtesy(adminCtx(db), USER, raw({ plan: "pro", duration: "3m", reason: "Cliente piloto del despacho" }), NOW);
    expect(res).toEqual({ ok: true, expiresAt: "2027-03-03T22:59:59.000Z", extended: false, auditDetail: true });
    expect(s.override).toMatchObject({ plan_override: "pro", note: "Cliente piloto del despacho", expires_at: "2027-03-03T22:59:59.000Z", updated_by: ADMIN });
    const call = s.rpcs.find((r) => r.name === "admin_set_user_override")!;
    expect(call.args).toMatchObject({ p_admin: ADMIN, p_user_email: "cliente@x.test" });
    const detail = s.audit.find((a) => a.action === "user.courtesy_grant")!;
    expect(detail).toMatchObject({ admin_id: ADMIN, admin_email: "admin@asesoria.test", target_id: USER, path: `/admin/usuarios/${USER}/` });
    expect(detail.meta).toMatchObject({ before: { exists: false }, after: { plan: "pro", expires: "2027-03-03T22:59:59.000Z" }, reason: "Cliente piloto del despacho", extended: false, stripe_touched: false });
    expect(stripeCalls).not.toHaveBeenCalled();
  });

  it("amplía una cortesía activa desde su fecha de fin y conserva límites y fundador", async () => {
    const { grantCourtesy } = await import("@/server/admin/courtesy");
    const before = row({ plan_override: "digital", expires_at: "2027-02-10T22:59:59Z", limits: { storageMb: 5000 }, founder: true, locked_monthly_cents: 690, locked_yearly_cents: 6900, note: "motivo viejo" });
    const { s, db } = makeDb({ override: before });
    const res = await grantCourtesy(adminCtx(db), USER, raw({ plan: "digital", duration: "3m", seen: before.updated_at, ackExtras: true }), NOW);
    expect(res).toMatchObject({ ok: true, expiresAt: "2027-05-10T21:59:59.000Z", extended: true });
    expect(s.override).toMatchObject({ limits: { storageMb: 5000 }, founder: true, locked_monthly_cents: 690, locked_yearly_cents: 6900 });
    expect(s.audit.find((a) => a.action === "user.courtesy_grant")!.meta).toMatchObject({ before: { plan: "digital", expires: "2027-02-10T22:59:59Z", founder: true, note: "motivo viejo" }, extended: true });
  });

  it("retirar: plan_override a null, conserva límites y fundador, y quita la fecha para que no caduquen", async () => {
    const { revokeCourtesy } = await import("@/server/admin/courtesy");
    const before = row({ plan_override: "pro", expires_at: "2027-02-10T22:59:59Z", limits: { storageMb: 5000, mcpPrivate: true }, founder: true, locked_monthly_cents: 690, locked_yearly_cents: null, note: "x" });
    const { s, db } = makeDb({ override: before });
    const res = await revokeCourtesy(adminCtx(db), USER, { reason: "El cliente ya paga", seen: before.updated_at }, NOW);
    expect(res).toMatchObject({ ok: true, expiresAt: null });
    expect(s.override).toMatchObject({ plan_override: null, limits: { storageMb: 5000, mcpPrivate: true }, founder: true, locked_monthly_cents: 690, expires_at: null, note: "Cortesía retirada: El cliente ya paga" });
    expect(s.audit.find((a) => a.action === "user.courtesy_revoke")!.meta).toMatchObject({ before: { plan: "pro", founder: true }, after: { plan: null, founder: true }, reason: "El cliente ya paga" });
    // y para el usuario sigue siendo fundador y con sus límites
    const ent = resolveEntitlements({ subscription: null, override: { ...s.override!, plan_override: null }, now: NOW });
    expect(ent.plan).toBe("free");
    expect(ent.founder).toEqual({ lockedMonthly: 690, lockedYearly: null });
    expect(ent.limits.storageMb).toBe(5000);
  });

  it("retirar una cortesía ya caducada no resucita los límites ni el fundador caducados", async () => {
    const { revokeCourtesy } = await import("@/server/admin/courtesy");
    const before = row({ plan_override: "pro", expires_at: "2026-11-10T22:59:59Z", founder: true, limits: { storageMb: 5000 } });
    const { s, db } = makeDb({ override: before });
    const res = await revokeCourtesy(adminCtx(db), USER, { reason: "Limpieza de la ficha", seen: before.updated_at }, NOW);
    expect(res).toMatchObject({ ok: true, expiresAt: "2026-11-10T22:59:59Z" });
    expect(s.override).toMatchObject({ plan_override: null, expires_at: "2026-11-10T22:59:59Z" });
  });

  it("entrada inválida: no escribe nada ni audita", async () => {
    const { grantCourtesy, revokeCourtesy } = await import("@/server/admin/courtesy");
    const { s, db } = makeDb();
    expect(await grantCourtesy(adminCtx(db), "no-uuid", raw(), NOW)).toEqual({ ok: false, error: "id" });
    expect(await grantCourtesy(adminCtx(db), USER, raw({ plan: "oro" }), NOW)).toEqual({ ok: false, error: "plan" });
    expect(await grantCourtesy(adminCtx(db), USER, raw({ reason: "" }), NOW)).toEqual({ ok: false, error: "motivo" });
    expect(await revokeCourtesy(adminCtx(db), USER, { reason: "motivo válido", seen: "" }, NOW)).toEqual({ ok: false, error: "nada" });
    expect(s.rpcs.filter((r) => r.name === "admin_set_user_override")).toHaveLength(0);
    expect(s.audit).toHaveLength(0);
  });

  it("si no se puede escribir el detalle de auditoría, lo dice (queda la fila básica de la función SQL)", async () => {
    const { grantCourtesy } = await import("@/server/admin/courtesy");
    const { s, db } = makeDb({ auditFails: true });
    const res = await grantCourtesy(adminCtx(db), USER, raw(), NOW);
    expect(res).toMatchObject({ ok: true, auditDetail: false });
    expect(s.audit.map((a) => a.action)).toEqual(["plan.override_set"]);
  });

  it("el detalle de auditoría cabe en los 2 KB de meta aun con el peor caso", async () => {
    const { grantCourtesy } = await import("@/server/admin/courtesy");
    const before = row({
      plan_override: "digital",
      note: "ñ".repeat(500),
      founder: true,
      locked_monthly_cents: 690,
      expires_at: "2027-01-10T22:59:59Z",
      limits: { aiDocumentsPerMonth: 10_000_000, assistantMessagesPerMonth: 10_000_000, mcpCallsPerDay: 10_000_000, storageMb: 10_000_000, savedSimulations: 10_000_000, manualOperationsPerMonth: 10_000_000, mcpPrivate: true },
    });
    const { s, db } = makeDb({ override: before });
    await grantCourtesy(adminCtx(db), USER, raw({ reason: "ñ".repeat(REASON_MAX), seen: before.updated_at, ackExtras: true }), NOW);
    const meta = s.audit.find((a) => a.action === "user.courtesy_grant")!.meta;
    expect(Buffer.byteLength(JSON.stringify(meta))).toBeLessThan(1800);
  });

  it("la nota anterior del registro se corta por caracteres: nunca queda un sustituto suelto (jsonb lo rechazaría)", async () => {
    const { snapshot } = await import("@/server/admin/courtesy-form");
    const s = snapshot(row({ plan_override: "pro", note: "😀".repeat(100) }));
    expect(String(s.note)).toBe("😀".repeat(60));
    expect(() => JSON.parse(JSON.stringify(s))).not.toThrow();
    expect(/[D800-Dbff](?![Dc00-Dfff])/.test(String(s.note))).toBe(false);
  });

  it("sin correo (la excepción se identifica por correo): se rechaza y no escribe", async () => {
    const { grantCourtesy } = await import("@/server/admin/courtesy");
    const { s, db } = makeDb({ email: null });
    expect(await grantCourtesy(adminCtx(db), USER, raw(), NOW)).toEqual({ ok: false, error: "usuario" });
    expect(s.rpcs.filter((r) => r.name === "admin_set_user_override")).toHaveLength(0);
  });
});

describe("regalar un paquete de operaciones", () => {
  const gift = { packId: "scans_25", reason: "Compensación por un fallo del escáner", confirm: true, ref: REF };

  it("audita ANTES de conceder, usa una referencia courtesy_<uuid> (no una sesión de Stripe) y es idempotente", async () => {
    const { giftPack, isCourtesyPurchase } = await import("@/server/admin/courtesy");
    const { s, db } = makeDb();
    const first = await giftPack(adminCtx(db), USER, gift);
    expect(first).toMatchObject({ ok: true, duplicate: false });
    expect(s.grants).toEqual([{ session: `courtesy_${REF}`, pack: "scans_25", pi: null }]);
    expect(isCourtesyPurchase(s.grants[0].session)).toBe(true);
    expect(isCourtesyPurchase("cs_test_123")).toBe(false);
    expect(s.audit).toHaveLength(1);
    expect(s.audit[0]).toMatchObject({ action: "user.courtesy_pack_gift", target_id: USER, admin_id: ADMIN });
    expect(s.audit[0].meta).toMatchObject({ pack: "scans_25", quantity: 25, reason: gift.reason, stripe_touched: false });
    // el mismo formulario reenviado no duplica
    expect(await giftPack(adminCtx(db), USER, gift)).toMatchObject({ ok: true, duplicate: true });
    expect(stripeCalls).not.toHaveBeenCalled();
  });

  it("sin motivo, sin confirmar, paquete inexistente o referencia no válida: no se concede nada", async () => {
    const { giftPack } = await import("@/server/admin/courtesy");
    const { s, db } = makeDb();
    expect(await giftPack(adminCtx(db), USER, { ...gift, reason: "ab" })).toEqual({ ok: false, error: "motivo" });
    expect(await giftPack(adminCtx(db), USER, { ...gift, confirm: false })).toEqual({ ok: false, error: "confirmar" });
    expect(await giftPack(adminCtx(db), USER, { ...gift, packId: "inventado" })).toEqual({ ok: false, error: "pack" });
    expect(await giftPack(adminCtx(db), USER, { ...gift, ref: "x" })).toEqual({ ok: false, error: "id" });
    expect(await giftPack(adminCtx(db), "x", gift)).toEqual({ ok: false, error: "id" });
    expect(s.grants).toHaveLength(0);
    expect(s.audit).toHaveLength(0);
  });

  it("si la auditoría falla no se regala nada", async () => {
    const { giftPack } = await import("@/server/admin/courtesy");
    const { s, db } = makeDb({ auditFails: true });
    expect(await giftPack(adminCtx(db), USER, gift)).toEqual({ ok: false, error: "error" });
    expect(s.grants).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("el plan efectivo de la ficha es el de entitlements", () => {
  /** Cliente simulado de lectura con las dos tablas que usa loadEntitlements. */
  function reader(sub: object | null, override: object | null) {
    return {
      from: (table: string) => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "subscriptions" ? sub : table === "user_plan_overrides" ? override : null, error: null }) }) }),
        // loadPlans lee plan_config con service_role: sin Supabase configurado cae a los valores del código
      }),
    } as never;
  }

  it("la ficha llama a loadEntitlements con los cobros abiertos: misma cuenta que «Plan y suscripción»", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../../src/app/admin/(protected)/usuarios/[id]/page.tsx"), "utf8");
    expect(src).toContain("loadEntitlements(admin.db, id, true)");
    expect(src).toContain("planOrigin(ent)");
    // y ya no calcula el plan solo con la suscripción
    expect(src).not.toMatch(/sub\.status === "active" \|\| sub\.status === "trialing"\) \? sub\.plan/);
  });

  it("con cortesía, con suscripción mejor y sin nada, el origen coincide con lo que calcula la app", async () => {
    const future = "2099-01-01T00:00:00Z";
    const ov = { plan_override: "pro", limits: {}, founder: false, locked_monthly_cents: null, locked_yearly_cents: null, expires_at: future };
    const free = await loadEntitlements(reader(null, null), USER, true);
    expect(planOrigin(free)).toEqual({ kind: "free" });
    const courtesy = await loadEntitlements(reader(null, ov), USER, true);
    expect(courtesy.plan).toBe("pro");
    expect(planOrigin(courtesy)).toEqual({ kind: "courtesy", until: future });
    const paying = await loadEntitlements(reader({ plan: "pro", status: "active" }, { ...ov, plan_override: "digital" }), USER, true);
    expect(planOrigin(paying)).toEqual({ kind: "subscription" });
    expect(paying.plan).toBe(PLANS.find((p) => p.id === "pro")!.id);
  });

  it("el titular no recibe el motivo ni la nota: la lectura de derechos no los pide", async () => {
    const seen: string[] = [];
    const client = {
      from: (table: string) => ({
        select: (cols: string) => {
          seen.push(`${table}:${cols}`);
          return { eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) };
        },
      }),
    } as never;
    const ent = await loadEntitlements(client, USER, true);
    expect(seen.some((c) => c.startsWith("user_plan_overrides:"))).toBe(true);
    for (const c of seen) expect(c).not.toMatch(/note|updated_by/);
    expect(Object.keys(ent)).not.toContain("note");
    // y la base de datos tampoco: el GRANT de columnas del titular no incluye la nota
    const mig = readFileSync(path.resolve(import.meta.dirname, "../../supabase/migrations/20261201001200_plan_config.sql"), "utf8");
    const grant = mig.match(/grant select \(([^)]*)\) on public\.user_plan_overrides to authenticated/)![1];
    expect(grant).not.toMatch(/note|updated_by/);
  });
});

describe("las cortesías no tocan Stripe (código)", () => {
  it("ni los módulos ni las acciones llaman a Stripe", () => {
    for (const f of ["src/server/admin/courtesy.ts", "src/server/admin/courtesy-form.ts", "src/app/admin/(protected)/usuarios/[id]/actions.ts", "src/components/admin/CourtesyPanel.tsx"]) {
      const code = readFileSync(path.resolve(import.meta.dirname, "../..", f), "utf8")
        .split("\n")
        .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
        .join("\n");
      expect(code, f).not.toMatch(/from "stripe"|@\/server\/billing\/(stripe|checkout|sync|plan-change|subscription)|\bstripe\(|\.checkout\.|subscriptions\.(create|update|cancel)|\.charges\.|paymentIntents/);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Acciones con la guarda REAL del admin (sesión, staff y aal2 simulados): sin aal2 o sin rol no se escribe nada.
describe("acciones de cortesía: guarda de admin y orden de comprobaciones", () => {
  const notFound = vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  });
  const redirect = vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  });
  const createServiceClient = vi.fn();
  const createSessionClient = vi.fn();
  let host: { origin: string | null; host: string | null };
  const nowSec = () => Math.floor(Date.now() / 1000);
  const VERIFIED = { factor_type: "totp", status: "verified", created_at: "2026-11-01T10:00:00+00:00" };
  const STAFF = { role: "admin", active: true, created_at: "2026-11-10T10:00:00+00:00" };
  const authUser = () => ({ id: ADMIN, email: "admin@asesoria.test", email_confirmed_at: "2026-01-01", factors: [VERIFIED] });
  const freshAmr = () => [{ method: "password", timestamp: nowSec() - 60 }, { method: "totp", timestamp: nowSec() - 60 }];
  function session(o: { staff?: object | null; aal?: string; amr?: unknown }) {
    return {
      auth: { getUser: async () => ({ data: { user: authUser() } }), getClaims: async () => ({ data: { claims: { aal: o.aal ?? "aal1", amr: o.amr ?? [] } } }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: o.staff ?? null }) }) }) }),
    };
  }
  const form = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  const GOOD = { user_id: USER, plan: "pro", duration: "1m", date: "", reason: "Acuerdo comercial", confirm: "on", ack_extras: "", seen: "" };
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
      return "returned";
    } catch (e) {
      return (e as Error).message;
    }
  };

  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    for (const m of [notFound, redirect, createServiceClient, createSessionClient]) m.mockClear();
    createServiceClient.mockReset();
    createSessionClient.mockReset();
    host = { origin: "https://asesoriafiscaldigital.es", host: "asesoriafiscaldigital.es" };
    vi.doMock("next/navigation", () => ({ notFound, redirect }));
    vi.doMock("next/cache", () => ({ revalidatePath: () => {} }));
    vi.doMock("next/headers", () => ({
      headers: async () => ({ get: (k: string) => (k === "origin" ? host.origin : k === "host" ? host.host : null) }),
      cookies: async () => ({ get: () => undefined }),
    }));
    vi.doMock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
    vi.doMock("@/lib/supabase/server", () => ({ createSessionClient, createServiceClient }));
    vi.doMock("@/server/billing/stripe", () => ({ stripe: () => { stripeCalls(); throw new Error("stripe"); }, billingEnabled: () => true, CHECKOUT_INTEGRATION_ID: "x" }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const actions = () => import("@/app/admin/(protected)/usuarios/[id]/actions");

  it("origen ajeno o ausente: 404 sin llegar a la guarda ni a la base de datos", async () => {
    const { grantCourtesyAction, revokeCourtesyAction, giftPackAction } = await actions();
    for (const origin of ["https://evil.example", null]) {
      host = { origin, host: "asesoriafiscaldigital.es" };
      for (const fn of [grantCourtesyAction, revokeCourtesyAction, giftPackAction]) expect(await run(() => fn(form(GOOD)))).toBe("NEXT_NOT_FOUND");
    }
    expect(createSessionClient).not.toHaveBeenCalled();
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("sin segundo factor (aal1): redirige al desafío y NO se crea el cliente de servicio ni se escribe", async () => {
    createSessionClient.mockResolvedValue(session({ staff: STAFF, aal: "aal1" }));
    const { grantCourtesyAction, revokeCourtesyAction, giftPackAction } = await actions();
    for (const fn of [grantCourtesyAction, revokeCourtesyAction, giftPackAction]) expect(await run(() => fn(form(GOOD)))).toMatch(/^NEXT_REDIRECT:\/acceso\/mfa\//);
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("aal2 pero sin rol de admin (cliente): 404 y no se crea el cliente de servicio", async () => {
    createSessionClient.mockResolvedValue(session({ staff: null, aal: "aal2", amr: freshAmr() }));
    const { grantCourtesyAction, revokeCourtesyAction, giftPackAction } = await actions();
    for (const fn of [grantCourtesyAction, revokeCourtesyAction, giftPackAction]) expect(await run(() => fn(form(GOOD)))).toBe("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("personal con rol que no es admin o desactivado: 404", async () => {
    const { grantCourtesyAction } = await actions();
    for (const staff of [{ ...STAFF, role: "support" }, { ...STAFF, active: false }]) {
      createSessionClient.mockResolvedValue(session({ staff, aal: "aal2", amr: freshAmr() }));
      expect(await run(() => grantCourtesyAction(form(GOOD)))).toBe("NEXT_NOT_FOUND");
    }
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("admin válido: id no uuid da 404 sin escribir; entrada inválida vuelve a la ficha con el error", async () => {
    const { s, db } = makeDb();
    createSessionClient.mockResolvedValue(session({ staff: STAFF, aal: "aal2", amr: freshAmr() }));
    createServiceClient.mockReturnValue(db);
    const { grantCourtesyAction } = await actions();
    expect(await run(() => grantCourtesyAction(form({ ...GOOD, user_id: "no-uuid" })))).toBe("NEXT_NOT_FOUND");
    expect(await run(() => grantCourtesyAction(form({ ...GOOD, plan: "oro" })))).toBe(`NEXT_REDIRECT:/admin/usuarios/${USER}/?r=plan#cortesia`);
    expect(await run(() => grantCourtesyAction(form({ ...GOOD, reason: "no" })))).toBe(`NEXT_REDIRECT:/admin/usuarios/${USER}/?r=motivo#cortesia`);
    expect(await run(() => grantCourtesyAction(form({ ...GOOD, confirm: "" })))).toBe(`NEXT_REDIRECT:/admin/usuarios/${USER}/?r=confirmar#cortesia`);
    expect(await run(() => grantCourtesyAction(form({ ...GOOD, duration: "date", date: "2020-01-01" })))).toBe(`NEXT_REDIRECT:/admin/usuarios/${USER}/?r=fecha#cortesia`);
    expect(s.rpcs.filter((r) => r.name === "admin_set_user_override")).toHaveLength(0);
    expect(s.audit).toHaveLength(0);
  });

  it("admin válido: la concesión escribe y audita, y nunca toca Stripe", async () => {
    const { s, db } = makeDb();
    createSessionClient.mockResolvedValue(session({ staff: STAFF, aal: "aal2", amr: freshAmr() }));
    createServiceClient.mockReturnValue(db);
    const { grantCourtesyAction, revokeCourtesyAction } = await actions();
    expect(await run(() => grantCourtesyAction(form(GOOD)))).toBe(`NEXT_REDIRECT:/admin/usuarios/${USER}/?r=concedida#cortesia`);
    expect(s.override).toMatchObject({ plan_override: "pro", note: "Acuerdo comercial" });
    expect(s.audit.map((a) => a.action)).toEqual(["plan.override_set", "user.courtesy_grant"]);
    // retirar con el estado visto
    const seen = s.override!.updated_at;
    expect(await run(() => revokeCourtesyAction(form({ user_id: USER, reason: "ya paga", seen })))).toBe(`NEXT_REDIRECT:/admin/usuarios/${USER}/?r=retirada#cortesia`);
    expect(s.override!.plan_override).toBeNull();
    expect(stripeCalls).not.toHaveBeenCalled();
  });
});
