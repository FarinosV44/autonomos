/**
 * Destino tras iniciar sesión: solo rutas del propio sitio. Se resuelve con el parser de URL
 * (el mismo que usa el navegador), así que trucos como "/%09/evil.com", "//evil.com" o
 * "/\\evil.com" no pueden sacar al usuario del dominio.
 */
const BASE = "https://cuadra.invalid";

export function safeNext(next: string | null | undefined, fallback = "/app/"): string {
  if (!next || !next.startsWith("/")) return fallback;
  let u: URL;
  try {
    u = new URL(next, BASE);
  } catch {
    return fallback;
  }
  if (u.origin !== BASE) return fallback;
  // La normalización puede producir "//host" (p. ej. "/./\\evil.com"): sería protocol-relative.
  if (u.pathname.startsWith("//")) return fallback;
  return `${u.pathname}${u.search}${u.hash}`;
}
