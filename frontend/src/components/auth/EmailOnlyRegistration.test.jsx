// Registration and verification with phone OTP switched off - the default
// (PHONE_OTP_VERIFICATION_ENABLED = false) while no real SMS/WhatsApp
// provider is configured. The mobile number stays required and is sent to
// the server; only the e-mail code is asked for. The SMS/WhatsApp screens
// are covered with the flag on in InternationalAuth.test.jsx.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";

const api = vi.hoisted(() => ({
  registerUser: vi.fn(),
  verifyOTP: vi.fn(),
  verifyPhoneOTP: vi.fn(),
  resendOTP: vi.fn(),
  resendPhoneOTP: vi.fn(),
  getVerificationStep: vi.fn(() => "email"),
  getPhoneChannel: vi.fn(() => "sms"),
  rememberPhoneChannel: vi.fn(),
  getOtpChannels: vi.fn(() => Promise.resolve({ sms: true, whatsapp: true })),
}));
vi.mock("../../api/authApi", () => api);

import Register from "./Register/Register";
import VerifyOTP from "./VerifyOTP/VerifyOTP";
import { PHONE_OTP_VERIFICATION_ENABLED } from "../../utils/constants";

beforeAll(() => {
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset?.());
  api.getVerificationStep.mockReturnValue("email");
  api.getPhoneChannel.mockReturnValue("sms");
  api.getOtpChannels.mockResolvedValue({ sms: true, whatsapp: true });
  window.localStorage.setItem("verification_email", "asha@example.com");
});

afterEach(() => {
  vi.useRealTimers();
});

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

const fillValidForm = () => {
  fill("Full name", "Asha Rao");
  fill("Email address", "asha@example.com");
  fill("Mobile number", "+44 7400 123456");
  fill("Password", "Str0ngPassw0rd!");
};

it("phone OTP verification is off by default", () => {
  expect(PHONE_OTP_VERIFICATION_ENABLED).toBe(false);
});

describe("Register - e-mail OTP only", () => {
  it("asks for name, email, mobile number with country code, and password", () => {
    render(<Register navigateTo={vi.fn()} />);
    expect(screen.getByLabelText("Full name")).toBeTruthy();
    expect(screen.getByLabelText("Email address")).toBeTruthy();
    expect(screen.getByLabelText("Mobile number")).toBeTruthy();
    // The country-code selector of the phone input (India by default).
    expect(screen.getByRole("button", { name: /India \+91/ })).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });

  it("does not show any SMS or WhatsApp verification choice", () => {
    render(<Register navigateTo={vi.fn()} />);
    expect(screen.queryByRole("group", { name: /verify my mobile number by/i })).toBeNull();
    // The only radios are the Buyer/Owner vs Agent/Builder account type.
    expect(screen.queryAllByRole("radio", { name: /sms|whatsapp|text message/i })).toHaveLength(0);
    expect(screen.queryByText(/whatsapp/i)).toBeNull();
    expect(screen.queryByText(/send a verification code to this number/i)).toBeNull();
    expect(api.getOtpChannels).not.toHaveBeenCalled();
  });

  it("sends the mobile number in E.164 with its country and goes to the email code", async () => {
    api.registerUser.mockResolvedValue({ detail: "ok" });
    const navigateTo = vi.fn();
    render(<Register navigateTo={navigateTo} />);
    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("verify-otp"));
    expect(api.registerUser).toHaveBeenCalledWith({
      name: "Asha Rao",
      email: "asha@example.com",
      mobile: "+447400123456",
      country: "GB",
      password: "Str0ngPassw0rd!",
    });
    expect(api.rememberPhoneChannel).not.toHaveBeenCalled();
  });

  it("still requires the mobile number", async () => {
    render(<Register navigateTo={vi.fn()} />);
    fill("Full name", "Asha Rao");
    fill("Email address", "asha@example.com");
    fill("Password", "Str0ngPassw0rd!");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Enter your mobile number.")).toBeTruthy();
    expect(api.registerUser).not.toHaveBeenCalled();
  });

  it("rejects a mobile number that is invalid for the selected country", async () => {
    render(<Register navigateTo={vi.fn()} />);
    fill("Full name", "Asha Rao");
    fill("Email address", "asha@example.com");
    fill("Mobile number", "12345");
    fill("Password", "Str0ngPassw0rd!");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText(/doesn't look right for the selected country/)).toBeTruthy();
    expect(api.registerUser).not.toHaveBeenCalled();
  });

  it("shows the server's mobile number error next to the field", async () => {
    api.registerUser.mockRejectedValue(Object.assign(new Error("Please correct the highlighted fields."), {
      status: 400,
      data: { errors: { mobile: ["Enter a valid mobile number."] } },
    }));
    const navigateTo = vi.fn();
    render(<Register navigateTo={navigateTo} />);
    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Enter a valid mobile number.")).toBeTruthy();
    expect(navigateTo).not.toHaveBeenCalled();
  });
});

describe("VerifyOTP - e-mail OTP only", () => {
  it("shows only the email step, with no SMS/WhatsApp step or progress bar", () => {
    render(<VerifyOTP navigateTo={vi.fn()} />);
    expect(screen.getByText("Verify your email")).toBeTruthy();
    expect(screen.getByText("Enter the 6-digit code we emailed you")).toBeTruthy();
    expect(screen.queryByText(/step 1 of 2/i)).toBeNull();
    expect(screen.queryByRole("list", { name: "Verification progress" })).toBeNull();
    expect(screen.queryByText(/whatsapp|sms/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Resend email code" })).toBeTruthy();
    expect(api.getOtpChannels).not.toHaveBeenCalled();
  });

  it("ignores a stored phone step and still asks for the email code", () => {
    api.getVerificationStep.mockReturnValue("phone");
    render(<VerifyOTP navigateTo={vi.fn()} />);
    expect(screen.getByText("Verify your email")).toBeTruthy();
    expect(screen.queryByText(/verify your mobile number/i)).toBeNull();
  });

  it("completes registration with the email code and goes to login", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.verifyOTP.mockResolvedValue({
      detail: "Account verified successfully. You can now log in.",
      next: "login",
      verification: { is_verified: true, pending: [] },
    });
    const navigateTo = vi.fn();
    render(<VerifyOTP navigateTo={navigateTo} />);
    fireEvent.change(screen.getByLabelText("6-digit email verification code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByText(/You can now log in/)).toBeTruthy();
    expect(api.verifyOTP.mock.calls[0].slice(0, 2)).toEqual(["asha@example.com", "123456"]);
    vi.advanceTimersByTime(1600);
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("login"));
    expect(api.verifyPhoneOTP).not.toHaveBeenCalled();
    expect(api.resendPhoneOTP).not.toHaveBeenCalled();
  });

  it("never opens an SMS screen, even if the server asks for a phone code", async () => {
    api.verifyOTP.mockResolvedValue({ detail: "Email verified.", next: "phone", sms_sent: true });
    const navigateTo = vi.fn();
    render(<VerifyOTP navigateTo={navigateTo} />);
    fireEvent.change(screen.getByLabelText("6-digit email verification code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByText(/mobile verification, which isn't available yet/)).toBeTruthy();
    expect(screen.getByText("Verify your email")).toBeTruthy();
    expect(screen.queryByText(/verify your mobile number/i)).toBeNull();
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it("shows the server's error for a wrong email code", async () => {
    api.verifyOTP.mockRejectedValue(Object.assign(
      new Error("The code is invalid or has expired. Please request a new one."), { status: 400 }
    ));
    const navigateTo = vi.fn();
    render(<VerifyOTP navigateTo={navigateTo} />);
    fireEvent.change(screen.getByLabelText("6-digit email verification code"), {
      target: { value: "000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/invalid or has expired/);
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it("resends the email code", async () => {
    api.resendOTP.mockResolvedValue({ detail: "A new code has been sent." });
    render(<VerifyOTP navigateTo={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Resend email code" }));
    await waitFor(() => expect(api.resendOTP).toHaveBeenCalledWith("asha@example.com"));
    expect(api.resendPhoneOTP).not.toHaveBeenCalled();
  });
});
