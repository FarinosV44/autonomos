import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3217);
const chrome = process.env.CI ? {} : { channel: "chrome" as const };

// Pruebas de acceso (tests/e2e/auth-google.spec.ts y acceso-correo.spec.ts): necesitan servidores con Supabase «configurado»
// (URL falsa en 127.0.0.1:54321, donde escucha el doble tests/e2e/mock-gotrue.mjs) y la bandera de Google activada y
// desactivada, en los puertos E2E_PORT+1 (ON) y E2E_PORT+2 (OFF): 3218 y 3219 por defecto. Se activan con E2E_AUTH_SERVERS=1 sobre una
// compilación hecha con NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY (ver docs/AUTH-GOOGLE.md).
// La bandera se lee en servidor en cada petición, por eso basta fijarla al arrancar cada servidor.
const authServers = process.env.E2E_AUTH_SERVERS === "1";
const authEnv = { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-de-prueba" };

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: true,
  workers: 2,
  timeout: 45_000,
  reporter: [["list"]],
  use: { baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${port}` },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...chrome } },
    { name: "mobile", use: { ...devices["Pixel 7"], ...chrome } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        // UI_PREVIEW=1 activa /vista-previa/escaner/ (componente de captura sin sesión, ver tests/e2e/documentos.spec.ts).
        { command: `npx next start -p ${port}`, port, reuseExistingServer: true, timeout: 60_000, env: { UI_PREVIEW: "1" } },
        ...(authServers
          ? [
              { command: `npx next start -p ${port + 1}`, port: port + 1, reuseExistingServer: true, timeout: 60_000, env: { ...authEnv, NEXT_PUBLIC_AUTH_GOOGLE_ENABLED: "true" } },
              { command: `npx next start -p ${port + 2}`, port: port + 2, reuseExistingServer: true, timeout: 60_000, env: { ...authEnv, NEXT_PUBLIC_AUTH_GOOGLE_ENABLED: "false" } },
              // Doble de GoTrue para las acciones del servidor (alta, reenvío, recuperación): tests/e2e/mock-gotrue.mjs.
              { command: "node tests/e2e/mock-gotrue.mjs", url: "http://127.0.0.1:54321/__calls", reuseExistingServer: true, timeout: 30_000 },
            ]
          : []),
      ],
});
