import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const state = {
  upserts: [] as Record<string, unknown>[],
  uploads: [] as { path: string; mime: string }[],
  docInserts: [] as Record<string, unknown>[],
  existingDoc: null as { id: string } | null,
  filings: [] as unknown[],
  profile: {} as Record<string, unknown>,
  upsertError: false,
  removes: [] as string[],
  collide: false,
  objectExists: false,
  today: "2026-04-10",
  annualFilings: [] as unknown[],
};

function fakeSupabase() {
  const docs = {
    select: () => ({
      eq: () => ({
        eq: () => ({
          maybeSingle: async () => {
            // Con colisión, el documento «ganador» aparece solo tras el intento de alta (carrera).
            if (state.collide) return { data: state.docInserts.length > 0 ? { id: "doc-ganador" } : null };
            return { data: state.existingDoc };
          },
        }),
      }),
    }),
    insert: (row: Record<string, unknown>) => {
      state.docInserts.push(row);
      return { select: () => ({ single: async () => (state.collide ? { data: null, error: { code: "23505" } } : { data: { id: "doc-1" }, error: null }) }) };
    },
    delete: () => ({ eq: () => ({ eq: async () => ({}) }) }),
  };
  return {
    from: (t: string) => {
      if (t === "documents") return docs;
      throw new Error(`tabla inesperada ${t}`);
    },
    storage: {
      from: () => ({
        upload: async (path: string, _b: unknown, o: { contentType: string }) => {
          state.uploads.push({ path, mime: o.contentType });
          return { error: state.objectExists ? { message: "The resource already exists" } : null };
        },
        remove: async (paths: string[]) => {
          state.removes.push(...paths);
          return {};
        },
      }),
    },
  };
}

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/session", () => ({ requireSessionUser: async () => ({ supabase: fakeSupabase(), user: { id: USER } }) }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    // El justificante lo sube y lo registra el servidor (service_role); la declaración también va con service_role.
    storage: fakeSupabase().storage,
    from: (t: string) => (t === "tax_filings" ? ({
      upsert: async (row: Record<string, unknown>) => {
        state.upserts.push(row);
        return { error: state.upsertError ? { message: "x" } : null };
      },
    }) : fakeSupabase().from(t)),
  }),
}));
vi.mock("@/server/account", async (orig) => ({
  ...(await orig<typeof import("@/server/account")>()),
  loadAccount: async () => ({ profile: state.profile, invoices: [], warnings: [] }),
}));
vi.mock("@/server/trimestre", async (orig) => ({
  ...(await orig<typeof import("@/server/trimestre")>()),
  loadIssued: async () => ({ rows: [], truncated: false }),
  loadFilings: async () => state.filings,
  loadAnnualFilings: async () => state.annualFilings,
}));
vi.mock("@/lib/madrid-date", () => ({ madridIso: () => state.today }));

const profile = { id: USER, full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa", has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done" };

function form(o: Record<string, string | File>) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ model: "303", year: "2026", quarter: "1", reference: "ABCD1234EFGH5678", ...o })) f.set(k, v);
  return f;
}
const pdf = (size = 2000) => new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, ...new Array(size).fill(65)])], "justificante.pdf", { type: "application/pdf" });

// Calienta el grafo de módulos de la acción (con las hojas anuales pesa más que los 5 s de un test).
beforeAll(async () => {
  await import("@/app/app/trimestre/actions");
}, 60_000);

beforeEach(() => {
  state.upserts = [];
  state.uploads = [];
  state.docInserts = [];
  state.existingDoc = null;
  state.filings = [];
  state.profile = { ...profile };
  state.upsertError = false;
  state.removes = [];
  state.collide = false;
  state.objectExists = false;
  state.today = "2026-04-10";
  state.annualFilings = [];
});

async function act(f: FormData) {
  const { markFiled } = await import("@/app/app/trimestre/actions");
  return markFiled({ ok: false }, f);
}

describe("markFiled: «marcar como presentado»", () => {
  it("guarda como presentado con el titular de la SESIÓN (aunque el formulario traiga otro) y sin justificante", async () => {
    const r = await act(form({ owner_id: OTHER, filed_on: "2026-04-08" }));
    expect(r).toMatchObject({ ok: true });
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({ owner_id: USER, model: "303", fiscal_year: 2026, period: "1T", status: "filed", receipt_csv: "ABCD1234EFGH5678", receipt_document_id: null, filed_at: "2026-04-08T12:00:00Z", authorized_at: "2026-04-08T12:00:00Z" });
    expect(state.uploads).toEqual([]);
  });

  it("con justificante PDF: el servidor lo sube a la carpeta del titular, registra el documento verificado y lo enlaza", async () => {
    const r = await act(form({ receipt: pdf() }));
    expect(r.ok).toBe(true);
    expect(state.uploads).toHaveLength(1);
    // Ruta construida en el servidor: <titular>/<uuid>.pdf (la exige la base de datos para un documento verificado).
    expect(state.uploads[0].path).toMatch(new RegExp("^" + USER + "/[0-9a-f-]{36}\\.pdf$"));
    expect(state.uploads[0].mime).toBe("application/pdf");
    expect(state.docInserts[0]).toMatchObject({ owner_id: USER, mime_type: "application/pdf", original_name: "Justificante modelo 303 1T 2026.pdf", verified_at: expect.any(String) });
    expect(state.upserts[0]).toMatchObject({ receipt_document_id: "doc-1" });
  });

  it("reutiliza un documento idéntico ya subido", async () => {
    state.existingDoc = { id: "doc-previo" };
    expect((await act(form({ receipt: pdf() }))).ok).toBe(true);
    expect(state.uploads).toEqual([]);
    expect(state.upserts[0]).toMatchObject({ receipt_document_id: "doc-previo" });
  });

  it("si otra petición registró el mismo archivo a la vez (unique), reutiliza su documento y retira solo lo subido aquí", async () => {
    state.collide = true;
    const r = await act(form({ receipt: pdf() }));
    expect(r.ok).toBe(true);
    expect(state.upserts[0]).toMatchObject({ receipt_document_id: "doc-ganador" });
    expect(state.removes).toEqual([state.uploads[0].path]);
  });

  it("un objeto de almacenamiento que ya existía no es nuestro: si el alta falla, NO se borra", async () => {
    state.objectExists = true;
    state.upsertError = true;
    expect((await act(form({ receipt: pdf() }))).ok).toBe(false);
    expect(state.removes).toEqual([]);
  });

  it("si el guardado falla tras subir un archivo nuevo, se retira lo que creó esta petición", async () => {
    state.upsertError = true;
    expect((await act(form({ receipt: pdf() }))).ok).toBe(false);
    expect(state.removes).toEqual([state.uploads[0].path]);
  });

  it("solo se marca un trimestre ya terminado y con fecha posterior a su cierre", async () => {
    const early = await act(form({ quarter: "2" })); // hoy 2026-04-10: el 2T no ha terminado
    expect(early.ok).toBe(false);
    expect(early.message).toMatch(/aún no ha terminado/);
    const before = await act(form({ filed_on: "2026-03-31" })); // último día del 1T
    expect(before.ok).toBe(false);
    expect(before.message).toMatch(/fin del trimestre/);
    expect(state.upserts).toEqual([]);
    expect((await act(form({ filed_on: "2026-04-01" }))).ok).toBe(true);
  });

  it("rechaza lo que no sea PDF/PNG/JPEG por contenido y lo que pase de 900 KB, sin escribir nada", async () => {
    const fake = new File([new TextEncoder().encode("<html><script>alert(1)</script></html>")], "justificante.pdf", { type: "application/pdf" });
    expect((await act(form({ receipt: fake }))).ok).toBe(false);
    const big = await act(form({ receipt: pdf(900 * 1024) }));
    expect(big.ok).toBe(false);
    expect(big.message).toMatch(/900 KB/);
    expect(state.uploads).toEqual([]);
    expect(state.upserts).toEqual([]);
  });

  it("valida referencia, modelo, trimestre y fecha", async () => {
    const bads: Record<string, string>[] = [{ reference: "x" }, { model: "999" }, { quarter: "5" }, { year: "2030" }, { filed_on: "2026-05-01" }, { year: "2026", quarter: "4" }];
    for (const bad of bads) {
      expect((await act(form(bad))).ok).toBe(false);
    }
    expect(state.upserts).toEqual([]);
  });

  it("un modelo que no le toca no se puede marcar (el 111 sin empleados)", async () => {
    const r = await act(form({ model: "111" }));
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/no te toca/);
    expect(state.upserts).toEqual([]);
  });

  it("con empleados sí puede marcar el 111", async () => {
    state.profile = { ...profile, has_employees: true };
    expect((await act(form({ model: "111" }))).ok).toBe(true);
  });

  it("un modelo ya presentado no se vuelve a marcar", async () => {
    state.filings = [{ model: "303", status: "filed", filed_at: "2026-04-01T12:00:00Z", receipt_csv: "AAAAAAAAAAAA", receipt_document_id: null }];
    const r = await act(form({}));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/ya consta/);
    expect(state.upserts).toEqual([]);
  });

  it("si la base rechaza el guardado, lo dice", async () => {
    state.upsertError = true;
    const r = await act(form({}));
    expect(r).toMatchObject({ ok: false });
  });
});

describe("markFiled: modelos anuales (390, 347, 190 y 180)", () => {
  const annualForm = (o: Record<string, string | File> = {}) => form({ model: "390", year: "2026", quarter: "ANUAL", ...o });

  it("tras cerrar el año guarda el 390 con periodo ANUAL y sin importe", async () => {
    state.today = "2027-01-20";
    const r = await act(annualForm({ filed_on: "2027-01-18" }));
    expect(r).toMatchObject({ ok: true });
    expect(r.message).toContain("ejercicio 2026");
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({ owner_id: USER, model: "390", fiscal_year: 2026, period: "ANUAL", status: "filed", filed_at: "2027-01-18T12:00:00Z", calculation: { source: "anual", estimate: null, due: "2027-02-01" } });
  });

  it("antes de que termine el ejercicio no se puede marcar", async () => {
    state.today = "2026-12-02";
    const r = await act(annualForm());
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/ejercicio aún no ha terminado/);
    expect(state.upserts).toEqual([]);
  });

  it("la fecha de presentación no puede ser anterior al cierre del año", async () => {
    state.today = "2027-01-20";
    const r = await act(annualForm({ filed_on: "2026-12-30" }));
    expect(r).toMatchObject({ ok: false });
    expect(state.upserts).toEqual([]);
  });

  it("el modelo anual solo con ANUAL y el trimestral solo con su trimestre", async () => {
    state.today = "2027-01-20";
    expect((await act(form({ model: "390", year: "2026", quarter: "4" }))).ok).toBe(false);
    expect((await act(form({ model: "303", year: "2026", quarter: "ANUAL" }))).ok).toBe(false);
    expect((await act(annualForm({ model: "999" }))).ok).toBe(false);
    expect(state.upserts).toEqual([]);
  });

  it("un modelo que no le toca al perfil no se marca (el 180 sin alquiler de local)", async () => {
    state.today = "2027-01-20";
    const r = await act(annualForm({ model: "180" }));
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/no te toca este ejercicio/);
  });

  it("con empleados sí puede marcar el 190 y un anual ya presentado no se repite", async () => {
    state.today = "2027-01-20";
    state.profile = { ...profile, has_employees: true };
    expect((await act(annualForm({ model: "190" }))).ok).toBe(true);
    state.annualFilings = [{ model: "190", status: "filed", filed_at: "2027-01-19T12:00:00Z", receipt_csv: "AAAAAAAAAAAA", receipt_document_id: null }];
    const again = await act(annualForm({ model: "190" }));
    expect(again.ok).toBe(false);
    expect(again.message).toMatch(/ya consta/);
  });

  it("el justificante anual se nombra con el ejercicio", async () => {
    state.today = "2027-01-20";
    expect((await act(annualForm({ receipt: pdf() }))).ok).toBe(true);
    expect(state.docInserts[0]).toMatchObject({ original_name: "Justificante modelo 390 2026.pdf" });
  });
});
