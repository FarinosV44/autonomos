import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatInvoiceNumber, makeIssueInvoiceInput, verifactuErrorMessage } from "@/lib/issue-invoice";

/**
 * Emisión con VERI*FACTU (/app/facturas/emitir/): validación de la entrada, textos de error y orden de la acción (nada se reserva
 * ni se inserta si algo bloquea; si el registro falla tras el alta, la factura se anula y el error se traduce).
 */

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INV = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const st = {
  cert: "valid" as "none" | "valid" | "expired" | "mismatch",
  profile: { tax_id: "89890001K", full_name: "Ana Pérez" } as { tax_id: string | null; full_name: string | null } | null,
  reserved: [] as { series: string | null; year: number }[],
  inserts: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
  registerCalls: [] as Record<string, unknown>[],
  registerResult: { ok: true, recordId: "r1", hash: "H", chainSeq: 1, alreadyDone: false } as Record<string, unknown>,
  voidResult: { ok: true, recordId: "r2", hash: "H2", chainSeq: 2, alreadyDone: false } as Record<string, unknown>,
  voidCalls: [] as Record<string, unknown>[],
  redirects: [] as string[],
  sif: true,
};

function fakeSession() {
  return {
    from: (t: string) => {
      if (t === "profiles") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: st.profile }) }) }) };
      if (t === "invoices")
        return {
          insert: (row: Record<string, unknown>) => {
            st.inserts.push(row);
            return { select: () => ({ single: async () => ({ data: { id: INV }, error: null }) }) };
          },
          update: (patch: Record<string, unknown>) => {
            st.updates.push(patch);
            const chain = { eq: () => chain, then: (r: (v: unknown) => void) => r({ error: null }) };
            return chain;
          },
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
vi.mock("@/server/verifactu/store", () => ({
  supabaseVerifactuStore: () => ({}),
  reserveInvoiceNumber: async (_db: unknown, _owner: string, series: string | null, year: number) => {
    st.reserved.push({ series, year });
    return 7;
  },
}));
vi.mock("@/server/verifactu/register", () => ({
  registerIssuedInvoice: async (_s: unknown, input: Record<string, unknown>) => {
    st.registerCalls.push(input);
    return st.registerResult;
  },
  voidRegisteredInvoice: async (_s: unknown, input: Record<string, unknown>) => {
    st.voidCalls.push(input);
    return st.voidResult;
  },
}));

const { issueInvoice, voidRegistered } = await import("@/app/app/facturas/verifactu-actions");

const form = (over: Record<string, string> = {}) => {
  const f = new FormData();
  const v: Record<string, string> = { series: "A", issue_date: "2026-12-01", counterparty_name: "Cliente, S.L.", counterparty_tax_id: "b12345674", concept: "Diseño web", base: "1.000,00", vat_rate: "21", withholding_rate: "15", payment_status: "pending", ...over };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return f;
};

beforeEach(() => {
  st.cert = "valid";
  st.profile = { tax_id: "89890001K", full_name: "Ana Pérez" };
  st.reserved = [];
  st.inserts = [];
  st.updates = [];
  st.registerCalls = [];
  st.voidCalls = [];
  st.redirects = [];
  st.sif = true;
  st.registerResult = { ok: true, recordId: "r1", hash: "H", chainSeq: 1, alreadyDone: false };
  st.voidResult = { ok: true, recordId: "r2", hash: "H2", chainSeq: 2, alreadyDone: false };
});

describe("entrada de la emisión", () => {
  const schema = makeIssueInvoiceInput("2026-12-03");
  const ok = { issue_date: "2026-12-01", counterparty_name: "Cliente", counterparty_tax_id: "b12345674", concept: "x", base: "10", vat_rate: "21", withholding_rate: "0" };
  it("acepta una factura correcta y normaliza el NIF", () => {
    const r = schema.safeParse(ok);
    expect(r.success && r.data.counterparty_tax_id).toBe("B12345674");
    expect(r.success && r.data.series).toBeNull();
  });
  it("serie sin guiones ni caracteres que la AEAT no admite", () => {
    expect(schema.safeParse({ ...ok, series: "A-1" }).error?.issues[0].message).toContain("guiones");
    expect(schema.safeParse({ ...ok, series: "Ñ" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, series: "A<" }).success).toBe(false);
  });
  it("cliente con NIF español válido, descripción y base positiva obligatorios", () => {
    expect(schema.safeParse({ ...ok, counterparty_tax_id: "B12345675" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, counterparty_tax_id: "" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, concept: "" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, base: "-10" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, counterparty_name: "x".repeat(121) }).success).toBe(false);
  });
  it("fecha entre el 28/10/2024 y hoy", () => {
    expect(schema.safeParse({ ...ok, issue_date: "2024-10-27" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, issue_date: "2026-12-04" }).success).toBe(false);
    expect(schema.safeParse({ ...ok, issue_date: "2026-12-03" }).success).toBe(true);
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
  it("traduce los códigos del registro y nunca enseña el código en bruto", () => {
    expect(verifactuErrorMessage("issuer_unverified")).toContain("Sube tu certificado en Ajustes → Certificado y VeriFactu");
    expect(verifactuErrorMessage("number_not_unique")).toContain("número reservado ya estaba");
    expect(verifactuErrorMessage("invalid_series")).toContain("guiones");
    expect(verifactuErrorMessage("invalid_record:invalid_series")).toContain("guiones");
    expect(verifactuErrorMessage("period_filed")).toContain("trimestre");
    expect(verifactuErrorMessage("sif_not_configured")).toContain("no está activada");
    expect(verifactuErrorMessage("invalid_record:invalid_nif", "Destinatarios[0].NIF")).toBe("El NIF del cliente no es válido.");
    for (const c of ["algo_raro", "invalid_record:xyz", "chain_busy"]) expect(verifactuErrorMessage(c)).not.toContain("_");
  });
});

describe("acción de emitir", () => {
  it("sin certificado válido no reserva número ni crea la factura", async () => {
    for (const cert of ["none", "expired", "mismatch"] as const) {
      st.cert = cert;
      const r = await issueInvoice({ ok: false }, form());
      expect(r.ok).toBe(false);
      expect(r.message).toContain("Certificado y VeriFactu");
    }
    expect(st.reserved).toEqual([]);
    expect(st.inserts).toEqual([]);
  });

  it("sin sistema configurado, sin NIF o sin nombre en el perfil: tampoco", async () => {
    st.sif = false;
    expect((await issueInvoice({ ok: false }, form())).code).toBe("sif_not_configured");
    st.sif = true;
    st.profile = { tax_id: null, full_name: "Ana" };
    expect((await issueInvoice({ ok: false }, form())).code).toBe("issuer_tax_id_missing");
    st.profile = { tax_id: "89890001K", full_name: " " };
    expect((await issueInvoice({ ok: false }, form())).code).toBe("issuer_name_missing");
    expect(st.reserved).toEqual([]);
  });

  it("errores de campo antes de nada (serie con guion)", async () => {
    const r = await issueInvoice({ ok: false }, form({ series: "A-B" }));
    expect(r.errors?.series).toContain("guiones");
    expect(st.reserved).toEqual([]);
  });

  it("la prueba en seco del núcleo para lo que la AEAT rechazaría (NIF del emisor sin control) sin gastar número", async () => {
    st.profile = { tax_id: "89890001A", full_name: "Ana" };
    const r = await issueInvoice({ ok: false }, form());
    expect(r.code).toBe("invalid_record:invalid_nif");
    expect(st.reserved).toEqual([]);
  });

  it("emite: reserva en la serie y año, inserta confirmada con el número y los importes de invoice-row, registra y redirige", async () => {
    await expect(issueInvoice({ ok: false }, form())).rejects.toThrow("NEXT_REDIRECT");
    expect(st.reserved).toEqual([{ series: "A", year: 2026 }]);
    expect(st.inserts[0]).toMatchObject({
      owner_id: USER,
      direction: "issued",
      status: "confirmed",
      series: "A",
      number: "2026-0007",
      counterparty_tax_id: "B12345674",
      base_cents: 100_000,
      vat_cents: 21_000,
      withholding_cents: 15_000,
      total_cents: 106_000,
      deductibility: "not_applicable",
      payment_status: "pending",
    });
    expect(st.registerCalls[0]).toEqual({ ownerId: USER, invoiceId: INV, tipoFactura: "F1" });
    expect(st.redirects).toEqual([`/app/facturas/${INV}/?aviso=emitida`]);
  });

  it("IVA 0 % exenta: pasa la calificación al registro", async () => {
    await expect(issueInvoice({ ok: false }, form({ vat_rate: "0", zero_rate: "E1" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(st.registerCalls[0]).toMatchObject({ zeroRate: { kind: "exenta", causa: "E1" } });
  });

  it("si el registro falla tras el alta, anula la factura y traduce el error", async () => {
    st.registerResult = { ok: false, code: "number_not_unique" };
    const r = await issueInvoice({ ok: false }, form());
    expect(st.updates).toEqual([{ status: "void" }]);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("número reservado ya estaba");
    expect(st.redirects).toEqual([]);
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
  it("traduce period_filed", async () => {
    st.voidResult = { ok: false, code: "period_filed" };
    const r = await voidRegistered({ ok: false }, vform("si"));
    expect(r.message).toContain("trimestre de esta factura ya está presentado");
  });
});
