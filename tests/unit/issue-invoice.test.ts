import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatInvoiceNumber, isDefinitiveRegistrationError, makeIssueInvoiceInput, verifactuErrorMessage } from "@/lib/issue-invoice";
import { lineBaseCents } from "@/lib/invoice-row";

/**
 * Emisión con VERI*FACTU (/app/facturas/emitir/): validación de la entrada, textos de error y orden de la acción. Nada se crea si
 * algo bloquea; la factura la crea issue_invoice (una transacción); si el registro lanza o falla de forma pasajera, la factura
 * queda pendiente de registro (sin anular); si falla de forma definitiva, se anula comprobando que la anulación se ha hecho.
 */

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INV = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const TOKEN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const st = {
  cert: "valid" as "none" | "valid" | "expired" | "mismatch",
  profile: { tax_id: "89890001K", full_name: "Ana Pérez", vat_regime: "general" } as { tax_id: string | null; full_name: string | null; vat_regime: string } | null,
  rpcCalls: [] as Record<string, unknown>[],
  rpcError: null as { message: string } | null,
  updates: [] as Record<string, unknown>[],
  voidRows: 1,
  invoiceForRetry: { id: INV, number: "2026-0007", status: "confirmed", issue_request_id: TOKEN } as Record<string, unknown> | null,
  registerCalls: [] as Record<string, unknown>[],
  register: (): unknown => ({ ok: true, recordId: "r1", hash: "H", chainSeq: 1, alreadyDone: false }),
  void: (): unknown => ({ ok: true, recordId: "r2", hash: "H2", chainSeq: 2, alreadyDone: false }),
  voidCalls: [] as Record<string, unknown>[],
  redirects: [] as string[],
  sif: true,
};

function fakeSession() {
  const chain = (result: () => unknown) => {
    const c: Record<string, unknown> = {};
    for (const k of ["eq", "is"]) c[k] = () => c;
    c.select = () => Promise.resolve(result());
    c.maybeSingle = async () => ({ data: st.invoiceForRetry });
    return c;
  };
  return {
    rpc: async (name: string, args: Record<string, unknown>) => {
      expect(name).toBe("issue_invoice");
      st.rpcCalls.push(args);
      if (st.rpcError) return { data: null, error: st.rpcError };
      return { data: [{ invoice_id: INV, invoice_number: "2026-0007", created: true }], error: null };
    },
    from: (t: string) => {
      if (t === "profiles") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: st.profile }) }) }) };
      if (t === "invoices")
        return {
          update: (patch: Record<string, unknown>) => {
            st.updates.push(patch);
            return chain(() => ({ data: Array.from({ length: st.voidRows }, () => ({ id: INV })), error: null }));
          },
          select: () => chain(() => ({ data: null })),
        };
      throw new Error(`tabla inesperada ${t}`);
    },
  };
}

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    st.redirects.push(url);
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/server/session", () => ({ requireSessionUser: async () => ({ supabase: fakeSession(), user: { id: USER } }) }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({ service: true }) }));
vi.mock("@/server/billing/limits", () => ({ checkManualOperations: async () => ({ ok: true }), planLimitMessage: () => null }));
vi.mock("@/server/verifactu/certificate", () => ({ getCertificateStatus: async () => ({ state: st.cert }) }));
vi.mock("@/server/verifactu/config", () => ({
  sifFromEnv: () =>
    st.sif
      ? { NombreRazon: "Praetoria Tecnológica", NIF: "B12345674", NombreSistemaInformatico: "Prueba", IdSistemaInformatico: "AF", Version: "1.0", NumeroInstalacion: "1", TipoUsoPosibleSoloVerifactu: "S", TipoUsoPosibleMultiOT: "S", IndicadorMultiplesOT: "S" }
      : null,
  aeatEnvironmentFromEnv: () => "preproduction",
}));
vi.mock("@/server/verifactu/store", () => ({ supabaseVerifactuStore: () => ({}) }));
vi.mock("@/server/verifactu/register", () => ({
  registerIssuedInvoice: async (_s: unknown, input: Record<string, unknown>) => {
    st.registerCalls.push(input);
    return st.register();
  },
  voidRegisteredInvoice: async (_s: unknown, input: Record<string, unknown>) => {
    st.voidCalls.push(input);
    return st.void();
  },
}));

const { issueInvoice, retryRegistration, voidRegistered } = await import("@/app/app/facturas/verifactu-actions");

const form = (over: Record<string, string> = {}) => {
  const f = new FormData();
  const v: Record<string, string> = {
    request_id: TOKEN, series: "A", issue_date: "2026-12-01", issuer_address: "Calle Mayor 1, 46001 Valencia", counterparty_name: "Cliente, S.L.", counterparty_tax_id: "b12345674",
    counterparty_address: "Avenida del Puerto 2, 46021 Valencia", concept: "Diseño web", quantity: "2", unit_price: "500,00", vat_rate: "21", withholding_rate: "15", payment_status: "pending", ...over,
  };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return f;
};

beforeEach(() => {
  st.cert = "valid";
  st.profile = { tax_id: "89890001K", full_name: "Ana Pérez", vat_regime: "general" };
  st.rpcCalls = [];
  st.rpcError = null;
  st.updates = [];
  st.voidRows = 1;
  st.invoiceForRetry = { id: INV, number: "2026-0007", status: "confirmed", issue_request_id: TOKEN };
  st.registerCalls = [];
  st.voidCalls = [];
  st.redirects = [];
  st.sif = true;
  st.register = () => ({ ok: true, recordId: "r1", hash: "H", chainSeq: 1, alreadyDone: false });
  st.void = () => ({ ok: true, recordId: "r2", hash: "H2", chainSeq: 2, alreadyDone: false });
});

describe("entrada de la emisión", () => {
  const schema = makeIssueInvoiceInput("2026-12-03");
  const ok = {
    request_id: TOKEN, issue_date: "2026-12-01", issuer_address: "Calle 1", counterparty_name: "Cliente", counterparty_tax_id: "b12345674", counterparty_address: "Calle 2",
    concept: "x", quantity: "1", unit_price: "10", vat_rate: "21", withholding_rate: "0",
  };
  it("acepta una factura correcta, normaliza el NIF y deja los textos de una línea", () => {
    const r = schema.safeParse({ ...ok, counterparty_name: "  Cliente\n\nS.L.  " });
    expect(r.success && r.data.counterparty_tax_id).toBe("B12345674");
    expect(r.success && r.data.counterparty_name).toBe("Cliente S.L.");
    expect(r.success && r.data.series).toBeNull();
  });
  it("serie sin guiones ni caracteres que la AEAT no admite", () => {
    expect(schema.safeParse({ ...ok, series: "A-1" }).error?.issues[0].message).toContain("guiones");
    expect(schema.safeParse({ ...ok, series: "Ñ" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, series: "A<" }).success).toBe(false);
  });
  it("cliente con NIF válido y domicilio, emisor con domicilio, descripción y precio positivo obligatorios", () => {
    expect(schema.safeParse({ ...ok, counterparty_tax_id: "B12345675" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, counterparty_address: " " }).success).toBe(false);
    expect(schema.safeParse({ ...ok, issuer_address: "" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, concept: "" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, unit_price: "-10" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, counterparty_name: "x".repeat(121) }).success).toBe(false);
  });
  it("descripción: como mucho 500 caracteres y 8 líneas (cabe en el PDF)", () => {
    expect(schema.safeParse({ ...ok, concept: "a\n".repeat(8).trim() }).success).toBe(true);
    expect(schema.safeParse({ ...ok, concept: "a\n".repeat(9).trim() }).success).toBe(false);
    expect(schema.safeParse({ ...ok, concept: "a".repeat(501) }).success).toBe(false);
    // Las líneas vacías seguidas no cuentan.
    expect(schema.safeParse({ ...ok, concept: "a\n\n\n\n\n\n\n\n\n\nb" }).success).toBe(true);
  });
  it("cantidad positiva con tres decimales como mucho; base = cantidad × precio, exacta", () => {
    expect(schema.safeParse({ ...ok, quantity: "0" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, quantity: "1,0005" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, quantity: "2,5" }).success).toBe(true);
    expect(lineBaseCents(2.5, 333)).toBe(833); // 832,5 → 833 (half-away)
    expect(lineBaseCents(0.333, 100)).toBe(33);
    expect(lineBaseCents(3, 0.1 * 100 * 3)).toBe(90);
  });
  it("fechas: expedición entre el 28/10/2024 y hoy; operación no futura", () => {
    expect(schema.safeParse({ ...ok, issue_date: "2024-10-27" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, issue_date: "2026-12-04" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, operation_date: "2026-12-04" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, operation_date: "2026-11-20" }).success).toBe(true);
  });
  it("IVA 0 % exige exenta o no sujeta", () => {
    expect(schema.safeParse({ ...ok, vat_rate: "0" }).error?.issues[0].path).toEqual(["zero_rate"]);
    expect(schema.safeParse({ ...ok, vat_rate: "0", zero_rate: "E1" }).success).toBe(true);
  });
  it("número: año y correlativo con cuatro cifras", () => {
    expect(formatInvoiceNumber(2026, 7)).toBe("2026-0007");
    expect(formatInvoiceNumber(2026, 12345)).toBe("2026-12345");
  });
});

describe("textos de error", () => {
  it("dicen el motivo, nunca el código en bruto ni lo que no ha pasado", () => {
    expect(verifactuErrorMessage("issuer_unverified")).toContain("Sube tu certificado en Ajustes → Certificado y VeriFactu");
    expect(verifactuErrorMessage("number_not_unique")).not.toContain("anulada");
    expect(verifactuErrorMessage("invalid_record:invalid_series")).toContain("guiones");
    expect(verifactuErrorMessage("period_filed")).toContain("no se puede emitir");
    expect(verifactuErrorMessage("period_filed", undefined, "void")).toContain("no se puede anular");
    expect(verifactuErrorMessage("invalid_record:invalid_nif", "Destinatarios[0].NIF")).toBe("El NIF del cliente no es válido.");
    for (const c of ["algo_raro", "invalid_record:xyz", "chain_busy", "unavailable"]) expect(verifactuErrorMessage(c)).not.toContain("_");
  });
  it("clasifica los errores del registro", () => {
    for (const c of ["number_not_unique", "invalid_record:invalid_nif", "issuer_taken"]) expect(isDefinitiveRegistrationError(c)).toBe(true);
    for (const c of ["chain_busy", "clock_behind", "store_rejected", "issuer_unverified", "sif_not_configured", "unavailable", "issuer_name_missing"]) expect(isDefinitiveRegistrationError(c)).toBe(false);
  });
});

describe("acción de emitir", () => {
  it("sin certificado válido no llama a issue_invoice y dice que no se ha creado nada", async () => {
    for (const cert of ["none", "expired", "mismatch"] as const) {
      st.cert = cert;
      const r = await issueInvoice({ ok: false }, form());
      expect(r.message).toContain("Certificado y VeriFactu");
      expect(r.message).toContain("No se ha creado ninguna factura.");
    }
    expect(st.rpcCalls).toEqual([]);
  });

  it("sin sistema configurado, sin NIF, sin nombre o con criterio de caja: tampoco", async () => {
    st.sif = false;
    expect((await issueInvoice({ ok: false }, form())).code).toBe("sif_not_configured");
    st.sif = true;
    st.profile = { tax_id: null, full_name: "Ana", vat_regime: "general" };
    expect((await issueInvoice({ ok: false }, form())).code).toBe("issuer_tax_id_missing");
    st.profile = { tax_id: "89890001K", full_name: " ", vat_regime: "general" };
    expect((await issueInvoice({ ok: false }, form())).code).toBe("issuer_name_missing");
    st.profile = { tax_id: "89890001K", full_name: "Ana", vat_regime: "criterio_caja" };
    const r = await issueInvoice({ ok: false }, form());
    expect(r.code).toBe("cash_basis_unsupported");
    expect(r.message).toContain("criterio de caja");
    expect(st.rpcCalls).toEqual([]);
  });

  it("errores de campo antes de nada (serie con guion)", async () => {
    const r = await issueInvoice({ ok: false }, form({ series: "A-B" }));
    expect(r.errors?.series).toContain("guiones");
    expect(st.rpcCalls).toEqual([]);
  });

  it("la prueba en seco del núcleo para lo que la AEAT rechazaría (NIF del emisor sin control)", async () => {
    st.profile = { tax_id: "89890001A", full_name: "Ana", vat_regime: "general" };
    const r = await issueInvoice({ ok: false }, form());
    expect(r.code).toBe("invalid_record:invalid_nif");
    expect(st.rpcCalls).toEqual([]);
  });

  it("emite: issue_invoice con el token, los domicilios y los importes de invoice-row; registra y redirige", async () => {
    await expect(issueInvoice({ ok: false }, form({ operation_date: "2026-11-20" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(st.rpcCalls[0]).toMatchObject({
      p_request_id: TOKEN, p_series: "A", p_issue_date: "2026-12-01", p_operation_date: "2026-11-20", p_issuer_address: "Calle Mayor 1, 46001 Valencia",
      p_counterparty_tax_id: "B12345674", p_counterparty_address: "Avenida del Puerto 2, 46021 Valencia", p_quantity: 2, p_unit_price_cents: 50_000,
      p_base_cents: 100_000, p_vat_cents: 21_000, p_withholding_cents: 15_000, p_total_cents: 106_000, p_vat_zero_reason: null, p_payment_status: "pending",
    });
    expect(st.registerCalls[0]).toEqual({ ownerId: USER, invoiceId: INV, tipoFactura: "F1" });
    expect(st.redirects).toEqual([`/app/facturas/${INV}/?aviso=emitida`]);
  });

  it("fecha de la operación igual a la de expedición: no se envía", async () => {
    await expect(issueInvoice({ ok: false }, form({ operation_date: "2026-12-01" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(st.rpcCalls[0].p_operation_date).toBeNull();
  });

  it("si issue_invoice rechaza (trimestre presentado), el motivo y que no se ha creado nada", async () => {
    st.rpcError = { message: "period_filed" };
    const r = await issueInvoice({ ok: false }, form());
    expect(r.message).toBe(`${verifactuErrorMessage("period_filed")} No se ha creado ninguna factura.`);
    expect(st.registerCalls).toEqual([]);
  });

  it("si el registro LANZA (fallo de BD o red), la factura queda pendiente de registro: no se anula", async () => {
    st.register = () => {
      throw new Error("verifactu: no se ha podido leer la cadena");
    };
    await expect(issueInvoice({ ok: false }, form())).rejects.toThrow("NEXT_REDIRECT");
    expect(st.updates).toEqual([]);
    expect(st.redirects).toEqual([`/app/facturas/${INV}/?aviso=pendiente_registro`]);
  });

  it("error pasajero (cadena ocupada): pendiente de registro, sin anular", async () => {
    st.register = () => ({ ok: false, code: "chain_busy" });
    await expect(issueInvoice({ ok: false }, form())).rejects.toThrow("NEXT_REDIRECT");
    expect(st.updates).toEqual([]);
    expect(st.redirects[0]).toContain("pendiente_registro");
  });

  it("error definitivo: anula comprobando el resultado y lo dice", async () => {
    st.register = () => ({ ok: false, code: "number_not_unique" });
    const r = await issueInvoice({ ok: false }, form());
    expect(st.updates).toEqual([{ status: "void" }]);
    expect(r.message).toContain("se ha anulado");
    expect(r.message).toContain("2026-0007");
  });

  it("error definitivo y la anulación no se aplica (p. ej. trimestre presentado): no dice que se anuló; queda pendiente", async () => {
    st.register = () => ({ ok: false, code: "number_not_unique" });
    st.voidRows = 0;
    const r = await issueInvoice({ ok: false }, form());
    expect(r.message).not.toContain("se ha anulado");
    expect(r.message).toContain("pendiente de registro");
  });
});

describe("reintentar el registro", () => {
  const rform = () => {
    const f = new FormData();
    f.set("id", INV);
    return f;
  };
  it("registra y redirige", async () => {
    await expect(retryRegistration({ ok: false }, rform())).rejects.toThrow("NEXT_REDIRECT");
    expect(st.registerCalls[0]).toMatchObject({ ownerId: USER, invoiceId: INV });
    expect(st.redirects).toEqual([`/app/facturas/${INV}/?aviso=emitida`]);
  });
  it("si vuelve a fallar de forma pasajera, sigue pendiente y lo dice", async () => {
    st.register = () => {
      throw new Error("red");
    };
    const r = await retryRegistration({ ok: false }, rform());
    expect(r.message).toContain("pendiente de registro");
    expect(st.updates).toEqual([]);
  });
  it("solo facturas emitidas desde la app (con token) y confirmadas", async () => {
    st.invoiceForRetry = { id: INV, number: "1", status: "confirmed", issue_request_id: null };
    expect((await retryRegistration({ ok: false }, rform())).message).toBe(verifactuErrorMessage("invoice_not_found"));
    st.invoiceForRetry = { id: INV, number: "1", status: "void", issue_request_id: TOKEN };
    expect((await retryRegistration({ ok: false }, rform())).message).toBe(verifactuErrorMessage("not_confirmed"));
    expect(st.registerCalls).toEqual([]);
  });
});

describe("acción de anular", () => {
  const vform = (confirmar?: string) => {
    const f = new FormData();
    f.set("id", INV);
    if (confirmar) f.set("confirmar", confirmar);
    return f;
  };
  it("exige la confirmación de la página", async () => {
    const r = await voidRegistered({ ok: false }, vform());
    expect(r.ok).toBe(false);
    expect(st.voidCalls).toEqual([]);
  });
  it("anula con el titular de la sesión y redirige", async () => {
    await expect(voidRegistered({ ok: false }, vform("si"))).rejects.toThrow("NEXT_REDIRECT");
    expect(st.voidCalls).toEqual([{ ownerId: USER, invoiceId: INV }]);
    expect(st.redirects).toEqual([`/app/facturas/${INV}/?aviso=anulada_vf`]);
  });
  it("traduce period_filed y dice que sigue vigente; una excepción no se presenta como anulación", async () => {
    st.void = () => ({ ok: false, code: "period_filed" });
    const r = await voidRegistered({ ok: false }, vform("si"));
    expect(r.message).toContain("no se puede anular");
    expect(r.message).toContain("sigue vigente");
    st.void = () => {
      throw new Error("red");
    };
    const t = await voidRegistered({ ok: false }, vform("si"));
    expect(t.message).toContain("No se ha podido anular");
  });
});
