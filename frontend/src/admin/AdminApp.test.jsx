import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./adminApi", () => ({ getAdminMe: vi.fn() }));
vi.mock("./pages/AdminUsers", () => ({ default: () => <div>USERS PAGE</div> }));
vi.mock("../api/authApi", async (importOriginal) => ({
  ...(await importOriginal()),
  fetchMe: vi.fn().mockResolvedValue(null),
}));

import AdminApp from "./AdminApp";
import { AuthProvider } from "../auth/AuthContext";
import { getAdminMe } from "./adminApi";

const renderAdmin = (navigateTo) =>
  render(
    <AuthProvider>
      <AdminApp page="admin/users" navigateTo={navigateTo} />
    </AuthProvider>
  );

const apiError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

beforeEach(() => vi.clearAllMocks());

describe("AdminApp server-side access confirmation", () => {
  it("renders the admin shell and page once the server confirms admin access", async () => {
    getAdminMe.mockResolvedValueOnce({ id: 1, is_superuser: false, permissions: {} });
    renderAdmin(vi.fn());
    expect(await screen.findByText("USERS PAGE")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Admin" })).toBeTruthy();
    expect(document.querySelector(".adm-topbar__role")?.textContent).toBe("Administrator");
  });

  it("redirects to the user dashboard when the server answers 403 (e.g. demoted)", async () => {
    getAdminMe.mockRejectedValueOnce(apiError(403));
    const navigateTo = vi.fn();
    renderAdmin(navigateTo);
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("dashboard"));
    expect(screen.queryByText("USERS PAGE")).toBeNull();
  });

  it("never renders admin content after a 401 (expired / invalid token)", async () => {
    getAdminMe.mockRejectedValueOnce(apiError(401));
    renderAdmin(vi.fn());
    await screen.findByText("Redirecting...");
    expect(screen.queryByText("USERS PAGE")).toBeNull();
  });

  it("shows a retryable error on a network failure instead of admin content", async () => {
    getAdminMe.mockRejectedValueOnce(new Error("Unable to connect to the server."));
    renderAdmin(vi.fn());
    expect(await screen.findByText("Something went wrong")).toBeTruthy();
    expect(screen.queryByText("USERS PAGE")).toBeNull();
  });
});
