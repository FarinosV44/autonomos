import { defineConfig } from "vitest/config";
import path from "node:path";

const r = (p: string) => path.resolve(import.meta.dirname, p);

export default defineConfig({
  resolve: {
    alias: {
      "@cuadra/tax-engine": r("packages/tax-engine/src/index.ts"),
      "@cuadra/fiscal-knowledge": r("packages/fiscal-knowledge/src/index.ts"),
      "@cuadra/shared": r("packages/shared/src/index.ts"),
      "@": r("src"),
      "server-only": r("tests/unit/empty.ts"),
    },
  },
  // Entorno de cobro bien configurado por defecto (sin tipo de IVA no se cobra: checkout.ts, requireTaxRate; hay prueba propia).
  test: { include: ["tests/unit/**/*.test.ts", "packages/**/*.test.ts"], env: { STRIPE_TAX_RATE_IVA: "txr_test_iva" } },
});
