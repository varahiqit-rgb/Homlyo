import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(),
  verifyPasswordResetOtp: vi.fn(),
  confirmPasswordReset: vi.fn(),
}));
vi.mock("../../../api/authApi", () => api);

import ForgotPassword from "./ForgotPassword";
import ResetPassword from "../ResetPassword/ResetPassword";

const apiError = (message, status, data) => Object.assign(new Error(message), { status, data });

const enterEmail = (value = "owner@example.com") => {
  fireEvent.change(screen.getByLabelText(/email address/i), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: /^send code$/i }));
};
const enterCode = (value = "123456") => {
  fireEvent.change(screen.getByLabelText(/6-digit code/i), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: /^verify code$/i }));
};
const enterPassword = (pw = "BrandNew!987zz", confirm = pw) => {
  fireEvent.change(screen.getByLabelText(/^new password$/i), { target: { value: pw } });
  fireEvent.change(screen.getByLabelText(/confirm new password/i), { target: { value: confirm } });
  fireEvent.click(screen.getByRole("button", { name: /set new password/i }));
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.requestPasswordReset.mockResolvedValue({ detail: "ok", code_expiry_minutes: 5, resend_after: 60 });
  api.verifyPasswordResetOtp.mockResolvedValue({ reset_token: "tok-123" });
  api.confirmPasswordReset.mockResolvedValue({ detail: "ok" });
});

describe("Forgot password: email -> code -> new password", () => {
  it("completes the whole flow on one page and returns to sign in", async () => {
    const navigateTo = vi.fn();
    render(<ForgotPassword navigateTo={navigateTo} />);

    enterEmail(" Owner@Example.com ");
    await screen.findByLabelText(/6-digit code/i);
    expect(api.requestPasswordReset).toHaveBeenCalledWith("Owner@Example.com");
    expect(screen.getByText(/expires in 5 minutes/i)).toBeTruthy();
    // Resend waits for the server cooldown.
    expect(screen.getByRole("button", { name: /resend code in 60s/i }).disabled).toBe(true);

    enterCode("123456");
    await screen.findByLabelText(/^new password$/i);
    expect(api.verifyPasswordResetOtp).toHaveBeenCalledWith("Owner@Example.com", "123456");

    enterPassword();
    await screen.findByText(/your password has been updated successfully/i);
    expect(api.confirmPasswordReset).toHaveBeenCalledWith({
      token: "tok-123", newPassword: "BrandNew!987zz", confirmPassword: "BrandNew!987zz",
    });
    // No 404-prone redirect: the user chooses when to go to sign in.
    expect(navigateTo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /go to sign in/i }));
    expect(navigateTo).toHaveBeenCalledWith("login");
  });

  it("checks the email address before calling the server", () => {
    render(<ForgotPassword navigateTo={vi.fn()} />);
    enterEmail("not-an-email");
    expect(screen.getByRole("alert").textContent).toContain("Enter a valid email address.");
    expect(api.requestPasswordReset).not.toHaveBeenCalled();
  });

  it("shows the server's message for a wrong or expired code and stays on the code step", async () => {
    api.verifyPasswordResetOtp.mockRejectedValue(
      apiError("That code is incorrect or has expired. Check the latest email from HOMLYO, or request a new code.", 400),
    );
    render(<ForgotPassword navigateTo={vi.fn()} />);
    enterEmail();
    await screen.findByLabelText(/6-digit code/i);
    enterCode("000000");
    expect((await screen.findByRole("alert")).textContent).toMatch(/incorrect or has expired/i);
    expect(screen.getByLabelText(/6-digit code/i).value).toBe("");
  });

  it("asks for all six digits before verifying", async () => {
    render(<ForgotPassword navigateTo={vi.fn()} />);
    enterEmail();
    await screen.findByLabelText(/6-digit code/i);
    enterCode("12a4");
    expect(screen.getByRole("alert").textContent).toContain("Enter the 6-digit code from the email.");
    expect(api.verifyPasswordResetOtp).not.toHaveBeenCalled();
  });

  it("reports too many attempts", async () => {
    api.verifyPasswordResetOtp.mockRejectedValue(
      apiError("Too many incorrect attempts. Please request a new code.", 429),
    );
    render(<ForgotPassword navigateTo={vi.fn()} />);
    enterEmail();
    await screen.findByLabelText(/6-digit code/i);
    enterCode("999999");
    expect((await screen.findByRole("alert")).textContent).toMatch(/too many incorrect attempts/i);
  });

  it("validates the new password in the browser and shows server password rules", async () => {
    api.confirmPasswordReset.mockRejectedValue(
      apiError("This password is too common.", 400, { detail: "x", errors: { new_password: ["This password is too common."] } }),
    );
    render(<ForgotPassword navigateTo={vi.fn()} />);
    enterEmail();
    await screen.findByLabelText(/6-digit code/i);
    enterCode();
    await screen.findByLabelText(/^new password$/i);

    enterPassword("short");
    expect(screen.getByRole("alert").textContent).toMatch(/at least 10 characters/i);
    enterPassword("LongEnough123", "LongEnough124");
    expect(screen.getByRole("alert").textContent).toContain("The passwords do not match.");
    expect(api.confirmPasswordReset).not.toHaveBeenCalled();

    enterPassword("Password1234");
    expect((await screen.findByRole("alert")).textContent).toContain("This password is too common.");
  });

  it("sends the request only once on a double click", async () => {
    let resolve;
    api.requestPasswordReset.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<ForgotPassword navigateTo={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: "a@b.co" } });
    const btn = screen.getByRole("button", { name: /^send code$/i });
    fireEvent.click(btn);
    fireEvent.click(btn);
    resolve({});
    await screen.findByLabelText(/6-digit code/i);
    expect(api.requestPasswordReset).toHaveBeenCalledTimes(1);
  });
});

describe("Reset password link", () => {
  it("uses the token from the link and hides it from the address bar", async () => {
    window.history.replaceState(null, "", "/reset-password?token=link-tok");
    render(<ResetPassword navigateTo={vi.fn()} />);
    await waitFor(() => expect(window.location.search).toBe(""));
    enterPassword();
    await screen.findByText(/your password has been updated successfully/i);
    expect(api.confirmPasswordReset).toHaveBeenCalledWith(
      expect.objectContaining({ token: "link-tok" }),
    );
  });

  it("offers a new code when the link has no token", () => {
    window.history.replaceState(null, "", "/reset-password");
    const navigateTo = vi.fn();
    render(<ResetPassword navigateTo={navigateTo} />);
    fireEvent.click(screen.getByRole("button", { name: /request a new code/i }));
    expect(navigateTo).toHaveBeenCalledWith("forgot-password");
  });
});
