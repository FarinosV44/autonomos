import { normalizeTaxId } from "@/lib/tax-id";

/**
 * Detección de duplicados de un documento leído:
 * - exacto por archivo: el mismo sha256 (lo impide la base de datos al subirlo: unique (owner_id, sha256));
 * - exacto por datos: mismo NIF del emisor, número, fecha y total;
 * - casi duplicado: mismo emisor (NIF o, si falta, nombre) y mismo total con fechas a tres días o menos.
 */
export interface DuplicateKey {
  issuerTaxId: string | null;
  issuerName: string | null;
  number: string | null;
  date: string | null;
  totalCents: number | null;
}

export interface DuplicateCandidate extends DuplicateKey {
  id: string;
  kind: "document" | "invoice";
}

export interface DuplicateMatch {
  id: string;
  kind: "document" | "invoice";
  match: "exact" | "near";
}

export const NEAR_DAYS = 3;

const normNumber = (s: string | null) => (s ? s.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+(?=\d)/, "") : "");
const normName = (s: string | null) =>
  s
    ? s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/\b(s\.?l\.?u?|s\.?a\.?u?|sociedad limitada|sociedad anonima)\b/g, "")
        .replace(/[^a-z0-9]/g, "")
    : "";

function dayDiff(a: string, b: string): number {
  return Math.abs(Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86_400_000;
}

function sameIssuer(a: DuplicateKey, b: DuplicateKey): boolean {
  if (a.issuerTaxId && b.issuerTaxId) return normalizeTaxId(a.issuerTaxId) === normalizeTaxId(b.issuerTaxId);
  const na = normName(a.issuerName);
  return na.length >= 3 && na === normName(b.issuerName);
}

export function findDuplicates(target: DuplicateKey, candidates: readonly DuplicateCandidate[]): DuplicateMatch[] {
  if (target.totalCents === null || !target.date) return [];
  const out: DuplicateMatch[] = [];
  for (const c of candidates) {
    if (c.totalCents !== target.totalCents || !c.date || !sameIssuer(target, c)) continue;
    const exact = Boolean(target.issuerTaxId && c.issuerTaxId) && normNumber(target.number) !== "" && normNumber(target.number) === normNumber(c.number) && c.date === target.date;
    if (exact) out.push({ id: c.id, kind: c.kind, match: "exact" });
    else if (dayDiff(c.date, target.date) <= NEAR_DAYS) out.push({ id: c.id, kind: c.kind, match: "near" });
  }
  return out.sort((a, b) => (a.match === b.match ? 0 : a.match === "exact" ? -1 : 1));
}
