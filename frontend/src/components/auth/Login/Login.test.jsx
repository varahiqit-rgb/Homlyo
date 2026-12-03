import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

const login = vi.hoisted(() => vi.fn());
const loginWithOtp = vi.hoisted(() => vi.fn());
vi.mock("../../../auth/AuthContext", () => ({ useAuth: () => ({ login, loginWithOtp }) }));
const api = vi.hoisted(() => ({
  rememberVerification: vi.fn(),
  rememberPhoneChannel: vi.fn(),
  getOtpChannels: vi.fn(),
  requestLoginOtp: vi.fn(),
}));
vi.mock("../../../api/authApi", () => api);

import Login from "./Login";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

const ADMIN = { is_verified: true, can_access_admin_panel: true, role: "admin" };
const USER = { is_verified: true, can_access_admin_panel: false, role: "user" };

const signIn = () => {
  fireEvent.change(screen.getByLabelText(/email address/i), {
    target: { value: "buyer@example.com" },
  });
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { value: "correct horse battery" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
};

beforeEach(() => {
  window.sessionStorage.clear();
  login.mockReset();
  loginWithOtp.mockReset();
  Object.values(api).forEach((fn) => fn.mockReset());
  login.mockResolvedValue({ user: { is_verified: true } });
  api.getOtpChannels.mockResolvedValue({ sms: true, whatsapp: true });
});

describe("Login - where a successful sign-in lands", () => {
  it("goes to the dashboard by default", async () => {
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    signIn();
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("dashboard"));
  });

  it("returns to the page a sign-in prompt was guarding, once", async () => {
    // Set by useRequireAuth when a guest hits a gated action (e.g. the
    // Home Page search or "View Details").
    window.sessionStorage.setItem("homlyo_redirect_after_login", "properties");
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    signIn();
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("properties"));
    expect(navigateTo).not.toHaveBeenCalledWith("dashboard");
    expect(window.sessionStorage.getItem("homlyo_redirect_after_login")).toBeNull();
  });

  it("still sends unverified accounts to verification first", async () => {
    window.sessionStorage.setItem("homlyo_redirect_after_login", "properties");
    login.mockResolvedValue({ user: { is_verified: false, email_verified: false } });
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    signIn();
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("verify-otp"));
    // The remembered page survives until the account can actually sign in.
    expect(window.sessionStorage.getItem("homlyo_redirect_after_login")).toBe("properties");
  });

  it("sends Admin Dashboard accounts to /admin/dashboard", async () => {
    login.mockResolvedValue({ user: ADMIN });
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    signIn();
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("admin/dashboard"));
  });

  it("sends an admin back to the admin page they originally opened", async () => {
    window.sessionStorage.setItem("homlyo_admin_redirect", "admin/users");
    login.mockResolvedValue({ user: ADMIN });
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    signIn();
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("admin/users"));
  });

  it("never sends a normal user to the Admin Dashboard", async () => {
    window.sessionStorage.setItem("homlyo_admin_redirect", "admin/users");
    // A client-side role claim alone is not enough: only the server's flag counts.
    login.mockResolvedValue({ user: { ...USER, role: "admin" } });
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    signIn();
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("dashboard"));
    expect(navigateTo).not.toHaveBeenCalledWith(expect.stringMatching(/^admin\//));
  });

  it("an unverified account from e-mail sign-in gets its phone code by SMS", async () => {
    login.mockRejectedValue(Object.assign(new Error("unverified"), {
      status: 403,
      data: { code: "account_unverified", verification: { pending: ["phone"] }, phone_channel: "sms" },
    }));
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    signIn();
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("verify-otp"));
    expect(api.rememberPhoneChannel).toHaveBeenCalledWith("sms");
  });
});

// Mobile OTP (SMS) and WhatsApp OTP sign-in are intentionally hidden in the
// frontend: only Email + Password is offered. The backend endpoints and
// their tests (backend/accounts/test_phone_otp.py) and the API client tests
// (src/api/authApi.test.js) still cover the OTP sign-in flow itself.
describe("Login - only Email + Password is offered", () => {
  it("shows the email and password form with a Sign in button", () => {
    render(<Login navigateTo={vi.fn()} />);
    expect(screen.getByLabelText(/email address/i).getAttribute("type")).toBe("email");
    expect(screen.getByLabelText(/^password$/i).getAttribute("type")).toBe("password");
    expect(screen.getByRole("button", { name: /^sign in$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Forgot password?" })).toBeTruthy();
  });

  it("does not show Mobile OTP or WhatsApp OTP options anywhere", () => {
    render(<Login navigateTo={vi.fn()} />);
    // No method selector at all.
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    // No OTP option, by role or by visible text.
    expect(screen.queryByRole("button", { name: /mobile otp|whatsapp|send code/i })).toBeNull();
    expect(screen.queryByText(/mobile otp/i)).toBeNull();
    expect(screen.queryByText(/whatsapp/i)).toBeNull();
    // No phone-number or one-time-code fields.
    expect(screen.queryByLabelText(/mobile number/i)).toBeNull();
    expect(screen.queryByLabelText(/sign-in code/i)).toBeNull();
  });

  it("never asks the server about OTP sign-in", async () => {
    render(<Login navigateTo={vi.fn()} />);
    signIn();
    await waitFor(() => expect(login).toHaveBeenCalledWith("buyer@example.com", "correct horse battery"));
    expect(api.getOtpChannels).not.toHaveBeenCalled();
    expect(api.requestLoginOtp).not.toHaveBeenCalled();
    expect(loginWithOtp).not.toHaveBeenCalled();
  });

  it("still links to password reset", () => {
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(navigateTo).toHaveBeenCalledWith("forgot-password");
  });

  it("shows the server's error for wrong credentials and stays signed out", async () => {
    login.mockRejectedValue(Object.assign(new Error("Invalid email or password."), { status: 401 }));
    const navigateTo = vi.fn();
    render(<Login navigateTo={navigateTo} />);
    signIn();
    expect((await screen.findByRole("alert")).textContent).toMatch(/Invalid email or password/);
    expect(navigateTo).not.toHaveBeenCalled();
  });
});
