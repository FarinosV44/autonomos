import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "./config";

/** `open`: exact paths reachable without a session; `openPrefixes`: whole subtrees (secure links). */
type Area = {
  login: string;
  setup: string;
  open: readonly string[];
  openPrefixes?: readonly string[];
};
const admin: Area = {
  login: "/admin/acceso/",
  setup: "/admin/no-configurado/",
  // Break-glass recovery (D-045) must be reachable without a session.
  open: ["/admin/emergencia/"],
};
/** Client portal (#84): the login and the invitation acceptance are reachable without a session. */
const portal: Area = {
  login: "/portal/acceso/",
  setup: "/portal/acceso/",
  open: ["/portal/invitacion/"],
  // S16-11: a client opens and accepts a proposal through its secure link, without an account.
  openPrefixes: ["/portal/presupuesto/"],
};

/**
 * /admin requests skip locale routing. Here the Supabase session cookies are refreshed (Server
 * Components cannot write cookies) and requests without a user get a real HTTP redirect to the
 * login. This is only the first fence: MFA, membership and permissions are enforced on the server
 * by requireAdmin() on every page and action.
 */
export function adminProxy(request: NextRequest): Promise<NextResponse> {
  return areaProxy(request, admin);
}

export function portalProxy(request: NextRequest): Promise<NextResponse> {
  return areaProxy(request, portal);
}

async function areaProxy(request: NextRequest, area: Area): Promise<NextResponse> {
  const LOGIN = area.login;
  const SETUP_BLOCKED = area.setup;
  const { pathname } = request.nextUrl;
  const config = supabaseConfig();
  const redirectTo = (path: string) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = "";
    return withAdminHeaders(NextResponse.redirect(url, 307));
  };

  if (!config)
    return pathname === SETUP_BLOCKED
      ? withAdminHeaders(NextResponse.next())
      : redirectTo(SETUP_BLOCKED);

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

  if (
    !data.user &&
    pathname !== LOGIN &&
    !area.open.includes(pathname) &&
    !(area.openPrefixes ?? []).some((p) => pathname.startsWith(p))
  ) {
    const redirect = redirectTo(LOGIN);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return withAdminHeaders(response);
}

function withAdminHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
