import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

/**
 * Direct Postgres connection for maintenance scripts (migrations, RLS check). TLS is always
 * verified: against SUPABASE_CA_CERT when set, otherwise against the committed Supabase Root 2021 CA
 * (supabase/prod-ca-2021.crt, public certificate, SHA-256 80:70:25:AD…:CA:FA, valid until 2031).
 */
export function dbClient(): Client {
  const url = process.env.DIRECT_URL;
  if (!url) {
    console.error("DIRECT_URL is not set (.env.local).");
    process.exit(1);
  }
  const caFile =
    process.env.SUPABASE_CA_CERT ?? join(process.cwd(), "supabase", "prod-ca-2021.crt");
  return new Client({
    connectionString: url.replace(/[?&]pgbouncer=true/, ""),
    ssl: { ca: readFileSync(caFile, "utf8"), rejectUnauthorized: true },
  });
}
