import { describe, expect, it } from "vitest";
import { ADMIN_NAV, isNavActive } from "@/components/admin/nav";
import { catalog, type CatalogEntry } from "@/content/catalog";
import { PLANS } from "@/content/pricing";
import { sanitizeAuditMeta } from "@/server/admin/audit-meta";
import { contentInventory, parseKind, seoFlags } from "@/server/admin/content-inventory";
import { fmtDate, fmtDateTime } from "@/server/admin/format";
import { encodeCursor, estimateMrr, isUuid, listHref, parseCursor, parsePlan, parseSearch, parseStatus } from "@/server/admin/query";
import { systemInfo } from "@/server/admin/system";
import { usersCsv } from "@/server/admin/users-csv";
import { CSV_BOM } from "@/lib/csv";

const UUID = "11111111-1111-4111-8111-111111111111";

describe("parámetros de la URL", () => {
  it("parseSearch recorta y limita", () => {
    expect(parseSearch("  ana  ")).toBe("ana");
    expect(parseSearch(undefined)).toBe("");
    expect(parseSearch(["x", "y"])).toBe("x");
    expect(parseSearch("a".repeat(500))).toHaveLength(100);
  });
  it("parsePlan y parseStatus solo aceptan valores conocidos", () => {
    expect(parsePlan("digital")).toBe("digital");
    expect(parsePlan("oro")).toBeNull();
    expect(parsePlan("digital' or 1=1")).toBeNull();
    expect(parseStatus("past_due")).toBe("past_due");
    expect(parseStatus("x")).toBeNull();
  });
  it("isUuid", () => {
    expect(isUuid(UUID)).toBe(true);
    expect(isUuid("../etc/passwd")).toBe(false);
    expect(isUuid(`${UUID}x`)).toBe(false);
  });
});

describe("cursor de paginación por clave", () => {
  it("ida y vuelta conservando los microsegundos", () => {
    const c = { ts: "2026-11-10T10:00:00.123456+00:00", id: UUID };
    expect(parseCursor(encodeCursor(c))).toEqual(c);
    expect(parseCursor("2026-11-10T10:00:00Z|" + UUID)?.ts).toBe("2026-11-10T10:00:00Z");
  });
  it("rechaza lo que no tiene la forma exacta (nada llega a la base sin validar)", () => {
    for (const bad of ["", "x", `2026-11-10|${UUID}`, "2026-11-10T10:00:00Z|no-uuid", `2026-11-10T10:00:00Z|${UUID}|extra`, `2026-11-10T10:00:00Z); drop table x;--|${UUID}`]) {
      expect(parseCursor(bad), bad).toBeNull();
    }
    expect(parseCursor(undefined)).toBeNull();
  });
  it("listHref omite vacíos y codifica el cursor (el «+» no se pierde)", () => {
    expect(listHref("/admin/usuarios/", { q: null, plan: "pro" })).toBe("/admin/usuarios/?plan=pro");
    expect(listHref("/admin/usuarios/", {})).toBe("/admin/usuarios/");
    const href = listHref("/admin/usuarios/", { after: encodeCursor({ ts: "2026-11-10T10:00:00.1+00:00", id: UUID }) });
    expect(href).toContain("%2B");
    expect(parseCursor(new URL(href, "http://x").searchParams.get("after") ?? undefined)).not.toBeNull();
  });
});

describe("estimateMrr", () => {
  it("suma solo las activas de pago al precio mensual del catálogo", () => {
    const digital = PLANS.find((p) => p.id === "digital")!.monthly;
    const pro = PLANS.find((p) => p.id === "pro")!.monthly;
    const r = estimateMrr([
      { plan: "digital", status: "active", n: 3 },
      { plan: "digital", status: "canceled", n: 5 },
      { plan: "pro", status: "active", n: 1 },
      { plan: "pro", status: "trialing", n: 2 },
      { plan: "pro", status: "past_due", n: 2 },
      { plan: "free", status: "active", n: 9 },
    ]);
    expect(r.mrr).toBeCloseTo(3 * digital + pro, 2);
    expect(r.byPlan.find((p) => p.plan === "digital")?.n).toBe(3);
  });
  it("sin suscripciones, 0", () => {
    expect(estimateMrr([]).mrr).toBe(0);
  });
});

describe("menú", () => {
  const hrefs = ADMIN_NAV.flatMap((g) => g.items.map((i) => i.href));
  it("todas las entradas son rutas de /admin/ con barra final y sin repetir", () => {
    for (const h of hrefs) expect(h).toMatch(/^\/admin\/([a-z-]+\/)?$/);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
  it("«Resumen» solo con coincidencia exacta; el resto, también en subpáginas", () => {
    expect(isNavActive("/admin", "/admin/")).toBe(true);
    expect(isNavActive("/admin/usuarios/", "/admin/")).toBe(false);
    expect(isNavActive("/admin/usuarios/abc/", "/admin/usuarios/")).toBe(true);
    expect(isNavActive("/admin/usuarios", "/admin/usuarios/")).toBe(true);
    expect(isNavActive("/admin/suscripciones/", "/admin/usuarios/")).toBe(false);
  });
});

describe("inventario de contenido", () => {
  it("coincide con el catálogo que alimenta el sitemap y no tiene rutas repetidas", () => {
    const inv = contentInventory();
    expect(inv.total).toBe(catalog().length);
    expect(inv.sitemapEntries).toBe(catalog().length);
    expect(inv.duplicatePaths).toEqual([]);
    expect(inv.byKind.reduce((a, k) => a + k.count, 0)).toBe(inv.total);
  });
  it("filtra por tipo y detecta rutas repetidas", () => {
    const e = (path: string, kind: CatalogEntry["kind"]): CatalogEntry => ({ path, title: "t", description: "d", kind, updatedAt: "2026-01-01" });
    const inv = contentInventory([e("/a/", "guia"), e("/a/", "guia"), e("/b/", "modelo")], "guia");
    expect(inv.entries.map((x) => x.path)).toEqual(["/a/", "/a/"]);
    expect(inv.duplicatePaths).toEqual(["/a/"]);
    expect(inv.total).toBe(3);
  });
  it("parseKind y seoFlags", () => {
    expect(parseKind("guia")).toBe("guia");
    expect(parseKind("x")).toBeNull();
    expect(seoFlags({ title: "a".repeat(61), description: "d".repeat(100) })).toMatchObject({ title: true, description: false });
    expect(seoFlags({ title: "ok", description: "corta" }).description).toBe(true);
  });
});

describe("auditoría", () => {
  it("sanitizeAuditMeta descarta claves raras, recorta y no admite objetos", () => {
    const m = sanitizeAuditMeta({ q_len: 5, plan: null, "mala clave": "x", ok: true, largo: "z".repeat(500), undef: undefined });
    expect(m).toEqual({ q_len: 5, plan: null, ok: true, largo: "z".repeat(80) });
    expect(sanitizeAuditMeta(undefined)).toEqual({});
  });
});

describe("formato de fechas (Madrid)", () => {
  it("convierte UTC a hora de Madrid", () => {
    expect(fmtDateTime("2026-11-30T10:05:00Z")).toBe("30/11/2026 11:05");
    expect(fmtDateTime("2026-07-01T10:05:00Z")).toBe("01/07/2026 12:05");
    expect(fmtDate("2026-11-30T23:30:00Z")).toBe("01/12/2026");
  });
  it("valores vacíos o inválidos", () => {
    expect(fmtDateTime(null)).toBe("—");
    expect(fmtDateTime("no es fecha")).toBe("—");
  });
});

describe("CSV de usuarios", () => {
  it("lleva BOM, cabecera y neutraliza fórmulas en el nombre o el correo", () => {
    const csv = usersCsv([{ id: UUID, email: "a@b.es", full_name: "=HYPERLINK(\"x\")", created_at: "2026-11-10T10:00:00+00:00", last_sign_in_at: null, plan: "digital", status: "active", invoices: 3 }]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toContain("Correo");
    expect(lines[1]).toContain("'=HYPERLINK");
    expect(lines[1]).toContain("Digital;Activa;3");
  });
  it("sin datos fiscales en las columnas", () => {
    const csv = usersCsv([]);
    expect(csv).not.toMatch(/NIF|tax_id|total_cents/i);
  });
});

describe("estado del sistema", () => {
  it("indica si las variables existen pero nunca su valor", () => {
    const secrets = {
      SUPABASE_SERVICE_ROLE_KEY: "FALSO-servicio-1234",
      STRIPE_SECRET_KEY: "FALSO-stripe-clave-5678",
      STRIPE_WEBHOOK_SECRET: "FALSO-webhook-9999",
      NEXT_PUBLIC_SUPABASE_URL: "https://proyecto-secreto.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-SECRETA",
      ADMIN_EMAILS: "jefe@empresa-secreta.es",
      BILLING_ENABLED: "true",
    } as unknown as NodeJS.ProcessEnv;
    const info = systemInfo(secrets);
    const dump = JSON.stringify(info);
    for (const [k, v] of Object.entries(secrets)) if (k !== "BILLING_ENABLED") expect(dump).not.toContain(String(v));
    expect(info.flags.find((f) => f.name === "SUPABASE_SERVICE_ROLE_KEY")?.set).toBe(true);
    expect(info.flags.every((f) => typeof f.set === "boolean")).toBe(true);
    expect(info.supabaseConfigured).toBe(true);
    expect(info.billingEnabled).toBe(true);
    expect(info.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(info.params.length).toBeGreaterThan(0);
  });
  it("sin variables, todo «no definida»", () => {
    const info = systemInfo({} as NodeJS.ProcessEnv);
    expect(info.flags.filter((f) => f.set)).toEqual([]);
    expect(info.supabaseConfigured).toBe(false);
    expect(info.billingEnabled).toBe(false);
  });
});
