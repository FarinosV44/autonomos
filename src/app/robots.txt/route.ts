import { connection } from "next/server";
import { SITE } from "@/content/site";
import { robotsTxt } from "@/server/robots";

export async function GET() {
  await connection(); // el entorno se lee en cada petición, no en el momento de compilar
  return new Response(robotsTxt(SITE.isProduction, SITE.url), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
