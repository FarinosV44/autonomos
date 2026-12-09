/**
 * Tope diario de llamadas al modelo y subida masiva: remanente de hoy (dailyCallsLeft, loadQuota), reparto del cupo
 * (readBudget) y reanudación de los documentos «pendientes» por tope diario al día siguiente (resumableIds).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { DAILY_CALLS, DAILY_COST_MICRO_USD } from "@/server/documents/config";
import { dailyCallsLeft, loadQuota, resumableIds, type InboxRow } from "@/server/documents/inbox";
import { BulkPlanCache, uploadRateLimit } from "@/server/documents/volume";
import { readBudget } from "@/lib/documents/upload-client";

const row = (o: Partial<InboxRow>): InboxRow => ({
  id: "d1",
  original_name: "a.png",
  mime_type: "image/png",
  status: "uploaded",
  created_at: "2026-12-08T10:00:00.000Z",
  issuer_name: null,
  doc_number: null,
  doc_date: null,
  doc_total_cents: null,
  currency: null,
  confidence: null,
  last_error: null,
  processing_started_at: null,
  doc_kind: null,
  ...o,
});

describe("dailyCallsLeft", () => {
  it("resta las llamadas de hoy del tope; sin filas, el tope entero", () => {
    expect(dailyCallsLeft([])).toBe(DAILY_CALLS);
    expect(dailyCallsLeft(null)).toBe(DAILY_CALLS);
    expect(dailyCallsLeft([{ metric: "ocr_calls", value: 45 }])).toBe(DAILY_CALLS - 45);
    expect(dailyCallsLeft([{ metric: "ocr_calls", value: DAILY_CALLS + 5 }])).toBe(0);
  });
  it("si el gasto del día llegó al tope, no queda ninguna aunque sobren llamadas", () => {
    expect(dailyCallsLeft([{ metric: "ocr_calls", value: 3 }, { metric: "ocr_cost_micro_usd", value: DAILY_COST_MICRO_USD }])).toBe(0);
  });
});

describe("loadQuota: lecturas del plan y llamadas que quedan hoy", () => {
  it("lee el contador del periodo y los del día de Madrid (reloj inyectado)", async () => {
    const periods: string[] = [];
    const client = {
      from: (t: string) => {
        const f: Record<string, unknown> = {};
        let metricIn: string[] | null = null;
        let period = "";
        f.select = () => f;
        f.eq = (k: string, v: string) => (k === "period" && (period = v), f);
        f.in = (_k: string, v: string[]) => ((metricIn = v), f);
        f.maybeSingle = async () => ({ data: t === "usage_counters" ? { value: 4 } : null, error: null });
        f.then = (ok: (v: unknown) => unknown) => {
          periods.push(period);
          return Promise.resolve({ data: metricIn ? [{ metric: "ocr_calls", value: 20 }] : null, error: null }).then(ok);
        };
        return f;
      },
    } as unknown as SupabaseClient;
    const q = await loadQuota(client, "u1", new Date("2026-12-09T09:00:00.000Z"));
    expect(q?.used).toBe(4);
    expect(q?.dailyCallsLeft).toBe(DAILY_CALLS - 20);
    expect(periods).toContain("2026-12-09");
  });
});

describe("readBudget: lo que se puede leer hoy", () => {
  it("manda el menor entre el cupo y el tope diario, y dice cuál", () => {
    expect(readBudget(100, 30)).toEqual({ left: 30, binding: "day" });
    expect(readBudget(10, 30)).toEqual({ left: 10, binding: "month" });
    expect(readBudget(10, 10)).toEqual({ left: 10, binding: "month" });
    expect(readBudget(0, 60)).toEqual({ left: 0, binding: "month" });
    expect(readBudget(null, 12)).toEqual({ left: 12, binding: "day" });
    expect(readBudget(7, null)).toEqual({ left: 7, binding: "month" });
    expect(readBudget(null, null)).toEqual({ left: null, binding: null });
  });
});

describe("resumableIds: reanudación sin tarea programada, al abrir la bandeja", () => {
  const NOW = new Date("2026-12-09T09:00:00.000Z");
  it("daily_limit anotado AYER (día de Madrid) se reanuda hoy; anotado HOY no (sin bucles)", () => {
    const yesterday = row({ id: "y", last_error: "daily_limit", updated_at: "2026-12-08T22:30:00.000Z" }); // 23:30 del 8 en Madrid
    const today = row({ id: "t", last_error: "daily_limit", updated_at: "2026-12-08T23:30:00.000Z" }); // 00:30 del 9 en Madrid
    expect(resumableIds([yesterday, today], NOW)).toEqual(["y"]);
  });
  it("daily_limit sin fecha de modificación no se reanuda (conservador)", () => {
    expect(resumableIds([row({ last_error: "daily_limit" })], NOW)).toEqual([]);
  });
  it("quota_exceeded solo se reanuda si ya quedan lecturas (cupo renovado, plan o paquete)", () => {
    const r = row({ id: "q", last_error: "quota_exceeded", updated_at: "2026-12-09T08:00:00.000Z" });
    expect(resumableIds([r], NOW)).toEqual([]);
    expect(resumableIds([r], NOW, { quotaLeft: 0 })).toEqual([]);
    expect(resumableIds([r], NOW, { quotaLeft: 5 })).toEqual(["q"]);
  });
  it("consent_required sigue esperando al usuario; los pendientes normales y los atascados siguen reanudándose", () => {
    const stuck = row({ id: "s", status: "processing", processing_started_at: "2026-12-09T08:00:00.000Z" });
    const fresh = row({ id: "f" });
    const consent = row({ id: "c", last_error: "consent_required", updated_at: "2026-12-01T08:00:00.000Z" });
    expect(resumableIds([consent, fresh, stuck], NOW, { quotaLeft: 9 })).toEqual(["f", "s"]);
  });
});

describe("BulkPlanCache y reparto por nivel", () => {
  it("recuerda el plan 30 s, caduca y está acotada", () => {
    let t = 1_000;
    const c = new BulkPlanCache(30_000, 2, () => t);
    expect(c.get("u")).toBeUndefined();
    c.set("u", false);
    expect(c.get("u")).toBe(false);
    t += 29_999;
    expect(c.get("u")).toBe(false);
    t += 2;
    expect(c.get("u")).toBeUndefined();
    c.set("a", true);
    c.set("b", false);
    c.set("c", true);
    expect(c.get("a")).toBeUndefined();
    expect(c.get("c")).toBe(true);
  });

  it("uploadRateLimit: «any» usa documents:<id> y «standard» documents-standard:<id>, cada uno con su limitador", () => {
    const keys: string[] = [];
    const mk = (name: string, ok: boolean) => ({ check: (k: string) => (keys.push(name + "|" + k), { ok, limit: 10, remaining: 0, resetSeconds: 7 }) });
    const limiters = { documents: mk("any", true), documentsStandard: mk("std", false) };
    expect(uploadRateLimit(limiters, "u9", "any").ok).toBe(true);
    const std = uploadRateLimit(limiters, "u9", "standard");
    expect(std.ok).toBe(false);
    expect(std.headers["Retry-After"]).toBe("7");
    expect(keys).toEqual(["any|documents:u9", "std|documents-standard:u9"]);
  });
});
