import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";
import { SESSION_COOKIE_OPTIONS } from "./cookie-options";
import { supabaseConfig } from "./config";
import { sessionMfaState } from "./mfa-session";

/**
 * Ruta fija (src/app/nf-404, siempre 404 y fuera de /admin) a la que se reescribe toda petición de /admin SIN sesión
 * (cualquier método): la respuesta es idéntica (mismo HTML y mismo árbol RSC) para cualquier ruta /admin/... de un anónimo.
 */
export const ADMIN_FIXED_404 = "/nf-404/";

/**
 * Primera barrera de las áreas privadas (adaptado de mobility-european-work): refresca las
 * cookies de sesión, redirige a /acceso/ si no hay usuario y, si el usuario tiene un factor TOTP verificado y su
 * sesión no es aal2 (aal del JWT verificado con getClaims), a /acceso/mfa/. Los permisos, la guarda de /admin y el
 * aislamiento se comprueban SIEMPRE también en servidor y en RLS, no solo aquí.
 *
 * /admin (`redirectAnonymous: false`) no redirige nunca (delataría la ruta): sin sesión reescribe a una 404 fija y
 * con sesión deja pasar a la guarda (requireAdmin), que decide.
 */
export async function privateAreaProxy(request: NextRequest, opts: { redirectAnonymous?: boolean } = {}): Promise<NextResponse> {
  const redirectAnonymous = opts.redirectAnonymous ?? true;
  const config = supabaseConfig();
  const redirectTo = (path: string, search: string) => {
    const url = new URL(request.url);
    url.pathname = path;
    url.search = search;
    return privateHeaders(NextResponse.redirect(url.toString(), 307));
  };
  const fixed404 = () => {
    const url = new URL(request.url);
    url.pathname = ADMIN_FIXED_404;
    url.search = "";
    return privateHeaders(NextResponse.rewrite(url, { request: { headers: request.headers } }));
  };
  if (!config) return redirectAnonymous ? redirectTo("/acceso/", loginNext(request)) : fixed404();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.anonKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet, headers) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  const state = await sessionMfaState(supabase);
  if (!state) {
    if (!redirectAnonymous) return fixed404();
    const redirect = redirectTo("/acceso/", loginNext(request));
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  // Segundo factor: con un TOTP verificado solo pasa una sesión aal2 (no basta lo que compruebe el navegador).
  if (redirectAnonymous && state.blocked) {
    const redirect = redirectTo("/acceso/mfa/", loginNext(request));
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return privateHeaders(response);
}

/** Consulta de /acceso/ y /acceso/mfa/: `next` con ruta Y query (p. ej. /app/plan/?plan=digital), saneado como ruta interna. */
export function loginNext(request: { nextUrl: { pathname: string; search: string } }): string {
  return `?next=${encodeURIComponent(safeNext(request.nextUrl.pathname + request.nextUrl.search))}`;
}

function privateHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
