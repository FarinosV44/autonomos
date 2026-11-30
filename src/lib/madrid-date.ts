/** Fecha de hoy en España peninsular (AAAA-MM-DD), no en UTC. Los plazos de la AEAT van por fecha española. */
export function madridIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
