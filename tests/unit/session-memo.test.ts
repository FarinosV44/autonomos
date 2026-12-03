import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("next/server", () => ({ connection: async () => {} }));

const { memoizeGetUser } = await import("@/lib/supabase/server");

function fakeClient() {
  const listeners: Array<(e: string) => void> = [];
  const getUser = vi.fn(async (_jwt?: string) => ({ data: { user: { id: "u1" } }, error: null as unknown }));
  const client = { auth: { getUser, onAuthStateChange: (cb: (e: string) => void) => listeners.push(cb) } };
  return { client, getUser, emit: (e: string) => listeners.forEach((l) => l(e)) };
}

describe("memo de auth.getUser por cliente (velocidad, sin mezclar sesiones)", () => {
  it("varias llamadas en la misma petición hacen una sola consulta a Auth; INITIAL_SESSION no la invalida", async () => {
    const { client, getUser, emit } = fakeClient();
    const c = memoizeGetUser(client);
    await c.auth.getUser();
    emit("INITIAL_SESSION");
    await c.auth.getUser();
    await c.auth.getUser();
    expect(getUser).toHaveBeenCalledTimes(1);
  });
  it("salir, entrar o verificar MFA obliga a volver a preguntar", async () => {
    const { client, getUser, emit } = fakeClient();
    const c = memoizeGetUser(client);
    await c.auth.getUser();
    for (const e of ["SIGNED_OUT", "SIGNED_IN", "MFA_CHALLENGE_VERIFIED", "TOKEN_REFRESHED"]) {
      emit(e);
      await c.auth.getUser();
    }
    expect(getUser).toHaveBeenCalledTimes(5);
  });
  it("un error (devuelto o lanzado) no se queda memorizado; con jwt explícito nunca se memoriza", async () => {
    const { client, getUser } = fakeClient();
    getUser.mockResolvedValueOnce({ data: { user: null } as never, error: new Error("auth") }).mockRejectedValueOnce(new Error("red"));
    const c = memoizeGetUser(client);
    await c.auth.getUser();
    await expect(c.auth.getUser()).rejects.toThrow("red");
    await c.auth.getUser();
    await c.auth.getUser("jwt");
    expect(getUser).toHaveBeenCalledTimes(4);
  });
});
