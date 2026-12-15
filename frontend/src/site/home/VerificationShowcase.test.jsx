import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const auth = { isAuthenticated: false, user: null };
vi.mock("../../auth/AuthContext", () => ({ useAuth: () => auth }));

import VerificationShowcase from "./VerificationShowcase";

afterEach(() => {
  auth.isAuthenticated = false;
  auth.user = null;
  window.sessionStorage.clear();
  window.localStorage.clear();
});

const setup = () => {
  const navigateTo = vi.fn();
  const view = render(<VerificationShowcase navigateTo={navigateTo} />);
  return { navigateTo, ...view };
};

describe("Home page Property Verification section", () => {
  it("explains why, what is reviewed, what to prepare and how to request", () => {
    setup();
    expect(screen.getByRole("heading", { level: 2, name: /legal review of the papers/i })).toBeTruthy();
    for (const name of [/What HOMLYO reviews/, /What to prepare/, /How to request it/]) {
      expect(screen.getByRole("heading", { level: 3, name })).toBeTruthy();
    }
    // The states in the same words as the owner's dashboard.
    for (const state of ["Documents uploaded", "Verification requested", "Documents received", "Legal review in progress", "Decision", "Approved", "Not approved"]) {
      expect(screen.getAllByText(state).length).toBeGreaterThan(0);
    }
    // Required vs optional documents.
    expect(screen.getAllByText("Required")).toHaveLength(2);
    expect(screen.getAllByText("Optional").length).toBeGreaterThanOrEqual(3);
  });

  it("is honest about scope: optional, manual, not every listing", () => {
    const { container } = setup();
    const text = container.textContent;
    expect(text).toMatch(/Optional/);
    expect(text).toMatch(/not automatic/i);
    expect(text).toMatch(/does not search government or land records/i);
    expect(text).toMatch(/not a title guarantee/i);
    expect(text).toMatch(/A listing without the badge has not been reviewed/);
    // No invented integrations, statistics or blanket claims.
    expect(text).not.toMatch(/RERA/);
    expect(text).not.toMatch(/\d+\s?%|\d[\d,]*\+/);
    expect(text).not.toMatch(/all (listings|properties) (are )?verified/i);
  });

  it("guests get the sign-in prompt and are sent to Property Verification after signing in", () => {
    const { navigateTo } = setup();
    fireEvent.click(screen.getByRole("button", { name: /^Request verification$/ }));
    expect(navigateTo).not.toHaveBeenCalled();
    expect(screen.getByText("Sign in to request verification")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(navigateTo).toHaveBeenCalledWith("login");
    expect(JSON.stringify({ ...window.sessionStorage, ...window.localStorage })).toMatch(/verification/);
  });

  it("signed-in users go straight to the right pages", () => {
    auth.isAuthenticated = true;
    auth.user = { id: 1, email: "owner@example.test" };
    const { navigateTo } = setup();
    fireEvent.click(screen.getByRole("button", { name: /^Request verification$/ }));
    expect(navigateTo).toHaveBeenLastCalledWith("verification");
    fireEvent.click(screen.getByRole("button", { name: /Start verification/ }));
    expect(navigateTo).toHaveBeenLastCalledWith("verification");
    fireEvent.click(screen.getByRole("button", { name: /List a property first/ }));
    expect(navigateTo).toHaveBeenLastCalledWith("add-property");
  });

  it("“How verification works” opens the public explainer without signing in", () => {
    const { navigateTo } = setup();
    fireEvent.click(screen.getByRole("button", { name: /How verification works/ }));
    expect(navigateTo).toHaveBeenCalledWith("verify");
  });
});
