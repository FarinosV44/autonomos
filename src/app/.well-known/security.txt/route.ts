import { connection } from "next/server";
import { securityTxt } from "@/server/security-txt";

/** RFC 9116: cómo avisarnos de una vulnerabilidad. Texto plano, UTF-8. */
export async function GET() {
  await connection(); // `Expires` se calcula en cada petición, no al compilar
  return new Response(securityTxt(), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
