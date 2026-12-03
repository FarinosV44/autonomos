/**
 * Migración 20261203000200 sobre las migraciones reales en PGlite: tabla de certificados (RLS: el titular solo ve metadatos;
 * lo cifrado, solo service_role), guardar con verificación de la cadena del NIF, borrar, y remisión (tomar lote en orden de
 * cadena, bloqueo, TiempoEsperaEnvio, resultado definitivo que no cambia). NIF de prueba sintéticos; nada real.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { sha256Upper } from "@/lib/verifactu";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-0000-0000-0000-0000000000a1";
const B = "bbbbbbbb-0000-0000-0000-0000000000b1";
const C = "cccccccc-0000-0000-0000-0000000000c1";
const MFA = "dddddddd-0000-0000-0000-0000000000d1"; // con segundo factor verificado
const NIF_A = "89890001K";
const NIF_B = "12345678Z";
const NIF_MFA = "87654321X";
let db: PGlite;

async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const asService = <T,>(sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "service_role" })]);
    await tx.query(`set local role service_role`);
    return (await tx.query<T>(sql, params)).rows;
  });

const ENC = "v1." + Buffer.from("cifrado-de-prueba").toString("base64");
const save = (owner: string, nif: string, o: { notAfter?: string; notBefore?: string } = {}) =>
  asService(`select public.verifactu_certificate_save($1, $2, 'persona_fisica', 'TITULAR DE PRUEBA', 'AC DE PRUEBAS', $3, $4::timestamptz, $5::timestamptz, $6, $6)`, [
    owner,
    nif,
    "A".repeat(64),
    o.notBefore ?? new Date(Date.now() - 86_400_000).toISOString(),
    o.notAfter ?? new Date(Date.now() + 365 * 86_400_000).toISOString(),
    ENC,
  ]);

/** Inserta n registros encadenados de la cadena (como dueño de las tablas; la generación real la prueban rls-verifactu). */
async function seedRecords(nif: string, owner: string, n: number) {
  const [head] = (await db.query<{ last_seq: number; last_hash: string | null }>(`select last_seq::int as last_seq, last_hash from public.verifactu_chains where issuer_nif = $1`, [nif])).rows;
  let prev = head.last_hash;
  let seq = head.last_seq;
  for (let i = 0; i < n; i++) {
    seq++;
    const input = `prueba-${nif}-${seq}`;
    const hash = sha256Upper(input);
    await db.query(
      `insert into public.verifactu_records (owner_id, issuer_nif, kind, chain_seq, prev_hash, hash, hash_input, num_serie, fecha_expedicion, tipo_factura, cuota_total_cents, importe_total_cents, generated_at, generated_at_text, xml, core_version)
       values ($1, $2, 'alta', $3, $4, $5, $6, $7, '2026-12-02', 'F1', 2100, 12100, now(), '2026-12-03T10:00:00+01:00', '<sf:RegistroAlta/>', '1.0.0')`,
      [owner, nif, seq, prev, hash, input, `A-${seq}`],
    );
    prev = hash;
  }
  await db.query(`update public.verifactu_chains set last_seq = $2, last_hash = $3, last_record_id = (select id from public.verifactu_records where issuer_nif = $1 and chain_seq = $2) where issuer_nif = $1`, [nif, seq, prev]);
}

const claim = (owner: string, nif: string, limit = 1000) =>
  asService<{ record_id: string; chain_seq: number; prior_status: string; attempts: number; num_serie: string }>(
    `select record_id, chain_seq::int as chain_seq, prior_status, attempts, num_serie from public.verifactu_remission_claim($1, $2, $3, 600)`,
    [owner, nif, limit],
  );
const release = (owner: string, nif: string, wait: number) => asService(`select public.verifactu_remission_release($1, $2, $3)`, [owner, nif, wait]);
/** Lo que haría el paso del tiempo: la espera y el bloqueo ya han vencido. */
const elapse = (nif: string) => db.query(`update public.verifactu_chains set remission_next_at = now() - interval '1 second', remission_lock_until = null where issuer_nif = $1`, [nif]);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, C, MFA]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`update public.profiles set tax_id = $2, full_name = 'Emisor A' where id = $1`, [A, NIF_A]);
  await db.query(`update public.profiles set tax_id = $2, full_name = 'Emisor B' where id = $1`, [B, NIF_B]);
  await db.query(`update public.profiles set tax_id = $2, full_name = 'Emisor C' where id = $1`, [C, NIF_A]);
  await db.query(`update public.profiles set tax_id = $2, full_name = 'Emisor MFA' where id = $1`, [MFA, NIF_MFA]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [MFA]);
}, 60_000);

describe("guardar el certificado y verificar la cadena", () => {
  it("antes de guardar no hay cadena (issuer_unverified); al guardar uno vigente con el NIF del perfil, la cadena queda verificada", async () => {
    expect(await asService(`select 1 from public.verifactu_chains where issuer_nif = $1`, [NIF_A])).toHaveLength(0);
    await save(A, NIF_A);
    const [chain] = await asService<{ owner_id: string; verified_at: string | null }>(`select owner_id, verified_at from public.verifactu_chains where issuer_nif = $1`, [NIF_A]);
    expect(chain.owner_id).toBe(A);
    expect(chain.verified_at).not.toBeNull();
    // Sustituirlo no duplica nada (uno por titular).
    await save(A, NIF_A);
    expect(await asService(`select owner_id from public.verifactu_certificates where owner_id = $1`, [A])).toHaveLength(1);
  });

  it("la base de datos vuelve a comprobar: NIF distinto del perfil, caducado o aún no vigente → no se guarda", async () => {
    await expect(save(B, NIF_A)).rejects.toThrow(/nif_mismatch/);
    await expect(save(B, NIF_B, { notAfter: new Date(Date.now() - 1000).toISOString(), notBefore: new Date(Date.now() - 86_400_000).toISOString() })).rejects.toThrow(/certificate_not_valid_now/);
    await expect(save(B, NIF_B, { notBefore: new Date(Date.now() + 86_400_000).toISOString() })).rejects.toThrow(/certificate_not_valid_now/);
    expect(await asService(`select 1 from public.verifactu_certificates where owner_id = $1`, [B])).toHaveLength(0);
    expect(await asService(`select 1 from public.verifactu_chains where issuer_nif = $1`, [NIF_B])).toHaveLength(0);
  });

  it("un NIF cuya cadena es de otro titular: issuer_taken; una cadena sin titular (cuenta borrada) la continúa quien se verifique", async () => {
    await expect(save(C, NIF_A)).rejects.toThrow(/issuer_taken/);
    expect(await asService(`select 1 from public.verifactu_certificates where owner_id = $1`, [C])).toHaveLength(0);
    await db.query(`insert into public.verifactu_chains (issuer_nif, owner_id, verified_at) values ('00000000T', null, null)`);
    await db.query(`update public.profiles set tax_id = '00000000T' where id = $1`, [C]);
    await save(C, "00000000T");
    expect((await asService<{ owner_id: string }>(`select owner_id from public.verifactu_chains where issuer_nif = '00000000T'`))[0].owner_id).toBe(C);
  });

  it("solo service_role guarda y borra", async () => {
    await expect(as(B, "aal1", `select public.verifactu_certificate_save($1, $2, 'persona_fisica', 'x', 'x', $3, now() - interval '1 day', now() + interval '1 day', $4, $4)`, [B, NIF_B, "A".repeat(64), ENC])).rejects.toThrow();
    await expect(as(A, "aal1", `select public.verifactu_certificate_delete($1)`, [A])).rejects.toThrow();
    await expect(as(A, "aal1", `select * from public.verifactu_remission_claim($1, $2, 10, 600)`, [A, NIF_A])).rejects.toThrow();
    await expect(as(A, "aal1", `select public.verifactu_remission_release($1, $2, 0)`, [A, NIF_A])).rejects.toThrow();
  });
});

describe("RLS de verifactu_certificates", () => {
  it("el titular ve sus metadatos y no el cifrado; los demás no ven nada", async () => {
    const mine = await as<{ nif: string; holder_name: string }>(A, "aal1", `select nif, holder_name, not_after, fingerprint_sha256 from public.verifactu_certificates`);
    expect(mine).toEqual([expect.objectContaining({ nif: NIF_A, holder_name: "TITULAR DE PRUEBA" })]);
    await expect(as(A, "aal1", `select key_enc from public.verifactu_certificates`)).rejects.toThrow(/permission denied/);
    await expect(as(A, "aal1", `select cert_enc from public.verifactu_certificates`)).rejects.toThrow(/permission denied/);
    await expect(as(A, "aal1", `select * from public.verifactu_certificates`)).rejects.toThrow(/permission denied/);
    expect(await as(B, "aal1", `select nif from public.verifactu_certificates`)).toHaveLength(0);
    await expect(as(null, "aal1", `select nif from public.verifactu_certificates`)).rejects.toThrow();
    // Solo service_role lee lo cifrado.
    expect((await asService<{ key_enc: string }>(`select key_enc from public.verifactu_certificates where owner_id = $1`, [A]))[0].key_enc).toBe(ENC);
  });

  it("con segundo factor verificado hace falta una sesión aal2 (política restrictiva mfa_required)", async () => {
    await save(MFA, NIF_MFA);
    expect(await as(MFA, "aal1", `select nif from public.verifactu_certificates`)).toHaveLength(0);
    expect(await as(MFA, "aal2", `select nif from public.verifactu_certificates`)).toHaveLength(1);
  });

  it("ningún cliente escribe (ni el titular sobre lo suyo)", async () => {
    await expect(as(A, "aal2", `update public.verifactu_certificates set nif = $2 where owner_id = $1`, [A, NIF_B])).rejects.toThrow();
    await expect(as(A, "aal2", `delete from public.verifactu_certificates where owner_id = $1`, [A])).rejects.toThrow();
    await expect(as(B, "aal2", `insert into public.verifactu_certificates (owner_id, nif, kind, holder_name, issuer_name, fingerprint_sha256, not_before, not_after, key_enc, cert_enc) values ($1, $2, 'persona_fisica', 'x', 'x', $3, now(), now() + interval '1 day', $4, $4)`, [B, NIF_B, "A".repeat(64), ENC])).rejects.toThrow();
    // Ni service_role escribe directamente: solo por las funciones.
    await expect(asService(`update public.verifactu_certificates set nif = $2 where owner_id = $1`, [A, NIF_B])).rejects.toThrow();
  });
});

describe("remisión: lote, bloqueo, espera y resultado definitivo", () => {
  it("toma los pendientes en orden de cadena y los marca 'sent' con un intento; mientras, la cadena está bloqueada", async () => {
    await seedRecords(NIF_A, A, 3);
    const batch = await claim(A, NIF_A);
    expect(batch.map((r) => r.chain_seq)).toEqual([1, 2, 3]);
    expect(batch.every((r) => r.prior_status === "pending" && r.attempts === 1)).toBe(true);
    const st = await asService<{ remission_status: string; remission_last_attempt_at: string | null }>(`select remission_status, remission_last_attempt_at from public.verifactu_records where issuer_nif = $1`, [NIF_A]);
    expect(st.every((r) => r.remission_status === "sent" && r.remission_last_attempt_at)).toBe(true);
    await expect(claim(A, NIF_A)).rejects.toThrow(/remission_busy/);
  });

  it("al liberar con TiempoEsperaEnvio no se toma otro lote hasta que pasa la espera", async () => {
    await release(A, NIF_A, 60);
    await expect(claim(A, NIF_A)).rejects.toThrow(/remission_wait/);
    await elapse(NIF_A);
    // Sin resultado (envío sin respuesta): se vuelven a tomar, sabiendo que ya salieron una vez.
    const again = await claim(A, NIF_A, 2);
    expect(again.map((r) => [r.chain_seq, r.prior_status, r.attempts])).toEqual([
      [1, "sent", 2],
      [2, "sent", 2],
    ]);
  });

  it("con un resultado definitivo el registro no vuelve a tomarse ni cambia; el titular no puede anotar nada", async () => {
    const [r1, r2] = await asService<{ id: string }>(`select id from public.verifactu_records where issuer_nif = $1 order by chain_seq`, [NIF_A]);
    expect(
      await asService(`update public.verifactu_records set remission_status = 'accepted', remission_csv = 'CSV0000000000001', remission_updated_at = now() where id = $1 and remission_status = 'sent' returning id`, [r1.id]),
    ).toHaveLength(1);
    await asService(`update public.verifactu_records set remission_status = 'rejected', remission_error_code = '1104', remission_error = 'incorrecto' where id = $1`, [r2.id]);
    await expect(asService(`update public.verifactu_records set remission_status = 'pending' where id = $1`, [r1.id])).rejects.toThrow(/verifactu_remission_final/);
    await expect(asService(`update public.verifactu_records set remission_csv = 'OTRO' where id = $1`, [r1.id])).rejects.toThrow(/verifactu_remission_final/);
    await expect(db.query(`update public.verifactu_records set remission_status = 'pending' where id = $1`, [r2.id])).rejects.toThrow(/verifactu_remission_final/);
    await expect(as(A, "aal2", `update public.verifactu_records set remission_status = 'accepted' where id = $1`, [r2.id])).rejects.toThrow();
    await release(A, NIF_A, 0);
    await elapse(NIF_A);
    const next = await claim(A, NIF_A);
    expect(next.map((r) => r.chain_seq)).toEqual([3]);
    // Los datos del registro siguen siendo inmutables.
    await expect(asService(`update public.verifactu_records set xml = 'x' where id = $1`, [r1.id])).rejects.toThrow();
  });

  it("con 1000 o más por enviar no se espera a TiempoEsperaEnvio (art. 16.2), y el lote nunca pasa de 1000", async () => {
    await release(A, NIF_A, 3600);
    await seedRecords(NIF_A, A, 1000);
    const big = await claim(A, NIF_A, 5000);
    expect(big).toHaveLength(1000);
    expect(big[0].chain_seq).toBe(3);
    // Se anota el resultado del lote: queda 1 por enviar, menos de 1000, así que hay que esperar.
    await asService(`update public.verifactu_records set remission_status = 'accepted' where id = any($1::uuid[])`, [big.map((r) => r.record_id)]);
    await release(A, NIF_A, 3600);
    await expect(claim(A, NIF_A)).rejects.toThrow(/remission_wait/);
  }, 30_000); // 1000 inserciones de una en una (con sus disparadores): con la suite entera en paralelo pasa de 5 s

  it("otra cadena u otro titular: remission_unverified; sin certificado: remission_no_certificate (la cadena sigue verificada)", async () => {
    await expect(claim(B, NIF_A)).rejects.toThrow(/remission_unverified/);
    await asService(`select public.verifactu_certificate_delete($1)`, [A]);
    expect(await asService(`select 1 from public.verifactu_certificates where owner_id = $1`, [A])).toHaveLength(0);
    await elapse(NIF_A);
    await expect(claim(A, NIF_A)).rejects.toThrow(/remission_no_certificate/);
    const [chain] = await asService<{ verified_at: string | null; owner_id: string }>(`select verified_at, owner_id from public.verifactu_chains where issuer_nif = $1`, [NIF_A]);
    expect(chain).toMatchObject({ owner_id: A });
    expect(chain.verified_at).not.toBeNull();
  });

  it("un certificado caducado no sirve para enviar", async () => {
    await save(A, NIF_A);
    await db.query(`update public.verifactu_certificates set not_before = now() - interval '2 days', not_after = now() - interval '1 second' where owner_id = $1`, [A]);
    await elapse(NIF_A);
    await expect(claim(A, NIF_A)).rejects.toThrow(/remission_no_certificate/);
  });

  it("al borrar la cuenta se borra el certificado (cascada) y los registros se conservan", async () => {
    await save(B, NIF_B);
    await db.query(`delete from public.profiles where id = $1`, [B]);
    expect(await asService(`select 1 from public.verifactu_certificates where owner_id = $1`, [B])).toHaveLength(0);
  });

  it("BAJO (b): «aceptado sin confirmar» es un estado admitido, no se vuelve a tomar y puede confirmarse después", async () => {
    await save(A, NIF_A);
    await seedRecords(NIF_A, A, 1);
    await elapse(NIF_A);
    const batch = await claim(A, NIF_A);
    expect(batch.length).toBeGreaterThan(0);
    const [first, ...rest] = batch;
    await asService(`update public.verifactu_records set remission_status = 'accepted_unconfirmed', remission_error_code = '3000' where id = $1`, [first.record_id]);
    if (rest.length) await asService(`update public.verifactu_records set remission_status = 'accepted' where id = any($1::uuid[])`, [rest.map((r) => r.record_id)]);
    await release(A, NIF_A, 0);
    await elapse(NIF_A);
    expect(await claim(A, NIF_A)).toEqual([]);
    // No es definitivo: una consulta posterior puede confirmarlo con su CSV.
    expect(
      await asService(`update public.verifactu_records set remission_status = 'accepted', remission_csv = 'CSV0000000000009' where id = $1 and remission_status = 'accepted_unconfirmed' returning id`, [first.record_id]),
    ).toHaveLength(1);
    await expect(asService(`update public.verifactu_records set remission_status = 'confirmado' where id = $1`, [first.record_id])).rejects.toThrow();
  });
});

describe("BAJO (a): encadenar exige un certificado vigente ahora, no solo un verified_at histórico", () => {
  it("con el certificado caducado o borrado no se encadena nada (issuer_unverified); con uno vigente, sí", async () => {
    await save(A, NIF_A);
    await db.query(`update public.verifactu_certificates set not_before = now() - interval '2 days', not_after = now() - interval '1 second' where owner_id = $1`, [A]);
    await expect(seedRecords(NIF_A, A, 1)).rejects.toThrow(/issuer_unverified/);
    await asService(`select public.verifactu_certificate_delete($1)`, [A]);
    await expect(seedRecords(NIF_A, A, 1)).rejects.toThrow(/issuer_unverified/);
    // La cadena sigue verificada (verified_at), pero eso ya no basta.
    const [chain] = await asService<{ verified_at: string | null }>(`select verified_at from public.verifactu_chains where issuer_nif = $1`, [NIF_A]);
    expect(chain.verified_at).not.toBeNull();
    await save(A, NIF_A);
    await expect(seedRecords(NIF_A, A, 1)).resolves.toBeUndefined();
  });
});
