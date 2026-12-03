import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

import {
  getPhoneChannel,
  loginUser,
  rememberPhoneChannel,
  requestLoginOtp,
  resendPhoneOTP,
  verifyLoginOtp,
  verifyOTP,
} from "./authApi";
import { STORAGE_KEYS } from "../utils/constants";

const json = (status, body) =>
  Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  );

const SESSION = {
  access: "acc",
  refresh: "ref",
  user: { name: "Asha", email: "asha@example.com", role: "user" },
};

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const bodyOf = (fetchMock) => JSON.parse(fetchMock.mock.calls[0][1].body);

describe("mobile sign-in API", () => {
  it("requests a code without credentials and stores nothing", async () => {
    const fetchMock = vi.fn(() => json(200, { detail: "If this number…", channel: "whatsapp" }));
    vi.stubGlobal("fetch", fetchMock);
    await requestLoginOtp({ mobile: "+6591234567", country: "SG", channel: "whatsapp" });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/accounts\/login\/otp\/request\/$/);
    expect(bodyOf(fetchMock)).toEqual({ mobile: "+6591234567", country: "SG", channel: "whatsapp" });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(window.localStorage.getItem(STORAGE_KEYS.access)).toBeNull();
  });

  it("stores the session exactly like e-mail sign-in", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json(200, SESSION)));
    await verifyLoginOtp({ mobile: "+6591234567", country: "SG", otp: "123456" });
    const otpSession = { ...window.localStorage };

    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(() => json(200, SESSION)));
    await loginUser("asha@example.com", "pw");
    expect({ ...window.localStorage }).toEqual(otpSession);
    expect(otpSession[STORAGE_KEYS.access]).toBe("acc");
    expect(otpSession[STORAGE_KEYS.refresh]).toBe("ref");
  });

  it("stores nothing when the code is wrong", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json(400, { detail: "The code is invalid or has expired." })));
    await expect(
      verifyLoginOtp({ mobile: "+6591234567", country: "SG", otp: "000000" })
    ).rejects.toThrow(/invalid or has expired/);
    expect(window.localStorage.getItem(STORAGE_KEYS.access)).toBeNull();
  });
});

describe("registration phone-code channel", () => {
  it("defaults to SMS and remembers WhatsApp", () => {
    expect(getPhoneChannel()).toBe("sms");
    rememberPhoneChannel("whatsapp");
    expect(getPhoneChannel()).toBe("whatsapp");
    rememberPhoneChannel("anything-else");
    expect(getPhoneChannel()).toBe("sms");
  });

  it("sends the chosen channel with the e-mail code and with a resend", async () => {
    const fetchMock = vi.fn(() => json(200, { next: "phone" }));
    vi.stubGlobal("fetch", fetchMock);
    await verifyOTP("a@example.com", "123456", "whatsapp");
    expect(bodyOf(fetchMock)).toEqual({ email: "a@example.com", otp: "123456", phone_channel: "whatsapp" });

    fetchMock.mockClear();
    await resendPhoneOTP("a@example.com", "sms");
    expect(bodyOf(fetchMock)).toEqual({ email: "a@example.com", channel: "sms" });
  });

  it("keeps the original request shape when no channel is given", async () => {
    const fetchMock = vi.fn(() => json(200, { next: "login" }));
    vi.stubGlobal("fetch", fetchMock);
    await verifyOTP("a@example.com", "123456");
    expect(bodyOf(fetchMock)).toEqual({ email: "a@example.com", otp: "123456" });
  });
});
