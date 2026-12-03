/**
 * Solicitud del servicio «Con asesor»: validación compartida (src/lib/advisory-request.ts), alta con límites y correos
 * (src/server/advisory/submit.ts, con dobles) y plantillas de correo (src/server/email/advisory-emails.ts).
 */
import { describe, expect, it, vi } from "vitest";
import { ADMIN_NAV } from "@/components/admin/nav";
import { isPrivateAreaPath, isStrictCspPath } from "@/lib/security/csp";
import { getPlan } from "@/content/pricing";
import { ACTIVE_SERVICES, SERVICES } from "@/content/services";
import { ADVISORY_CONSENT_VERSION, EMPTY_DRAFT, parseAdvisory, serviceOptions, tierOptions, validateAdvisory, type AdvisoryDraft } from "@/lib/advisory-request";
import { GLOBAL_PER_DAY, INTERNAL_RECIPIENT, PER_EMAIL_PER_DAY, PER_IP_PER_HOUR, submitAdvisoryRequest, SUBMIT_MESSAGES, type AdvisoryStore, type CreateOutcome } from "@/server/advisory/submit";
import { renderAdvisoryAckEmail, renderAdvisoryInternalEmail, SAMPLE_ADVISORY_REQUEST } from "@/server/email/advisory-emails";
import type { OutgoingEmail, SendResult } from "@/server/email/resend";

const good: AdvisoryDraft = {
  tier: "completo",
  service: "trimestrales",
  name: "  Ana   Pérez ",
  email: "Ana@Example.test ",
  phone: "",
  taxId: "",
  message: "Quiero que me llevéis los trimestrales desde enero.",
  consent: true,
};

describe("validación del formulario", () => {
  it("un formulario completo es válido", () => {
    expect(validateAdvisory(good)).toEqual({});
  });
  it("vacío: pide nivel, servicio, nombre, correo, mensaje y consentimiento (teléfono y NIF son opcionales)", () => {
    expect(Object.keys(validateAdvisory(EMPTY_DRAFT)).sort()).toEqual(["consent", "email", "message", "name", "service", "tier"]);
  });
  it("sin consentimiento no se envía, y el texto nombra a Praetoria Abogados", () => {
    const e = validateAdvisory({ ...good, consent: false });
    expect(e.consent).toMatch(/Praetoria Abogados/);
  });
  it("NIF opcional pero, si se da, con su control correcto", () => {
    expect(validateAdvisory({ ...good, taxId: "12345678Z" }).taxId).toBeUndefined();
    expect(validateAdvisory({ ...good, taxId: "12345678A" }).taxId).toMatch(/NIF/);
  });
  it("teléfono opcional con formato razonable", () => {
    expect(validateAdvisory({ ...good, phone: "+34 600 00 00 00" }).phone).toBeUndefined();
    expect(validateAdvisory({ ...good, phone: "llámame" }).phone).toBeDefined();
  });
  it("límites de longitud del mensaje", () => {
    expect(validateAdvisory({ ...good, message: "corto" }).message).toBeDefined();
    expect(validateAdvisory({ ...good, message: "a".repeat(2001) }).message).toMatch(/2000|2\.000/);
  });
  it("solo niveles de pricing.ts (más «sin decidir») y solo servicios activos", () => {
    const tiers = tierOptions().map((t) => t.value);
    expect(tiers).toEqual([...(getPlan("profesional").tiers ?? []).map((t) => t.id), "sin_decidir"]);
    expect(serviceOptions().map((s) => s.value)).toEqual(["plan", ...ACTIVE_SERVICES().map((s) => s.id)]);
    expect(validateAdvisory({ ...good, tier: "premium" }).tier).toBeDefined();
    expect(validateAdvisory({ ...good, service: "oss-ioss" }).service).toBeDefined();
  });
  it("normaliza lo que se guarda: correo en minúsculas, nombre en una línea, NIF normalizado y plan sin servicio", () => {
    const r = parseAdvisory({ ...good, service: "plan", taxId: "12.345.678-z", name: "Ana Pérez" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ email: "ana@example.test", name: "Ana Pérez", taxId: "12345678Z", serviceId: null, phone: null });
  });
  it("el consentimiento tiene que ser un true real (no «on» ni «true»)", () => {
    expect(parseAdvisory({ ...good, consent: "true" }).ok).toBe(false);
    expect(ADVISORY_CONSENT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("catálogo de servicios activos (encargo del titular, 2026-12-03)", () => {
  it("todos los servicios del catálogo están activos, con hoja de encargo y sin precio inventado", () => {
    for (const id of ["alta-autonomo", "baja-autonomo", "trimestrales", "renta", "requerimiento", "recursos-sanciones", "planificacion", "constitucion-sl"]) {
      const s = SERVICES.find((x) => x.id === id)!;
      expect(s.active, id).toBe(true);
      expect(s.requiresEngagementLetter, id).toBe(true);
      expect(s.price, id).toBeNull();
    }
  });
  it("presentación ante la AEAT «con tu autorización (apoderamiento o colaboración social)» sin afirmar que seamos colaboradores sociales", () => {
    const text = JSON.stringify(SERVICES);
    expect(text).toContain("con tu autorización (apoderamiento o colaboración social)");
    expect(text.toLowerCase()).not.toMatch(/somos colaborador|colaborador social de la aeat|despacho colaborador/);
  });
  it("RETA: con autorización del cliente o con su certificado, sin afirmar autorización RED", () => {
    const alta = SERVICES.find((s) => s.id === "alta-autonomo")!;
    expect(alta.note).toContain("con tu autorización o con tu certificado digital");
    expect(JSON.stringify(SERVICES)).not.toMatch(/\bRED\b|Sistema RED/);
  });
});

function fakes(outcome: CreateOutcome | Error = { outcome: "created", id: "11111111-1111-4111-8111-111111111111", createdAt: new Date("2026-12-03T10:00:00Z") }, sendResult: SendResult | Error = { status: "sent", id: "re_1" }) {
  const created: unknown[] = [];
  const marked: string[] = [];
  const sent: OutgoingEmail[] = [];
  const store: AdvisoryStore = {
    async create(input, version) {
      created.push({ input, version });
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
    async markEmailed(_id, which) {
      marked.push(which);
    },
  };
  const send = vi.fn(async (m: OutgoingEmail) => {
    sent.push(m);
    if (sendResult instanceof Error) throw sendResult;
    return sendResult;
  });
  const logs: Array<[string, Record<string, unknown>]> = [];
  return { store, send, created, marked, sent, logs, log: (e: string, d: Record<string, unknown>) => logs.push([e, d]) };
}

describe("alta de la solicitud", () => {
  it("límites: 5 por IP y hora, 3 por correo y día, 200 en total al día", () => {
    expect([PER_IP_PER_HOUR, PER_EMAIL_PER_DAY, GLOBAL_PER_DAY]).toEqual([5, 3, 200]);
  });

  it("guarda con la versión del consentimiento y envía el aviso interno a comercial@ y el acuse al cliente", async () => {
    const f = fakes();
    const r = await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, good);
    expect(r).toEqual({ ok: true });
    expect(f.created).toHaveLength(1);
    expect((f.created[0] as { version: string }).version).toBe(ADVISORY_CONSENT_VERSION);
    expect(INTERNAL_RECIPIENT).toBe("comercial@asesoriafiscaldigital.es");
    expect(f.sent.map((m) => m.to)).toEqual(["comercial@asesoriafiscaldigital.es", "ana@example.test"]);
    expect(f.sent.map((m) => m.kind)).toEqual(["advisory_internal", "advisory_ack"]);
    expect(new Set(f.sent.map((m) => m.idempotencyKey)).size).toBe(2);
    expect(f.marked).toEqual(["notified_at", "acknowledged_at"]);
    // El registro no lleva datos personales.
    expect(JSON.stringify(f.logs)).not.toMatch(/ana@example|Pérez/);
  });

  it("sin clave de Resend la solicitud se guarda igual y no se marca como avisada", async () => {
    const f = fakes(undefined, { status: "disabled" });
    expect(await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, good)).toEqual({ ok: true });
    expect(f.created).toHaveLength(1);
    expect(f.marked).toEqual([]);
  });

  it("un fallo del correo no anula la solicitud guardada", async () => {
    const f = fakes(undefined, new Error("boom"));
    expect(await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, good)).toEqual({ ok: true });
    expect(f.logs.some(([e]) => e === "advisory_request_error")).toBe(true);
  });

  it("los correos pueden ir después de responder (after)", async () => {
    const f = fakes();
    const tasks: Array<() => Promise<void>> = [];
    await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log, defer: (t) => tasks.push(t) }, good);
    expect(f.send).not.toHaveBeenCalled();
    await tasks[0]();
    expect(f.send).toHaveBeenCalledTimes(2);
  });

  it("datos no válidos: errores por campo y nada se guarda", async () => {
    const f = fakes();
    const r = await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, { ...good, consent: false });
    expect(r).toMatchObject({ ok: false, reason: "invalid" });
    expect(f.created).toHaveLength(0);
  });

  it("límite por IP: no se guarda", async () => {
    const f = fakes();
    const r = await submitAdvisoryRequest({ store: f.store, allowIp: () => false, send: f.send, log: f.log }, good);
    expect(r).toEqual({ ok: false, reason: "rate_limited", message: SUBMIT_MESSAGES.rate_limited });
    expect(f.created).toHaveLength(0);
  });

  it("límite por correo (en SQL): se responde «demasiadas» y no se envía ningún correo", async () => {
    const f = fakes({ outcome: "limited_email" });
    const r = await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, good);
    expect(r).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(f.send).not.toHaveBeenCalled();
  });

  it("sin base de datos: «no disponible» con el correo de contacto", async () => {
    const f = fakes();
    const r = await submitAdvisoryRequest({ store: null, allowIp: () => true, send: f.send, log: f.log }, good);
    expect(r).toMatchObject({ ok: false, reason: "unavailable" });
    expect(SUBMIT_MESSAGES.unavailable).toContain("comercial@asesoriafiscaldigital.es");
  });

  it("error al guardar: mensaje genérico, sin detalles", async () => {
    const f = fakes(new Error("db down"));
    expect(await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, good)).toEqual({ ok: false, reason: "error", message: SUBMIT_MESSAGES.error });
  });

  it("campo trampa relleno: responde ok pero no guarda ni envía", async () => {
    const f = fakes();
    expect(await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, { ...good, website: "http://spam.example" })).toEqual({ ok: true });
    expect(f.created).toHaveLength(0);
    expect(f.send).not.toHaveBeenCalled();
  });
});

describe("correos de la solicitud", () => {
  const at = new Date("2026-12-03T17:42:00Z");
  it("el aviso interno lleva los datos, escapa el texto del cliente y no lleva el NIF en el asunto", () => {
    const m = renderAdvisoryInternalEmail({ id: "abc", at, request: { ...SAMPLE_ADVISORY_REQUEST, message: "<script>alert(1)</script> quiero ayuda" } });
    expect(m.html).not.toContain("<script>alert(1)</script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.text).toContain("maria@example.test");
    expect(m.subject).not.toContain("12345678Z");
    expect(m.subject).toContain("Declaraciones trimestrales");
    expect(m.html).toContain("/admin/solicitudes/abc/");
  });
  it("el acuse dice quién presta el servicio, el plazo de respuesta y que no se ha cobrado nada", () => {
    const m = renderAdvisoryAckEmail({ at, request: SAMPLE_ADVISORY_REQUEST });
    expect(m.text).toContain("Praetoria Abogados");
    expect(m.text).toContain("abogado colegiado n.º 13.981");
    expect(m.text).toContain("24 horas laborables");
    expect(m.text).toContain("No te hemos cobrado nada");
    expect(m.text).toContain("/con-asesor/hoja-de-encargo/");
  });
});

describe("rutas", () => {
  it("/con-asesor/ (formulario con datos personales) y su hoja de encargo llevan la CSP estricta", () => {
    for (const p of ["/con-asesor/", "/con-asesor", "/con-asesor/hoja-de-encargo/", "/%63on-asesor/"]) expect(isStrictCspPath(p), p).toBe(true);
    expect(isStrictCspPath("/con-asesores-falsos/")).toBe(false);
    expect(isPrivateAreaPath("/con-asesor/")).toBe(false);
  });
  it("el backoffice tiene la sección «Solicitudes Con asesor»", () => {
    expect(ADMIN_NAV.flatMap((g) => g.items).some((i) => i.href === "/admin/solicitudes/")).toBe(true);
  });
});
