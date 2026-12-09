/**
 * Solicitud del servicio «Con asesor»: validación compartida (src/lib/advisory-request.ts), alta con límites y correos
 * (src/server/advisory/submit.ts, con dobles) y plantillas de correo (src/server/email/advisory-emails.ts).
 */
import { describe, expect, it, vi } from "vitest";
import { ADMIN_NAV } from "@/components/admin/nav";
import { isPrivateAreaPath, isStrictCspPath } from "@/lib/security/csp";
import { getPlan } from "@/content/pricing";
import { ACTIVE_SERVICES, SERVICES } from "@/content/services";
import { ADVISORY_CONSENT_VERSION, EMPTY_DRAFT, emailKey, parseAdvisory, REQUEST_STATUSES, serviceOptions, tierOptions, validateAdvisory, type AdvisoryDraft } from "@/lib/advisory-request";
import { ACK_GLOBAL_PER_DAY, ACK_PER_EMAIL_PER_DAY, emailKeyHash, INTERNAL_RECIPIENT, PER_EMAIL_PER_DAY, PER_IP_PER_HOUR, submitAdvisoryRequest, SUBMIT_MESSAGES, type AdvisoryStore, type CreateOutcome } from "@/server/advisory/submit";
import * as submitModule from "@/server/advisory/submit";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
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
  it("el correo se valida como en el envío (isValidAddress): sin comillas, comas ni saltos", () => {
    for (const bad of ['ana"x@example.test', "ana,x@example.test", "ana@example", "ana@-example.test"]) expect(validateAdvisory({ ...good, email: bad }).email, bad).toBeDefined();
    expect(parseAdvisory({ ...good, email: "ana\n@example.test" }).ok).toBe(false);
  });
  it("clave del correo para los límites: sin +alias y, en Gmail, sin puntos", () => {
    expect(emailKey("Ana.Perez+promo@GoogleMail.com")).toBe("anaperez@gmail.com");
    expect(emailKey("a.n.a@gmail.com")).toBe("ana@gmail.com");
    expect(emailKey("ana.perez+x@example.test")).toBe("ana.perez@example.test");
    expect(emailKeyHash("Ana.Perez+promo@gmail.com")).toBe(emailKeyHash("anaperez@gmail.com"));
    expect(emailKeyHash("ana@example.test")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("estados del backoffice, con «cerrada» para el encargo terminado", () => {
    expect(REQUEST_STATUSES).toEqual(["nueva", "contactada", "encargo_enviado", "activa", "cerrada", "descartada"]);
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
  it("presentación ante la AEAT «con tu autorización (apoderamiento ante la AEAT)»", () => {
    expect(JSON.stringify(SERVICES)).toContain("con tu autorización (apoderamiento ante la AEAT)");
  });
  it("RETA: solo «con tu autorización», sin certificado del cliente ni autorización RED", () => {
    const alta = SERVICES.find((s) => s.id === "alta-autonomo")!;
    expect(alta.note).toContain("(RETA) se hace con tu autorización.");
    expect(JSON.stringify(SERVICES)).not.toMatch(/\bRED\b|Sistema RED|con tu certificado digital/);
  });
  it("ningún texto público del servicio afirma «colaboración social» ni «colaborador social» (habilitación no acreditada)", () => {
    const root = path.resolve(import.meta.dirname, "../..");
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : [path.join(d, n)]));
    const files = [
      ...walk(path.join(root, "src/app/(public)/con-asesor")),
      ...walk(path.join(root, "src/app/(public)/legal")),
      ...walk(path.join(root, "src/app/(public)/servicios")),
      ...walk(path.join(root, "src/app/(public)/precios")),
      ...walk(path.join(root, "src/components/advisory")),
      ...["src/content/services.ts", "src/content/provider.ts", "src/content/pricing.ts", "src/content/plan-matrix.ts", "src/app/(public)/page.tsx", "src/app/app/plan/page.tsx", "src/components/content/GuidePage.tsx", "src/components/content/ProfessionalProvider.tsx", "src/lib/advisory-request.ts", "src/server/email/advisory-emails.ts", "src/server/agent-markdown.ts"].map((f) => path.join(root, f)),
    ];
    const hits = files.filter((f) => /colaboraci[oó]n social|colaborador(es)? social/i.test(readFileSync(f, "utf8"))).map((f) => path.relative(root, f));
    expect(hits).toEqual([]);
  });
});

function fakes(outcome: CreateOutcome | Error = { outcome: "created", id: "11111111-1111-4111-8111-111111111111", createdAt: new Date("2026-12-03T10:00:00Z") }, sendResult: SendResult | Error = { status: "sent", id: "re_1" }, ackAllowed = true) {
  const created: unknown[] = [];
  const ackClaims: string[] = [];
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
    async claimAck(_id, key) {
      ackClaims.push(key);
      return ackAllowed;
    },
  };
  const send = vi.fn(async (m: OutgoingEmail) => {
    sent.push(m);
    if (sendResult instanceof Error) throw sendResult;
    return sendResult;
  });
  const logs: Array<[string, Record<string, unknown>]> = [];
  return { store, send, created, marked, sent, logs, ackClaims, log: (e: string, d: Record<string, unknown>) => logs.push([e, d]) };
}

describe("alta de la solicitud", () => {
  it("límites: 5 por IP y hora y 3 por correo y día para guardar; acuses: 1 por correo y día y 50 al día; sin tope global de guardado", () => {
    expect([PER_IP_PER_HOUR, PER_EMAIL_PER_DAY, ACK_PER_EMAIL_PER_DAY, ACK_GLOBAL_PER_DAY]).toEqual([5, 3, 1, 50]);
    expect("GLOBAL_PER_DAY" in submitModule).toBe(false);
  });

  it("aviso interno con cupo: por encima, la solicitud se guarda y se acusa, pero sin correo a comercial@", async () => {
    const f = fakes();
    const r = await submitAdvisoryRequest({ store: f.store, allowIp: () => true, allowInternalNotice: () => false, send: f.send, log: f.log }, good);
    expect(r).toEqual({ ok: true });
    expect(f.created).toHaveLength(1);
    expect(f.sent.map((m) => m.kind)).toEqual(["advisory_ack"]);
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

  it("la clave que se guarda para los límites es una huella del correo normalizado, no el correo", async () => {
    const f = fakes();
    await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, { ...good, email: "Ana.Perez+x@gmail.com" });
    expect((f.created[0] as { input: { emailKey: string } }).input.emailKey).toBe(emailKeyHash("anaperez@gmail.com"));
    expect(f.ackClaims).toEqual([emailKeyHash("anaperez@gmail.com")]);
  });

  it("cupo de acuses agotado: la solicitud se guarda y se avisa al equipo, pero no se envía acuse al tercero", async () => {
    const f = fakes(undefined, undefined, false);
    expect(await submitAdvisoryRequest({ store: f.store, allowIp: () => true, send: f.send, log: f.log }, good)).toEqual({ ok: true });
    expect(f.created).toHaveLength(1);
    expect(f.sent.map((m) => m.kind)).toEqual(["advisory_internal"]);
    expect(f.marked).toEqual(["notified_at"]);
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
  it("el aviso interno solo lleva la referencia y el enlace al backoffice: ni NIF, ni mensaje, ni nombre, ni correo", () => {
    const m = renderAdvisoryInternalEmail({ id: "abc", at });
    for (const part of [m.subject, m.html, m.text]) {
      for (const leak of ["12345678Z", "diseñadora", "María José", "maria@example.test", "600 000 000"]) expect(part).not.toContain(leak);
    }
    expect(m.text).toContain("abc");
    expect(m.html).toContain("/admin/solicitudes/abc/");
  });
  it("el acuse no repite nada de lo que escribió el usuario (ni nombre ni mensaje): saludo genérico", () => {
    const m = renderAdvisoryAckEmail({ at, request: { ...SAMPLE_ADVISORY_REQUEST, name: "Visita http://spam.example ya", message: "Compra en http://spam.example" } });
    for (const part of [m.subject, m.html, m.text]) expect(part).not.toContain("spam.example");
    expect(m.text).not.toContain("María José");
    expect(m.text).toContain("Hola:");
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

describe("formulario rápido de la portada", () => {
  it("lo que envía (nivel «sin_decidir», sin NIF ni teléfono) pasa la validación del servidor", () => {
    const r = parseAdvisory({ ...EMPTY_DRAFT, tier: "sin_decidir", service: "plan", name: "Ana Pérez", email: "ana@ejemplo.es", phone: "", taxId: "", message: "Quiero que me llevéis los trimestrales", consent: true, website: "" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toMatchObject({ tier: "sin_decidir", serviceId: null, phone: null, taxId: null });
  });

  it("sin elegir servicio no pasa: el desplegable empieza vacío para que sea una elección real", () => {
    expect(validateAdvisory({ ...EMPTY_DRAFT, tier: "sin_decidir", service: "", name: "Ana", email: "ana@ejemplo.es", message: "Quiero que me llevéis los trimestrales", consent: true }).service).toBeTruthy();
  });

  it("los dos formularios comparten el texto de privacidad y consentimiento (misma ADVISORY_CONSENT_VERSION)", () => {
    for (const f of ["src/components/advisory/AdvisoryRequestForm.tsx", "src/components/advisory/QuickAdvisoryForm.tsx"]) {
      const src = readFileSync(path.join(process.cwd(), f), "utf8");
      expect(src).toContain("<AdvisoryPrivacyText />");
      expect(src).toContain("label={ADVISORY_CONSENT_LABEL}");
    }
  });
});
