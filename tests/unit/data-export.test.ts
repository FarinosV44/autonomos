/**
 * Exportación de datos del titular (arts. 15 y 20 RGPD, #34): incluye TODO lo suyo (secciones, CSV de facturas, archivos del bucket),
 * no incluye nada ajeno (aunque la fuente devolviera filas de otros), no incluye secretos ni columnas internas y el ZIP es válido.
 */
import { describe, expect, it } from "vitest";
import { exportEntries, invoicesCsv, type ExportSource, type ExportSubject, type Row } from "@/server/privacy/export";
import { EXPORT_SPECS } from "@/server/privacy/export-spec";
import { zipSafeName, zipStream } from "@/server/privacy/zip";
import { collect, readZip } from "./helpers/zip-read";

const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const STAFF = "dddddddd-dddd-dddd-dddd-dddddddddddd";
const subject: ExportSubject = { userId: A, email: "a@example.test", createdAt: "2026-01-01T00:00:00Z", lastSignInAt: "2026-12-01T00:00:00Z", providers: ["email"], mfaEnabled: true };
const NOW = new Date("2026-12-02T10:00:00Z");

/** Tablas de dos titulares; cada fila lleva la columna de titular de su tabla. */
function world(): Record<string, Row[]> {
  const own = (u: string, tag: string) => ({
    profiles: [{ id: u, full_name: "Nombre " + tag, tax_id: tag === "A" ? "12345678Z" : "87654321X", privacy_accepted_at: "2026-01-02T00:00:00Z", privacy_policy_version: "2026-01", marketing_consent_at: null, assistant_notice_accepted_at: "2026-02-01T00:00:00Z", document_ai_notice_accepted_at: null }],
    invoices: [
      { id: "inv-" + tag + "1", owner_id: u, direction: "issued", series: "A", number: tag + "-1", issue_date: "2026-03-10", counterparty_name: "=HYPERLINK(\"x\")", counterparty_tax_id: "B12345674", concept: "Servicios; \"quoted\"", base_cents: 10000, vat_rate: 21, vat_cents: 2100, withholding_rate: 0, withholding_cents: 0, total_cents: 12100, currency: "EUR", category: null, deductibility: "not_applicable", deductible_share: null, status: "confirmed", payment_status: "paid", is_rectifying: false, vf_hash: "hash" + tag },
      { id: "inv-" + tag + "2", owner_id: u, direction: "received", series: null, number: "R-9", issue_date: "2026-04-01", counterparty_name: "Proveedor", counterparty_tax_id: "A58818501", concept: null, base_cents: -500, vat_rate: 21, vat_cents: -105, withholding_rate: 0, withholding_cents: 0, total_cents: -605, currency: "EUR", category: "software", deductibility: "deductible", deductible_share: null, status: "draft", payment_status: "unknown", is_rectifying: true, vf_hash: null },
    ],
    invoice_corrections: [{ id: 1, invoice_id: "inv-" + tag + "1", field: "concept", old_value: null, new_value: "x", source: "user", changed_at: "2026-03-11T00:00:00Z", changed_by: STAFF }],
    documents: [{ id: "doc-" + tag, owner_id: u, storage_path: u + "/00000000-0000-4000-8000-000000000001.pdf", original_name: "ticket " + tag + ".pdf", size_bytes: 5, mime_type: "application/pdf", lease_token: "secreto-lease" }],
    simulations: [{ id: "sim-" + tag, owner_id: u, tool_id: "irpf", input: {}, result: {} }],
    deadline_alerts: [{ id: "al-" + tag, owner_id: u, model: "303", days_before: 5 }],
    reminders: [{ id: "rem-" + tag, owner_id: u, due_date: "2026-04-20", title: "303" }],
    tax_filings: [{ id: "tf-" + tag, owner_id: u, model: "303", fiscal_year: 2026, period: "1T", status: "reviewed", reviewed_by: STAFF, reviewed_at: "2026-03-05T00:00:00Z" }],
    document_rules: [{ id: "dr-" + tag, owner_id: u, issuer_tax_id: "B12345674", category: "software" }],
    assistant_conversations: [{ id: "conv-" + tag, owner_id: u, title: "Duda " + tag }],
    assistant_messages: [{ id: 1, conversation_id: "conv-" + tag, owner_id: u, role: "user", content: "hola " + tag }],
    account_balances: [{ id: "bal-" + tag, owner_id: u, balance_cents: 100000, balance_date: "2026-03-01" }],
    verifactu_records: [{ id: "vr-" + tag, owner_id: u, issuer_nif: "NIF" + tag, kind: "alta", chain_seq: 1, hash: "A".repeat(64), num_serie: "E-1", remission_status: "pending" }],
    verifactu_chains: [{ issuer_nif: "NIF" + tag, owner_id: u, last_seq: 1, last_hash: "A".repeat(64) }],
    invoice_number_sequences: [{ owner_id: u, series: "E", year: 2026, last_number: 4 }],
    verifactu_certificates: [{ owner_id: u, nif: "NIF" + tag, kind: "persona_fisica", holder_name: "TITULAR " + tag, issuer_name: "AC DE PRUEBAS", fingerprint_sha256: "B".repeat(64), not_before: "2026-01-01T00:00:00Z", not_after: "2027-01-01T00:00:00Z", created_at: "2026-03-01T00:00:00Z", updated_at: "2026-03-01T00:00:00Z" }],
    email_log: [{ id: "el-" + tag, user_id: u, kind: "welcome", status: "sent", attempts: 1, provider_id: "re_" + tag, created_at: "2026-03-01T00:00:00Z", sent_at: "2026-03-01T00:00:01Z" }],
    bank_statements: [{ id: "bs-" + tag, owner_id: u, source: "norma43", file_name: "extracto.n43", account_label: "···· 6789", period_from: "2026-03-01", period_to: "2026-03-31", movements_count: 1, created_at: "2026-03-31T10:00:00Z" }],
    bank_movements: [{ id: "bm-" + tag, owner_id: u, statement_id: "bs-" + tag, booking_date: "2026-03-05", value_date: "2026-03-05", amount_cents: 12100, concept: "TRANSFERENCIA", reference: "", movement_hash: "h".repeat(64), status: "pending", created_at: "2026-03-31T10:00:00Z" }],
    fixed_assets: [{ id: "fa-" + tag, owner_id: u, name: "Portátil", kind: "equipos_informaticos", in_service_date: "2026-03-15", base_cents: 150000, units: 1 }],
    usage_counters: [{ user_id: u, period: "2026-03", metric: "assistant_messages", value: 4 }],
    subscriptions: [{ user_id: u, plan: "digital", status: "active", stripe_customer_id: "cus_" + tag, stripe_subscription_id: "sub_" + tag, current_period_end: null, cancel_at_period_end: false, billing_interval: "month", stripe_schedule_id: "sched_secreto_" + tag, updated_at: "2026-03-01T00:00:00Z" }],
    user_plan_overrides: [{ user_id: u, plan_override: null, limits: {}, founder: false, note: "nota interna de " + tag, updated_by: STAFF }],
    addon_purchases: [{ id: "ap-" + tag, user_id: u, pack_id: "scans_25", metric: "ai_documents", quantity: 25, remaining: 20, stripe_checkout_session_id: "cs_secreto_" + tag, stripe_payment_intent_id: "pi_secreto_" + tag }],
    cases: [{ id: "case-" + tag, client_id: u, service_id: "consulta", title: "Consulta " + tag, status: "closed" }],
    case_messages: [
      { id: "m1-" + tag, case_id: "case-" + tag, author_id: u, body: "pregunta " + tag, created_at: "2026-03-01T00:00:00Z" },
      { id: "m2-" + tag, case_id: "case-" + tag, author_id: STAFF, body: "respuesta " + tag, created_at: "2026-03-02T00:00:00Z" },
    ],
    ai_connections: [{ id: "ai-" + tag, user_id: u, client_id: "c", client_name: "Claude", scopes: ["calculators:use"] }],
    api_keys: [{ id: "k-" + tag, user_id: u, name: "mi clave", prefix: "cdr_live_" + tag, key_hash: "HASH-SECRETO-" + tag, scopes: [], environment: "sandbox" }],
    audit_log: [{ id: 1, client_id: u, at: "2026-03-01T00:00:00Z", actor_kind: "user", actor_id: STAFF, action: "x", subject_table: null, subject_id: null, meta: {} }],
  });
  const a = own(A, "A");
  const b = own(B, "B");
  const merged: Record<string, Row[]> = {};
  for (const k of Object.keys(a) as (keyof typeof a)[]) merged[k] = [...(a[k] as Row[]), ...(b[k] as Row[])];
  return merged;
}

/** Fuente en memoria. `leaky` ignora el filtro (simula un RLS que deja ver filas de más, p. ej. un administrador). */
function fakeSource(tables: Record<string, Row[]>, files: Record<string, Uint8Array>, opts: { leaky?: boolean; failDownload?: string[]; log?: string[] } = {}): ExportSource {
  return {
    async select(table, columns, filter) {
      opts.log?.push(table + ":" + columns);
      const rows = (tables[table] ?? []).filter((r) => opts.leaky || filter.values.includes(String(r[filter.column])));
      const cols = columns === "*" ? null : columns.split(",").map((c) => c.trim());
      return { rows: rows.map((r) => (cols ? Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]])) : { ...r })), truncated: false };
    },
    async download(p) {
      if (opts.failDownload?.includes(p)) return null;
      return files[p] ?? null;
    },
  };
}

async function build(source: ExportSource, limits?: { maxFileBytes: number; maxFiles: number }, onForeign?: (s: string, n: number) => void) {
  const zip = await collect(zipStream(exportEntries(source, subject, NOW, limits, onForeign), NOW));
  const files = readZip(zip);
  const text = (n: string) => new TextDecoder().decode(files.get(n));
  return { files, text, zip };
}

const FILES = { [A + "/00000000-0000-4000-8000-000000000001.pdf"]: new Uint8Array([37, 80, 68, 70, 45]) };

describe("la exportación incluye todo lo del titular", () => {
  it("una sección JSON por cada tabla de la lista, el CSV de facturas, los consentimientos, la cuenta y el manifiesto", async () => {
    const { files, text } = await build(fakeSource(world(), FILES));
    for (const s of EXPORT_SPECS) expect(files.has(`datos/${s.section}.json`), s.section).toBe(true);
    for (const n of ["LEEME.txt", "manifiesto.json", "cuenta.json", "consentimientos.json", "datos/facturas.csv"]) expect(files.has(n), n).toBe(true);
    const manifest = JSON.parse(text("manifiesto.json"));
    expect(manifest.formato).toBe("afd-export/1");
    expect(manifest.titular).toBe(A);
    for (const s of EXPORT_SPECS) expect(manifest.secciones[s.section].filas, s.section).toBeGreaterThan(0);
  });

  it("el contenido de cada sección es el del titular", async () => {
    const { text } = await build(fakeSource(world(), FILES));
    const get = (s: string) => JSON.parse(text(`datos/${s}.json`)) as Row[];
    expect(get("perfil")[0]).toMatchObject({ id: A, full_name: "Nombre A", tax_id: "12345678Z" });
    expect(get("facturas").map((r) => r.id)).toEqual(["inv-A1", "inv-A2"]);
    expect(get("correcciones_facturas")).toHaveLength(1);
    expect(get("asistente_mensajes")[0]).toMatchObject({ content: "hola A" });
    expect(get("suscripcion")[0]).toMatchObject({ stripe_customer_id: "cus_A", stripe_subscription_id: "sub_A" });
    expect(get("saldos")[0]).toMatchObject({ balance_cents: 100000 });
    expect(get("extractos_bancarios")[0]).toMatchObject({ account_label: "···· 6789" });
    expect(get("movimientos_bancarios")[0]).toMatchObject({ amount_cents: 12100, concept: "TRANSFERENCIA" });
    expect(get("movimientos_bancarios")[0]).not.toHaveProperty("movement_hash");
    expect(get("presentaciones")).toHaveLength(1);
    expect(get("registro_actividad")).toHaveLength(1);
    expect(JSON.parse(text("consentimientos.json"))).toMatchObject({ politica_de_privacidad_aceptada: "2026-01-02T00:00:00Z", version_de_la_politica: "2026-01", consentimiento_comercial: null });
    expect(JSON.parse(text("cuenta.json"))).toMatchObject({ id: A, correo: "a@example.test", verificacion_en_dos_pasos: true });
  });

  it("incluye los archivos del bucket con el identificador del documento y su nombre", async () => {
    const { files, text } = await build(fakeSource(world(), FILES));
    expect([...files.keys()].filter((n) => n.startsWith("documentos/"))).toEqual(["documentos/doc-A_ticket A.pdf"]);
    expect([...files.get("documentos/doc-A_ticket A.pdf")!]).toEqual([37, 80, 68, 70, 45]);
    expect(JSON.parse(text("manifiesto.json")).documentos).toEqual({ incluidos: 1, no_incluidos: [] });
  });

  it("el CSV de facturas es legible por hojas de cálculo y a prueba de fórmulas, con los importes en euros", async () => {
    const { text, files } = await build(fakeSource(world(), FILES));
    const csv = text("datos/facturas.csv");
    expect([...files.get("datos/facturas.csv")!.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM UTF-8 para Excel
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("Base (€);IVA (%)");
    expect(lines[1]).toContain("100,00;21,00;21,00;0,00;0,00;121,00");
    expect(lines[1]).toContain("10/03/2026"); // fecha de emisión 2026-03-10 en formato español (no vacía)
    expect(lines[2]).toContain("01/04/2026");
    expect(lines[1]).toContain("'=HYPERLINK"); // texto con «=» inicial: neutralizado
    expect(lines[2]).toContain("-5,00;21,00;-1,05"); // importes negativos (rectificativa)
    expect(invoicesCsv([])).toContain("Identificador");
  });

  it("el ZIP es válido: CRC y tamaños correctos y nombres seguros", async () => {
    const { files } = await build(fakeSource(world(), FILES));
    for (const n of files.keys()) {
      expect(n.startsWith("/") || n.includes("..") || n.includes("\\"), n).toBe(false);
    }
    expect(zipSafeName("../../etc/passwd")).toBe("etc/passwd");
    expect(zipSafeName("C:\\x\\..\\y.pdf")).toBe("C_/x/y.pdf");
  });
});

describe("la lista de lectura", () => {
  it("cada consulta incluye la columna del titular (si no, el filtro de seguridad descartaría todas las filas)", () => {
    for (const s of EXPORT_SPECS) expect(s.columns === "*" || s.columns.split(",").includes(s.ownerColumn), s.section).toBe(true);
  });
  it("las secciones hijas dependen de una sección anterior", () => {
    const seen = new Set<string>();
    for (const s of EXPORT_SPECS) {
      if (s.parent) expect(seen.has(s.parent.section), s.section).toBe(true);
      seen.add(s.section);
    }
  });
});

describe("la exportación no incluye nada ajeno ni secretos", () => {
  const FOREIGN = [B, "inv-B", "Nombre B", "87654321X", "cus_B", "sub_B", "doc-B", "ticket B", "pregunta B", "respuesta B", "hola B", "Duda B", "cdr_live_B"];
  const SECRETS = ["HASH-SECRETO", "nota interna", "sched_secreto", "cs_secreto", "pi_secreto", "secreto-lease", STAFF, "key_hash", "lease_token", "updated_by", "changed_by", "author_id", "actor_id"];

  async function all(source: ExportSource) {
    const { files } = await build(source);
    return [...files.entries()].filter(([n]) => !n.startsWith("documentos/")).map(([n, d]) => n + "\n" + new TextDecoder().decode(d)).join("\n");
  }

  it("con una fuente honesta: nada de otros titulares, ni secretos, ni columnas internas", async () => {
    const blob = await all(fakeSource(world(), FILES));
    for (const f of FOREIGN) expect(blob, f).not.toContain(f);
    for (const s of SECRETS) expect(blob, s).not.toContain(s);
  });

  it("con una fuente que se pasa de permisiva (RLS de administrador): se descarta lo ajeno y se avisa", async () => {
    const seen: string[] = [];
    const { files, text } = await build(fakeSource(world(), FILES, { leaky: true }), undefined, (s, n) => seen.push(`${s}:${n}`));
    const blob = [...files.entries()].map(([n, d]) => (n.startsWith("documentos/") ? "" : new TextDecoder().decode(d))).join("\n");
    for (const f of FOREIGN) expect(blob, f).not.toContain(f);
    expect(seen.length).toBeGreaterThan(5);
    expect(JSON.parse(text("datos/facturas.csv".replace("csv", "json"))).map((r: Row) => r.owner_id)).toEqual([A, A]);
  });

  it("los mensajes de una consulta indican el autor como titular o equipo, sin identificadores", async () => {
    const { text } = await build(fakeSource(world(), FILES));
    expect((JSON.parse(text("datos/encargos_mensajes.json")) as Row[]).map((m) => m.autor)).toEqual(["titular", "equipo"]);
  });

  it("las tablas con secretos piden sus columnas una a una, nunca «*»", async () => {
    const log: string[] = [];
    await build(fakeSource(world(), FILES, { log }));
    for (const t of ["api_keys", "subscriptions", "user_plan_overrides", "addon_purchases", "audit_log", "cases", "case_messages", "ai_connections", "invoice_corrections"]) {
      const q = log.find((l) => l.startsWith(t + ":"))!;
      expect(q, t).toBeDefined();
      expect(q, t).not.toContain(":*");
    }
    expect(log.find((l) => l.startsWith("api_keys:"))).not.toContain("key_hash");
  });

  it("nunca se descarga un archivo fuera de la carpeta del titular", async () => {
    const w = world();
    w.documents.push({ id: "doc-x", owner_id: A, storage_path: B + "/00000000-0000-4000-8000-000000000002.pdf", original_name: "ajeno.pdf", size_bytes: 5 });
    w.documents.push({ id: "doc-y", owner_id: A, storage_path: A + "/../" + B + "/z.pdf", original_name: "traversal.pdf", size_bytes: 5 });
    const downloaded: string[] = [];
    const src = fakeSource(w, { ...FILES, [B + "/00000000-0000-4000-8000-000000000002.pdf"]: new Uint8Array([1]) });
    const wrapped: ExportSource = { select: src.select, download: async (p) => (downloaded.push(p), src.download(p)) };
    const { text, files } = await build(wrapped);
    expect(downloaded).toEqual([A + "/00000000-0000-4000-8000-000000000001.pdf"]);
    expect(JSON.parse(text("manifiesto.json")).documentos.no_incluidos).toEqual([{ id: "doc-x", reason: "ruta_no_valida" }, { id: "doc-y", reason: "ruta_no_valida" }]);
    expect([...files.keys()].some((n) => n.includes("ajeno"))).toBe(false);
  });
});

describe("robustez", () => {
  it("un archivo que no se puede descargar no aborta la exportación: se lista en el manifiesto", async () => {
    const path = A + "/00000000-0000-4000-8000-000000000001.pdf";
    const { text, files } = await build(fakeSource(world(), FILES, { failDownload: [path] }));
    expect(JSON.parse(text("manifiesto.json")).documentos.no_incluidos).toEqual([{ id: "doc-A", reason: "no_disponible" }]);
    expect(JSON.parse(text("manifiesto.json")).avisos.length).toBe(1);
    expect(files.has("datos/facturas.csv")).toBe(true);
  });

  it("el tope de bytes de archivos se respeta y lo omitido se declara", async () => {
    const { text, files } = await build(fakeSource(world(), FILES), { maxFileBytes: 2, maxFiles: 10 });
    expect([...files.keys()].some((n) => n.startsWith("documentos/"))).toBe(false);
    expect(JSON.parse(text("manifiesto.json")).documentos.no_incluidos).toEqual([{ id: "doc-A", reason: "limite_de_tamano" }]);
  });

  it("sin datos, el ZIP sigue siendo válido (secciones vacías)", async () => {
    const empty = { profiles: [{ id: A }] };
    const { files, text } = await build(fakeSource(empty, {}));
    expect(JSON.parse(text("datos/facturas.json"))).toEqual([]);
    expect(files.has("datos/facturas.csv")).toBe(true);
  });

  it("si la fuente falla, el flujo se corta con error (no se entrega un ZIP a medias como correcto)", async () => {
    const bad: ExportSource = { select: async () => { throw new Error("export:invoices"); }, download: async () => null };
    await expect(collect(zipStream(exportEntries(bad, subject, NOW), NOW))).rejects.toThrow("export:invoices");
  });
});
