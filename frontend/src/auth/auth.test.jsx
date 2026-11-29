import { render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { AuthProvider } from "./AuthContext";
import RequireAuth from "../components/common/ProtectedRoute";
import { STORAGE_KEYS, AUTH_LOGOUT_EVENT } from "../utils/constants";

// Mock the API layer used by AuthContext.
vi.mock("../api/authApi", async () => {
  return {
    fetchMe: vi.fn(),
    loginUser: vi.fn(),
    logoutUser: vi.fn(),
    getStoredUser: () => ({ name: "", email: "", role: "user" }),
  };
});
vi.mock("../api/api", async () => ({
  getAccessToken: () => window.localStorage.getItem("access_token"),
}));

import { fetchMe } from "../api/authApi";

const Protected = ({ navigateTo, roles }) => (
  <AuthProvider>
    <RequireAuth navigateTo={navigateTo} roles={roles}>
      <div>SECRET CONTENT</div>
    </RequireAuth>
  </AuthProvider>
);

describe("RequireAuth guard", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it("redirects to login when there is no session", async () => {
    const navigateTo = vi.fn();
    render(<Protected navigateTo={navigateTo} />);

    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("login"));
    expect(screen.queryByText("SECRET CONTENT")).toBeNull();
  });

  it("redirects to login when the stored token is rejected by the backend", async () => {
    window.localStorage.setItem("access_token", "tampered");
    window.localStorage.setItem(STORAGE_KEYS.isLoggedIn, "true");
    fetchMe.mockRejectedValueOnce(new Error("401"));

    const navigateTo = vi.fn();
    render(<Protected navigateTo={navigateTo} />);

    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("login"));
    expect(screen.queryByText("SECRET CONTENT")).toBeNull();
  });

  it("renders protected content for a verified session", async () => {
    window.localStorage.setItem("access_token", "good");
    fetchMe.mockResolvedValueOnce({
      id: 1, name: "Dan", email: "d@example.com", role: "user", is_verified: true,
    });

    const navigateTo = vi.fn();
    render(<Protected navigateTo={navigateTo} />);

    await waitFor(() =>
      expect(screen.getByText("SECRET CONTENT")).toBeTruthy()
    );
    expect(navigateTo).not.toHaveBeenCalledWith("login");
  });

  it("blocks a role the page does not allow", async () => {
    window.localStorage.setItem("access_token", "good");
    fetchMe.mockResolvedValueOnce({
      id: 2, name: "User", email: "u@example.com", role: "user", is_verified: true,
    });

    const navigateTo = vi.fn();
    render(<Protected navigateTo={navigateTo} roles={["admin"]} />);

    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("dashboard"));
    expect(screen.queryByText("SECRET CONTENT")).toBeNull();
  });

  it("drops the session when a forced-logout event fires", async () => {
    window.localStorage.setItem("access_token", "good");
    fetchMe.mockResolvedValueOnce({
      id: 3, name: "X", email: "x@example.com", role: "user", is_verified: true,
    });

    const navigateTo = vi.fn();
    render(<Protected navigateTo={navigateTo} />);
    await waitFor(() => expect(screen.getByText("SECRET CONTENT")).toBeTruthy());

    window.dispatchEvent(new CustomEvent(AUTH_LOGOUT_EVENT));

    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("login"));
  });
});
