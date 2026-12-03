import { SITE } from "@/content/site";
import { AUTH_TEMPLATE_NAMES, renderAuthTemplate, type AuthTemplateName } from "@/server/email/auth-templates";
import { EMAIL_KINDS, sampleEmail, type EmailKind } from "@/server/email/templates";

export const dynamic = "force-dynamic";

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

/**
 * Vista previa de los correos SIN sesión, con datos ficticios, para las pruebas end-to-end (que se pinten y no desborden a
 * 375 px). Solo con UI_PREVIEW=1 (lo fija playwright.config.ts) y nunca en producción; si no, 404.
 *   /vista-previa/correos/<tipo>/              HTML de un correo de la app (welcome, login_alert…)
 *   /vista-previa/correos/<tipo>/?formato=texto  su texto plano
 *   /vista-previa/correos/auth-<plantilla>/    plantilla de Supabase Auth (confirmation, recovery…), con sus variables sin sustituir
 */
export async function GET(req: Request, { params }: { params: Promise<{ tipo: string }> }) {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) return notFound();
  const tipo = (await params).tipo;
  const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };
  if (tipo.startsWith("auth-")) {
    const name = tipo.slice(5) as AuthTemplateName;
    if (!AUTH_TEMPLATE_NAMES.includes(name)) return notFound();
    return new Response(renderAuthTemplate(name), { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
  }
  if (!(EMAIL_KINDS as readonly string[]).includes(tipo)) return notFound();
  const email = sampleEmail(tipo as EmailKind, { baseUrl: new URL(req.url).origin });
  if (new URL(req.url).searchParams.get("formato") === "texto") {
    return new Response(email.text, { headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
  }
  return new Response(email.html, { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
}
