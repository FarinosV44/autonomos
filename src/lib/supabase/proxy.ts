import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "./config";

/**
 * Primera barrera de las áreas privadas (adaptado de mobility-european-work): refresca las
 * cookies de sesión y redirige a /acceso/ si no hay usuario. Los permisos, la MFA del
 * personal y el aislamiento se comprueban SIEMPRE en servidor y en RLS, no aquí.
 */
export async function privateAreaProxy(request: NextRequest, opts: { redirectAnonymous?: boolean } = {}): Promise<NextResponse> {
  // /admin pasa redirectAnonymous: false: sin sesión no se redirige (delataría la ruta), la página responde 404.
  const redirectAnonymous = opts.redirectAnonymous ?? true;
  const config = supabaseConfig();
  const redirectTo = (path: string) => {
    const url = new URL(request.url);
    url.pathname = path;
    url.search = path === "/acceso/" ? `?next=${encodeURIComponent(request.nextUrl.pathname)}` : "";
    return privateHeaders(NextResponse.redirect(url.toString(), 307));
  };
  if (!config) return redirectAnonymous ? redirectTo("/acceso/") : privateHeaders(NextResponse.next({ request }));

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.anonKey, {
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
  const { data } = await supabase.auth.getUser();
  if (!data.user && !redirectAnonymous) return privateHeaders(response);
  if (!data.user) {
    const redirect = redirectTo("/acceso/");
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return privateHeaders(response);
}

function privateHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
