/** Texto comparable: sin tildes, en minúsculas y con los espacios juntos. */
export function normaliseText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
