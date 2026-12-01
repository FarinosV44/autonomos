import { text, toCsv } from "@/lib/csv";
import { PLAN_LABEL, STATUS_LABEL } from "./query";

/** Columnas del CSV de usuarios: metadatos de cuenta, sin datos fiscales. El serializador neutraliza fórmulas. */
export interface UserCsvRow {
  id: string;
  email: string | null;
  full_name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  plan: string;
  status: string;
  invoices: number;
}

const HEADERS = ["ID", "Correo", "Nombre", "Alta", "Último acceso", "Plan", "Suscripción", "Facturas"] as const;

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

export function usersCsv(rows: readonly UserCsvRow[]): string {
  return toCsv(
    HEADERS,
    rows.map((r) => [
      text(r.id),
      text(r.email),
      text(r.full_name),
      text(day(r.created_at)),
      text(day(r.last_sign_in_at)),
      text(PLAN_LABEL[r.plan] ?? r.plan),
      text(STATUS_LABEL[r.status as keyof typeof STATUS_LABEL] ?? r.status),
      text(String(r.invoices)),
    ]),
  );
}
