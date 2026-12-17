import { describe, expect, it } from "vitest";

import { priceSuffix, priceUnit } from "./priceUnit";

describe("priceUnit / priceSuffix", () => {
  it("keeps the monthly wording for rentals", () => {
    expect(priceUnit({ purpose: "rent" })).toBe("per month");
    expect(priceSuffix({ purpose: "rent", lease_duration_months: 12 })).toBe(" / month");
  });

  it("never calls a lease monthly", () => {
    expect(priceUnit({ purpose: "lease" })).toBe("lease amount");
    expect(priceSuffix({ purpose: "lease" })).toBe(" lease amount");
    expect(priceSuffix({ purpose: "lease" })).not.toMatch(/month/);
  });

  it("names the lease term when the lister gave one", () => {
    expect(priceUnit({ purpose: "lease", lease_duration_months: 36 })).toBe("lease amount for 36 months");
    expect(priceUnit({ purpose: "lease", lease_duration_months: "1" })).toBe("lease amount for 1 month");
    expect(priceUnit({ purpose: "lease", lease_duration_months: null })).toBe("lease amount");
    expect(priceUnit({ purpose: "lease", lease_duration_months: 0 })).toBe("lease amount");
  });

  it("adds nothing for sale or unknown purposes", () => {
    expect(priceSuffix({ purpose: "sale" })).toBe("");
    expect(priceSuffix({ purpose: "use" })).toBe("");
    expect(priceSuffix(null)).toBe("");
  });
});
