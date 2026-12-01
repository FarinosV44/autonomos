import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente de Supabase falso para las pruebas del asistente: registra cada consulta (tabla, operación, filtros y
 * datos) y responde con lo que devuelva `respond`. Las cadenas son «thenables», como las de supabase-js.
 */
export interface FakeCall {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "rpc";
  filters: Array<[string, string, unknown]>;
  payload?: unknown;
  head?: boolean;
}

export type Responder = (call: FakeCall) => { data?: unknown; error?: unknown; count?: number };

export function fakeSupabase(respond: Responder = () => ({ data: null })) {
  const calls: FakeCall[] = [];
  const chain = (call: FakeCall) => {
    const result = () => {
      const r = respond(call);
      return { data: r.data ?? null, error: r.error ?? null, count: r.count ?? null };
    };
    const self: Record<string, unknown> = {
      select: (_cols?: string, opts?: { head?: boolean }) => {
        if (call.op !== "insert" && call.op !== "update") call.op = "select";
        if (opts?.head) call.head = true;
        return self;
      },
      insert: (payload: unknown) => ((call.op = "insert"), (call.payload = payload), self),
      update: (payload: unknown) => ((call.op = "update"), (call.payload = payload), self),
      delete: () => ((call.op = "delete"), self),
      eq: (c: string, v: unknown) => (call.filters.push([c, "eq", v]), self),
      gte: (c: string, v: unknown) => (call.filters.push([c, "gte", v]), self),
      or: (v: unknown) => (call.filters.push(["or", "or", v]), self),
      order: () => self,
      limit: () => self,
      returns: () => self,
      single: () => Promise.resolve(result()),
      maybeSingle: () => Promise.resolve(result()),
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, ko),
    };
    return self;
  };
  const client = {
    from: (table: string) => {
      const call: FakeCall = { table, op: "select", filters: [] };
      calls.push(call);
      return chain(call);
    },
    rpc: (name: string, args: unknown) => {
      const call: FakeCall = { table: name, op: "rpc", filters: [], payload: args };
      calls.push(call);
      const r = respond(call);
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}
