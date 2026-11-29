import { describe, it, expect, afterEach } from "vitest";

import {
  formatAppointment,
  formatConverted,
  formatDate,
  formatDateTime,
  formatINR,
  formatINRShort,
  todayInIndia,
} from "./format";
import { describePhone } from "./phone";
import { setDisplayCurrency, getDisplayCurrency, setSavedTimeZone } from "./preferences";

afterEach(() => setSavedTimeZone(""));

describe("money", () => {
  it("formats INR with Indian digit grouping", () => {
    expect(formatINR(5000000)).toBe("₹50,00,000");
    expect(formatINR(null)).toBe("₹0");
    expect(formatINRShort(12500000)).toBe("₹1.25 Cr");
    expect(formatINRShort(4500000)).toBe("₹45 L");
  });

  it("only converts with a usable rate and labels it as approximate", () => {
    expect(formatConverted(5000000, "USD", "0.012")).toBe("≈ $60,000");
    expect(formatConverted(5000000, "INR", "1")).toBe("");
    expect(formatConverted(5000000, "USD", undefined)).toBe("");
    expect(formatConverted(5000000, "USD", "-1")).toBe("");
  });

  it("display currency preference defaults to INR", () => {
    expect(getDisplayCurrency()).toBe("INR");
    setDisplayCurrency("GBP");
    expect(getDisplayCurrency()).toBe("GBP");
    setDisplayCurrency("INR");
    expect(getDisplayCurrency()).toBe("INR");
  });
});

describe("dates and time zones", () => {
  it("never shifts calendar dates across time zones", () => {
    setSavedTimeZone("America/Los_Angeles");
    expect(formatDate("2026-11-05")).toBe("05 Nov 2026");
  });

  it("shows timestamps in the user's chosen zone", () => {
    // 23:30 UTC on 4 Nov = 5 Nov in India, still 4 Nov in New York.
    setSavedTimeZone("Asia/Kolkata");
    expect(formatDate("2026-11-04T23:30:00Z")).toBe("05 Nov 2026");
    setSavedTimeZone("America/New_York");
    expect(formatDate("2026-11-04T23:30:00Z")).toBe("04 Nov 2026");
    expect(formatDateTime("2026-11-04T23:30:00Z")).toMatch(/EST|GMT-5/);
  });

  it("shows appointment slots in IST plus the viewer's local time", () => {
    setSavedTimeZone("Europe/London");
    const { primary, local } = formatAppointment("2026-11-05", "10:00:00", "11:00:00");
    expect(primary).toBe("10:00 – 11:00 IST");
    expect(local).toMatch(/04:30 (am|AM) – 05:30 (am|AM) GMT/);
  });

  it("skips the local equivalent for viewers in India", () => {
    setSavedTimeZone("Asia/Kolkata");
    expect(formatAppointment("2026-11-05", "10:00", "11:00").local).toBe("");
  });

  it("knows today's date in India", () => {
    // 20:00 UTC = 01:30 next day in India
    expect(todayInIndia(new Date("2026-11-04T20:00:00Z"))).toBe("2026-11-05");
  });
});

describe("phone numbers", () => {
  it("normalises Indian and international numbers to E.164", () => {
    expect(describePhone("IN", "98765 43210")).toMatchObject({ e164: "+919876543210", valid: true });
    expect(describePhone("GB", "07400 123456")).toMatchObject({ e164: "+447400123456", valid: true });
    expect(describePhone("AU", "0412 345 678")).toMatchObject({ e164: "+61412345678", valid: true });
    expect(describePhone("SG", "8123 4567")).toMatchObject({ e164: "+6581234567", valid: true });
  });

  it("rejects numbers that are wrong for the country", () => {
    expect(describePhone("IN", "12345").valid).toBe(false);
    expect(describePhone("GB", "98765 43210").valid).toBe(false);
    expect(describePhone("IN", "").valid).toBe(false);
  });
});
