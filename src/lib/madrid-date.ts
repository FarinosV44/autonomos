/** Fecha de hoy en España peninsular (AAAA-MM-DD), no en UTC. Los plazos de la AEAT van por fecha española. */
export function madridIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Instante UTC (ISO) en que empezó el mes en curso en Europe/Madrid, con el desfase real (CET/CEST) de ese momento. */
export function madridMonthStartIso(now = new Date()): string {
  const [y, m] = madridIso(now).split("-").map(Number);
  const local = Date.UTC(y, m - 1, 1);
  const offsetMin = (t: number): number => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t));
    const g = (k: string) => Number(parts.find((p) => p.type === k)!.value);
    return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - t) / 60000;
  };
  let t = local - offsetMin(local) * 60000;
  t = local - offsetMin(t) * 60000;
  return new Date(t).toISOString();
}
