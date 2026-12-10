import { describe, expect, it } from "vitest";

import { formatPricePerSqft, pricePerSqft } from "./pricePerSqft";

describe("pricePerSqft", () => {
  it("divides a sale price by the listing's own area", () => {
    expect(formatPricePerSqft({ purpose: "sale", price: "7500000", area: "1100" })).toBe("₹6,818 / sq.ft");
  });

  it("gives monthly rent per sq.ft for rentals", () => {
    expect(formatPricePerSqft({ purpose: "rent", price: 25000, area: 1000 })).toBe("₹25 / sq.ft / month");
    expect(pricePerSqft({ purpose: "rent", price: 25500, area: 1000 }).rate).toBe(25.5);
  });

  it("shows nothing without an area or for lease / personal use", () => {
    expect(pricePerSqft({ purpose: "sale", price: 100, area: 0 })).toBeNull();
    expect(pricePerSqft({ purpose: "lease", price: 100, area: 10 })).toBeNull();
    expect(pricePerSqft({ purpose: "use", price: 100, area: 10 })).toBeNull();
  });
});
