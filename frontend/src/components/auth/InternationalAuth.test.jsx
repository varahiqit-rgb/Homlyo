import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

const api = vi.hoisted(() => ({
  registerUser: vi.fn(),
  verifyOTP: vi.fn(),
  verifyPhoneOTP: vi.fn(),
  resendOTP: vi.fn(),
  resendPhoneOTP: vi.fn(),
  getVerificationStep: vi.fn(() => "email"),
}));
vi.mock("../../api/authApi", () => api);

import Register from "./Register/Register";
import VerifyOTP from "./VerifyOTP/VerifyOTP";

beforeAll(() => {
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset?.());
  api.getVerificationStep.mockReturnValue("email");
  window.localStorage.setItem("verification_email", "nri@example.com");
});

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Register (international)", () => {
  it("sends the number in E.164 with its country", async () => {
    api.registerUser.mockResolvedValue({ detail: "ok" });
    const navigateTo = vi.fn();
    render(<Register navigateTo={navigateTo} />);
    fill("Full name", "Asha Rao");
    fill("Email address", "asha@example.co.uk");
    fill("Mobile number", "+44 7400 123456");
    fill("Password", "Str0ngPassw0rd!");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("verify-otp"));
    expect(api.registerUser).toHaveBeenCalledWith(
      expect.objectContaining({ mobile: "+447400123456", country: "GB", email: "asha@example.co.uk" })
    );
  });

  it("keeps India as the default and validates locally", async () => {
    render(<Register navigateTo={vi.fn()} />);
    expect(screen.getByRole("button", { name: /India \+91/ })).toBeTruthy();
    fill("Full name", "Ravi K");
    fill("Email address", "ravi@example.com");
    fill("Mobile number", "12345");
    fill("Password", "Str0ngPassw0rd!");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText(/doesn't look right for the selected country/)).toBeTruthy();
    expect(api.registerUser).not.toHaveBeenCalled();
  });

  it("shows the server's phone error next to the field", async () => {
    api.registerUser.mockRejectedValue(
      Object.assign(new Error("Invalid"), {
        status: 400,
        data: { detail: "Invalid", errors: { mobile: ["SMS verification is not available for this country yet."] } },
      })
    );
    render(<Register navigateTo={vi.fn()} />);
    fill("Full name", "Ravi K");
    fill("Email address", "ravi@example.com");
    fill("Mobile number", "9876543210");
    fill("Password", "Str0ngPassw0rd!");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText(/not available for this country/)).toBeTruthy();
  });
});

describe("VerifyOTP (email then SMS)", () => {
  it("moves from the email step to the SMS step, then to login", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.verifyOTP.mockResolvedValue({
      next: "phone", sms_sent: true, sms_simulated: false,
      verification: { phone_hint: "+44******3456" },
    });
    api.verifyPhoneOTP.mockResolvedValue({ detail: "Mobile number verified.", next: "login" });
    const navigateTo = vi.fn();
    render(<VerifyOTP navigateTo={navigateTo} />);

    expect(screen.getByRole("heading", { name: "Verify your email" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/email verification code/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));

    expect(await screen.findByRole("heading", { name: "Verify your mobile number" })).toBeTruthy();
    expect(screen.getByText("+44******3456")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/SMS verification code/i), { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify mobile number" }));

    await waitFor(() => expect(api.verifyPhoneOTP).toHaveBeenCalledWith("nri@example.com", "654321"));
    vi.advanceTimersByTime(2000);
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("login"));
    vi.useRealTimers();
  });

  it("says honestly when SMS is not available", async () => {
    api.verifyOTP.mockResolvedValue({
      next: "phone", sms_sent: false,
      sms_error: { code: "sms_unavailable", detail: "SMS verification is not available yet." },
      verification: {},
    });
    render(<VerifyOTP navigateTo={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/email verification code/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
    const msg = await screen.findByText(/SMS verification is not available yet/);
    expect(msg.textContent).not.toMatch(/We've sent a code/);
  });

  it("flags development mode instead of claiming delivery", async () => {
    api.verifyOTP.mockResolvedValue({ next: "phone", sms_sent: true, sms_simulated: true, verification: {} });
    render(<VerifyOTP navigateTo={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/email verification code/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByText(/Development mode: the SMS was not really sent/)).toBeTruthy();
  });
});
