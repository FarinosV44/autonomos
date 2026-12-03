// Doble de GoTrue (Supabase Auth) para las pruebas e2e con E2E_AUTH_SERVERS=1: las acciones del servidor (alta, reenvío,
// recuperación) llaman a NEXT_PUBLIC_SUPABASE_URL desde Node, donde page.route no llega. Escucha en 127.0.0.1:54321 (la URL
// falsa de playwright.config.ts) y apunta cada llamada; GET /__calls las devuelve. Nunca guarda la contraseña.
import http from "node:http";

const PORT = Number(process.env.MOCK_GOTRUE_PORT ?? 54321);
const calls = [];

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  let body = "";
  req.on("data", (c) => {
    body += c;
    if (body.length > 64 * 1024) req.destroy();
  });
  req.on("end", () => {
    const send = (status, data) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (url.pathname === "/__calls") return send(200, calls);
    let json = {};
    try {
      json = body ? JSON.parse(body) : {};
    } catch {}
    calls.push({
      method: req.method,
      path: url.pathname,
      redirectTo: url.searchParams.get("redirect_to"),
      email: typeof json.email === "string" ? json.email : null,
      type: typeof json.type === "string" ? json.type : null,
      data: json.data ?? null,
      hasPassword: typeof json.password === "string" && json.password.length > 0,
      pkce: typeof json.code_challenge === "string",
    });
    if (req.method === "POST" && url.pathname === "/auth/v1/signup") {
      return send(200, { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", email: json.email, identities: [{}], user_metadata: json.data ?? {} });
    }
    if (req.method === "POST" && (url.pathname === "/auth/v1/resend" || url.pathname === "/auth/v1/recover")) return send(200, {});
    return send(400, { msg: "no simulado" });
  });
});

server.listen(PORT, "127.0.0.1", () => console.log(`mock-gotrue en ${PORT}`));
