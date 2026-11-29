import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

// jsdom has no IntersectionObserver
beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.scrollTo = () => {};
});

vi.mock("../../../api/contactApi", () => ({
  submitEnquiry: vi.fn().mockResolvedValue({ detail: "ok" }),
}));
vi.mock("../../../api/propertyApi", () => ({
  getPropertyPreviews: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: false }),
}));

import Home from "./Home";
import { submitEnquiry } from "../../../api/contactApi";

describe("Home Page", () => {
  it("renders the converted reference sections and CTAs", () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);

    // Navbar brand + nav
    expect(screen.getAllByText(/HOMLYO/i).length).toBeGreaterThan(0);
    // Hero headline
    expect(
      screen.getByRole("heading", { name: /protect .* verify your property/i })
    ).toBeTruthy();
    // Services (headings) — the three professional service names.
    expect(screen.getByRole("heading", { name: /^Property Marketplace$/i })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Property Verification$/i })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Property Protection$/i })).toBeTruthy();
    // How it works
    expect(screen.getByRole("heading", { name: /four steps/i })).toBeTruthy();
    // Stats
    expect(screen.getByText(/Payments verified on the server/i)).toBeTruthy();
    // Enquiry
    expect(screen.getByLabelText(/Full name/i)).toBeTruthy();
    // Footer
    expect(screen.getByText(/All rights reserved/i)).toBeTruthy();
  });

  it("routes the primary CTA into the real auth flow", () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);
    fireEvent.click(screen.getByRole("button", { name: /get started free/i }));
    expect(navigateTo).toHaveBeenCalledWith("register");
  });

  it("validates the enquiry form before calling the API", async () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);

    fireEvent.click(screen.getByRole("button", { name: /send enquiry/i }));
    await waitFor(() =>
      expect(screen.getByText(/enter your full name/i)).toBeTruthy()
    );
    expect(submitEnquiry).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Full name/i), {
      target: { value: "Jane Buyer" },
    });
    fireEvent.change(screen.getByLabelText(/Phone number/i), {
      target: { value: "9876543210" },
    });
    fireEvent.change(screen.getByLabelText(/Interested in/i), {
      target: { value: "property_security" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send enquiry/i }));

    await waitFor(() => expect(submitEnquiry).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByText(/submitted successfully/i)).toBeTruthy()
    );
  });

  it("gates Property Verification behind login for a logged-out visitor", () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);

    fireEvent.click(screen.getByRole("button", { name: /start property verification/i }));

    // Shows the login-required modal instead of navigating directly.
    expect(screen.getByRole("dialog", { name: /sign in required/i })).toBeTruthy();
    expect(navigateTo).not.toHaveBeenCalledWith("verification");

    fireEvent.click(screen.getByRole("button", { name: /^login$/i }));
    expect(navigateTo).toHaveBeenCalledWith("login");
  });
});
