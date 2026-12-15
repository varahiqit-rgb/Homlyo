import { describe, it, expect } from "vitest";
import { displayLabel } from "./displayLabel";

describe("displayLabel (backend choice labels -> sentence case)", () => {
  it.each([
    ["Inspection Scheduled", "Inspection scheduled"],
    ["Inspection In Progress", "Inspection in progress"],
    ["Assessment Requested", "Assessment requested"],
    ["Payment Pending", "Payment pending"],
    ["Payment Failed", "Payment failed"],
    ["Not Eligible", "Not eligible"],
    ["Security Executive", "Security executive"],
    ["Independent House", "Independent house"],
    ["Warehouse / Godown", "Warehouse / godown"],
    ["Shop / Showroom", "Shop / showroom"],
    ["Property Ownership Document", "Property ownership document"],
    ["Owner Identity Proof", "Owner identity proof"],
    ["Residential House / Apartment", "Residential house / apartment"],
    ["Property Protection Plan", "Property Protection plan"],
    ["Property Protection Plans", "Property Protection plans"],
    ["Property Verification", "Property Verification"],
    ["Semi-Furnished", "Semi-furnished"],
    ["North-East", "North-east"],
    ["RERA Certificate", "RERA certificate"],
    ["UPI Payment Failed", "UPI payment failed"],
    ["Not requested", "Not requested"],
    ["Real-estate agent", "Real-estate agent"],
    ["HOMLYO Support", "HOMLYO support"],
  ])("%s -> %s", (input, expected) => {
    expect(displayLabel(input)).toBe(expected);
  });

  it("leaves empty values alone so `label || fallback` still works", () => {
    expect(displayLabel(undefined)).toBeUndefined();
    expect(displayLabel("")).toBe("");
    expect(displayLabel(null)).toBeNull();
  });
});
