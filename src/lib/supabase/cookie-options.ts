import type { CookieOptionsWithName } from "@supabase/ssr";

/**
 * Atributos de las cookies de sesión de Supabase, iguales en servidor, proxy y navegador.
 * `secure` en producción (el navegador las envía solo por HTTPS; en local, http://localhost, se deja sin él).
 * Sin `httpOnly` a propósito: el cliente del navegador (supabase-js) lee la sesión de la cookie (MFA, cierre de sesión).
 * Sin `maxAge` propio: se conserva el de la biblioteca (400 días, el máximo que admite Chrome).
 */
export const SESSION_COOKIE_OPTIONS: CookieOptionsWithName = {
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
};
