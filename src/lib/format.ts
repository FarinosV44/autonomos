const eurFmt = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eurRound = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const numFmt = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });

export function formatEur(v: number, round = false): string {
  return (round ? eurRound : eurFmt).format(v);
}

/** Euros con separador de miles siempre («2.434 €»; Intl en es-ES no agrupa los números de cuatro cifras). */
export function formatEurGrouped(v: number, round = false): string {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: round ? 0 : 2, maximumFractionDigits: round ? 0 : 2, useGrouping: "always" }).format(v);
}

export function formatPct(v: number): string {
  return `${numFmt.format(v)} %`;
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatValue(v: unknown, format: "eur" | "pct" | "text" | "date" | "yesno" | "list" = "eur"): string {
  if (v === null || v === undefined) return "—";
  if (format === "yesno") return v ? "Sí" : "No";
  if (format === "list") return Array.isArray(v) ? v.join(" ") : String(v);
  if (format === "text") return String(v);
  if (format === "date") return formatDate(String(v));
  if (typeof v !== "number") return String(v);
  return format === "pct" ? formatPct(v) : formatEur(v);
}

/** Lee una ruta tipo "boxes.03" o "autonomo.netToOwner" de un objeto. */
export function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), obj);
}
