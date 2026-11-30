import { describe, expect, it } from "vitest";
import { effectivePlan, lookupKeyFor, normalizeStatus, planFromLookupKey } from "@/server/billing/plans";

describe("planes de Stripe", () => {
  it("lookup keys ida y vuelta", () => {
    expect(planFromLookupKey(lookupKeyFor("pro", "yearly"))).toBe("pro");
    expect(planFromLookupKey("digital_monthly")).toBe("digital");
    expect(planFromLookupKey("otro")).toBeNull();
    expect(lookupKeyFor("free", "monthly")).toBeNull();
  });
  it("solo da acceso de pago si está al corriente", () => {
    expect(effectivePlan("pro", "active")).toBe("pro");
    expect(effectivePlan("pro", "past_due")).toBe("free");
    expect(normalizeStatus("incomplete_expired")).toBe("canceled");
  });
});
