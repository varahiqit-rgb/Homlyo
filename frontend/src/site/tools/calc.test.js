import { describe, expect, it } from "vitest";

import { convertArea, inrWords, pricePerArea, rentalYield, stampDuty } from "./calc";

describe("calculators", () => {
  it("rental yield", () => {
    const y = rentalYield({ price: 6000000, monthlyRent: 20000, annualCosts: 24000, vacancyMonths: 1 });
    expect(y.gross).toBeCloseTo(4, 5);
    expect(y.net).toBeCloseTo((20000 * 11 - 24000) / 60000, 5);
  });

  it("area conversion", () => {
    expect(convertArea(1, "acre", "sqft")).toBe(43560);
    expect(convertArea(100, "sqyd", "sqft")).toBe(900);
    expect(convertArea(1, "hectare", "acre")).toBeCloseTo(2.4711, 3);
    expect(convertArea(1, "sqm", "sqft")).toBeCloseTo(10.7639, 3);
    expect(convertArea(-1, "sqft", "sqm")).toBeNull();
  });

  it("price per area", () => {
    expect(pricePerArea({ price: 9000000, area: 1200, targetArea: 1500 })).toEqual({ rate: 7500, targetPrice: 11250000 });
  });

  it("stamp duty uses the higher of agreement and guideline value, with a fee cap", () => {
    const s = stampDuty({ agreementValue: 5000000, guidelineValue: 6000000, dutyPct: 5, regPct: 1, regCap: 30000 });
    expect(s.base).toBe(6000000);
    expect(s.duty).toBe(300000);
    expect(s.registration).toBe(30000);
    expect(s.total).toBe(330000);
  });

  it("lakh / crore wording", () => {
    expect(inrWords(8540000)).toBe("₹85.4 lakh");
    expect(inrWords(12500000)).toBe("₹1.25 crore");
  });
});
