/**
 * Cliente de Supabase en memoria para probar la facturación sin base de datos: tablas como listas de filas y el subconjunto del
 * constructor de consultas que usa el código (select / insert / update / upsert / delete, filtros, order, limit, single). Las funciones
 * SQL (rpc) se simulan con manejadores por nombre. No sustituye a PGlite (tests/unit/billing-sql.test.ts prueba el SQL de verdad).
 */
export type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string; code?: string } | null; count?: number | null };
type Handler = (args: Row, db: FakeDb) => unknown | Promise<unknown>;

export class FakeDb {
  tables = new Map<string, Row[]>();
  rpcs = new Map<string, Handler>();
  calls: { rpc: string; args: Row }[] = [];
  /** Tablas cuyas consultas fallan (simula una migración sin aplicar). */
  failing = new Set<string>();

  table(name: string): Row[] {
    if (!this.tables.has(name)) this.tables.set(name, []);
    return this.tables.get(name)!;
  }
  seed(name: string, rows: Row[]): this {
    this.table(name).push(...rows.map((r) => ({ ...r })));
    return this;
  }
  on(name: string, h: Handler): this {
    this.rpcs.set(name, h);
    return this;
  }
  from(name: string): Query {
    return new Query(this, name);
  }
  async rpc(name: string, args: Row = {}): Promise<{ data: unknown; error: { message: string } | null }> {
    this.calls.push({ rpc: name, args });
    const h = this.rpcs.get(name);
    if (!h) return { data: null, error: { message: `rpc sin manejador: ${name}` } };
    try {
      return { data: await h(args, this), error: null };
    } catch (e) {
      return { data: null, error: { message: e instanceof Error ? e.message : "error" } };
    }
  }
}

const cmp = (a: unknown, b: unknown) => (a === b ? 0 : (a as number) < (b as number) ? -1 : 1);

class Query implements PromiseLike<Result> {
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private conflict: string | null = null;
  private filters: ((r: Row) => boolean)[] = [];
  private orders: { col: string; asc: boolean; nullsFirst: boolean }[] = [];
  private max = Infinity;
  private head = false;
  private wantCount = false;
  private mode: "one" | "maybe" | null = null;
  private returning = false;

  constructor(
    private db: FakeDb,
    private name: string,
  ) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op !== "select") this.returning = true;
    this.head = Boolean(opts?.head);
    this.wantCount = Boolean(opts?.count);
    return this;
  }
  insert(p: Row | Row[]) {
    this.op = "insert";
    this.payload = p;
    return this;
  }
  update(p: Row) {
    this.op = "update";
    this.payload = p;
    return this;
  }
  upsert(p: Row | Row[], o?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = p;
    this.conflict = o?.onConflict ?? null;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(c: string, v: unknown) {
    this.filters.push((r) => r[c] === v);
    return this;
  }
  neq(c: string, v: unknown) {
    this.filters.push((r) => r[c] !== v);
    return this;
  }
  in(c: string, v: unknown[]) {
    this.filters.push((r) => v.includes(r[c]));
    return this;
  }
  lt(c: string, v: unknown) {
    this.filters.push((r) => r[c] != null && cmp(r[c], v) < 0);
    return this;
  }
  gt(c: string, v: unknown) {
    this.filters.push((r) => r[c] != null && cmp(r[c], v) > 0);
    return this;
  }
  gte(c: string, v: unknown) {
    this.filters.push((r) => r[c] != null && cmp(r[c], v) >= 0);
    return this;
  }
  not(c: string, op: string, v: unknown) {
    if (op === "is") this.filters.push((r) => (v === null ? r[c] != null : r[c] !== v));
    return this;
  }
  order(col: string, o?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.orders.push({ col, asc: o?.ascending !== false, nullsFirst: Boolean(o?.nullsFirst) });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }
  single() {
    this.mode = "one";
    return this;
  }

  private matching(): Row[] {
    return this.db.table(this.name).filter((r) => this.filters.every((f) => f(r)));
  }

  private run(): Result {
    if (this.db.failing.has(this.name)) return { data: null, error: { message: `tabla no disponible: ${this.name}` } };
    const table = this.db.table(this.name);
    let out: Row[] = [];
    if (this.op === "insert" || this.op === "upsert") {
      const rows = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((r) => ({ ...r }));
      for (const r of rows) {
        if (this.op === "upsert" && this.conflict) {
          const keys = this.conflict.split(",");
          const hit = table.find((t) => keys.every((k) => t[k] === r[k]));
          if (hit) {
            Object.assign(hit, r);
            out.push(hit);
            continue;
          }
        }
        if (this.op === "insert" && this.name === "billing_reconciliation_runs" && r.status === undefined && table.some((t) => t.status === "running")) {
          return { data: null, error: { message: "duplicate key", code: "23505" } };
        }
        const row: Row = { id: `${this.name}-${table.length + 1}`, ...(this.name === "billing_reconciliation_runs" ? { status: "running" } : {}), ...r };
        table.push(row);
        out.push(row);
      }
    } else if (this.op === "update") {
      out = this.matching();
      for (const r of out) Object.assign(r, this.payload);
    } else if (this.op === "delete") {
      out = this.matching();
      this.db.tables.set(this.name, table.filter((r) => !out.includes(r)));
    } else {
      out = this.matching();
    }
    for (const { col, asc, nullsFirst } of [...this.orders].reverse()) {
      out = [...out].sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        if (av == null || bv == null) return av == null && bv == null ? 0 : (av == null ? -1 : 1) * (nullsFirst ? 1 : -1);
        return cmp(av, bv) * (asc ? 1 : -1);
      });
    }
    const count = out.length;
    if (this.max !== Infinity) out = out.slice(0, this.max);
    if (this.head) return { data: null, error: null, count };
    if (this.mode) return { data: out[0] ?? null, error: null, count };
    const wantsRows = this.op === "select" || this.returning;
    return { data: wantsRows ? out.map((r) => ({ ...r })) : null, error: null, count: this.wantCount ? count : null };
  }

  then<A, B>(onfulfilled?: ((v: Result) => A | PromiseLike<A>) | null, onrejected?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.run()).then(onfulfilled, onrejected);
  }
}

/** Reclamo de eventos de Stripe igual que la función SQL claim_stripe_event (core, 20261130000000): idempotente y con reclamo de atascados. */
export function claimStripeEventHandler(now: () => Date = () => new Date()): Handler {
  return (a, db) => {
    const t = db.table("stripe_webhook_events");
    let row = t.find((r) => r.event_id === a.p_event_id);
    if (!row) {
      row = { event_id: a.p_event_id, type: a.p_type, stripe_created_at: a.p_stripe_created_at, status: "received", attempts: 0, updated_at: now().toISOString(), received_at: now().toISOString(), last_error: null };
      t.push(row);
    }
    const stale = row.status === "processing" && new Date(row.updated_at as string).getTime() < now().getTime() - 15 * 60_000;
    if (row.status === "received" || row.status === "failed" || stale) {
      row.status = "processing";
      row.attempts = (row.attempts as number) + 1;
      row.updated_at = now().toISOString();
      return "process";
    }
    return row.status === "processed" ? "already_processed" : "in_progress";
  };
}
