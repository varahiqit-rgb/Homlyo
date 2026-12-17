import { describe, expect, it } from "vitest";

import { formatPhone, telHref, toE164 } from "./telLink";

describe("Call links dial the intended number", () => {
  it("an Indian enquiry number stored as 10 digits gets +91", () => {
    expect(telHref("9876543210")).toBe("tel:+919876543210");
    expect(formatPhone("9876543210")).toBe("+91 98765 43210");
  });

  it("a foreign number stored without its + gets it back (was dialled as a local number)", () => {
    expect(telHref("447911123456")).toBe("tel:+447911123456");
    expect(telHref("12025550123")).toBe("tel:+12025550123");
    expect(telHref("919876543210")).toBe("tel:+919876543210");
  });

  it("keeps an already international number, however it was typed", () => {
    expect(telHref("+91 98765-43210")).toBe("tel:+919876543210");
    expect(telHref("+44 7911 123456")).toBe("tel:+447911123456");
  });

  it("drops the Indian trunk 0", () => {
    expect(telHref("09876543210")).toBe("tel:+919876543210");
  });

  it("makes no link for something that can't be dialled reliably", () => {
    for (const bad of ["", null, undefined, "12345", "n/a", "+123"]) {
      expect(toE164(bad)).toBe("");
      expect(telHref(bad)).toBe("");
    }
    expect(formatPhone("12345")).toBe("12345");
  });
});
