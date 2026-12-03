import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

// jsdom has no IntersectionObserver. This one reports every observed
// element as on screen, so scroll-triggered content (reveals, the lazily
// loaded enquiry phone input) behaves as it does for a visitor scrolling.
beforeAll(() => {
  globalThis.IntersectionObserver = class {
    constructor(cb) {
      this.cb = cb;
    }
    observe(target) {
      this.cb([{ isIntersecting: true, target }], this);
    }
    unobserve() {}
    disconnect() {}
  };
  window.scrollTo = () => {};
});

afterEach(() => {
  window.sessionStorage.clear();
  vi.clearAllMocks();
});

const PENDING_SEARCH_KEY = "homlyo_pending_property_search";

// The enquiry phone input is lazy-loaded; until it arrives a disabled
// "Loading…" stand-in with the same label is shown.
const findPhoneInput = async () => {
  await waitFor(
    () => expect(document.querySelector("#enq-phone.pi__number")).not.toBeNull(),
    { timeout: 5000 }
  );
  return screen.getByRole("textbox", { name: /Phone number/i });
};
const heroSearch = (value) => {
  const input = screen.getByRole("searchbox", { name: /search properties/i });
  fireEvent.change(input, { target: { value } });
  fireEvent.submit(input.closest("form"));
  return input;
};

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
      screen.getByRole("heading", { level: 1, name: /discover, verify and secure property/i })
    ).toBeTruthy();
    // The three values, in brand order.
    const values = screen.getByRole("list", { name: /homlyo values/i });
    expect(values.textContent.replace(/\s+/g, " ").trim()).toBe("Discover Verify Secure");
    // Services — prominent heading + one card per value, in the same order.
    expect(screen.getByRole("heading", { level: 2, name: /^Our Services$/ })).toBeTruthy();
    const cards = document.querySelectorAll("#services .hm-service");
    expect(
      [...cards].map((c) => [
        c.querySelector(".hm-service__value").textContent,
        c.querySelector("h3").textContent,
      ])
    ).toEqual([
      ["Discover", "Property Finder"],
      ["Verify", "Property Verification"],
      ["Secure", "Property Protection"],
    ]);
    // The Home Page says "Property Finder", never "Property Marketplace".
    expect(screen.queryByText(/Property Marketplace/)).toBeNull();
    // How it works
    expect(screen.getByRole("heading", { name: /four steps/i })).toBeTruthy();
    // Stats
    expect(screen.getByText(/Payments verified on the server/i)).toBeTruthy();
    // Enquiry
    expect(screen.getByLabelText(/Full name/i)).toBeTruthy();
    // Footer
    expect(screen.getByText(/All rights reserved/i)).toBeTruthy();
  });

  it("never shows the values in the old Secure → Verify → Discover order", () => {
    const { container } = render(<Home navigateTo={vi.fn()} />);
    const text = container.textContent;
    expect(text).not.toMatch(/Secure\W+Verify\W+Discover/);
    expect(text).toContain("Discover · Verify · Secure");
    // Every place the three appear together lists them Discover first.
    expect(text).not.toMatch(/protection,[^.]*verification[^.]*search/i);
  });

  it("keeps the full trust labels available to screen readers", () => {
    render(<Home navigateTo={vi.fn()} />);
    const trust = screen.getByRole("list", { name: /why homlyo/i });
    const items = within(trust).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0].textContent).toContain("Verified & Trusted Platform");
    // The short phone label is visual only.
    expect(items[0].querySelector(".hm-trust__short").getAttribute("aria-hidden")).toBe("true");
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
    // International phone input (lazy-loaded), India selected by default.
    fireEvent.change(await findPhoneInput(), {
      target: { value: "9876543210" },
    });
    fireEvent.change(screen.getByLabelText(/Interested in/i), {
      target: { value: "property_security" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send enquiry/i }));

    await waitFor(() => expect(submitEnquiry).toHaveBeenCalledTimes(1));
    // Indian numbers keep the exact format the API received before.
    expect(submitEnquiry.mock.calls[0][0].phone).toBe("9876543210");
    await waitFor(() =>
      expect(screen.getByText(/submitted successfully/i)).toBeTruthy()
    );
  });

  it("accepts international enquiry numbers and rejects invalid ones", async () => {
    render(<Home navigateTo={vi.fn()} />);
    const phone = await findPhoneInput();

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: "Sam Abroad" } });
    fireEvent.change(screen.getByLabelText(/Interested in/i), {
      target: { value: "legal_verification" },
    });

    // Too short for India -> same message as registration, no request.
    fireEvent.change(phone, { target: { value: "98765" } });
    fireEvent.click(screen.getByRole("button", { name: /send enquiry/i }));
    expect(
      await screen.findByText(/doesn't look right for the selected country/i)
    ).toBeTruthy();
    expect(submitEnquiry).not.toHaveBeenCalled();

    // Typing an international number switches the country code (UK).
    fireEvent.change(phone, { target: { value: "+44 7400 123456" } });
    expect(
      screen.getByRole("button", { name: /country calling code: united kingdom \+44/i })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /send enquiry/i }));

    await waitFor(() => expect(submitEnquiry).toHaveBeenCalledTimes(1));
    expect(submitEnquiry.mock.calls[0][0]).toMatchObject({
      full_name: "Sam Abroad",
      phone: "+447400123456",
      interest: "legal_verification",
    });
  });

  it("keeps a valid hero search through the sign-in prompt", () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);

    heroSearch("  Indiranagar,   Bengaluru  ");

    const dialog = screen.getByRole("dialog", { name: /sign in required/i });
    expect(dialog.textContent).toMatch(/matching “Indiranagar, Bengaluru”/);
    expect(JSON.parse(window.sessionStorage.getItem(PENDING_SEARCH_KEY)).q).toBe(
      "Indiranagar, Bengaluru"
    );

    fireEvent.click(within(dialog).getByRole("button", { name: /^sign in$/i }));
    expect(navigateTo).toHaveBeenCalledWith("login");
    // Where the existing post-login redirect sends the user.
    expect(window.sessionStorage.getItem("homlyo_redirect_after_login")).toBe("properties");
    expect(window.sessionStorage.getItem(PENDING_SEARCH_KEY)).not.toBeNull();
  });

  it("keeps keyboard focus inside the sign-in prompt and restores it on close", () => {
    render(<Home navigateTo={vi.fn()} />);
    const input = screen.getByRole("searchbox", { name: /search properties/i });
    input.focus();
    fireEvent.change(input, { target: { value: "Pune" } });
    fireEvent.submit(input.closest("form"));

    const dialog = screen.getByRole("dialog", { name: /sign in required/i });
    expect(document.activeElement).toBe(dialog);

    const buttons = within(dialog).getAllByRole("button");
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it("forgets the hero search if the sign-in prompt is dismissed", () => {
    render(<Home navigateTo={vi.fn()} />);
    heroSearch("Pune");
    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_SEARCH_KEY)).toBeNull();
  });

  it.each([
    ["", /enter a city, area or keyword/i],
    ["   ", /enter a city, area or keyword/i],
    ["a", /at least 2 characters/i],
    ["%%% ***", /enter a city, area or keyword/i],
  ])("rejects the hero search %j with an inline message", (value, message) => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);

    const input = heroSearch(value);

    expect(screen.getByRole("alert").textContent).toMatch(message);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(navigateTo).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(PENDING_SEARCH_KEY)).toBeNull();

    // Typing again clears the message.
    fireEvent.change(input, { target: { value: "Goa" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("gates Property Verification behind login for a logged-out visitor", () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);

    fireEvent.click(screen.getByRole("button", { name: /start property verification/i }));

    // Shows the login-required modal instead of navigating directly.
    expect(screen.getByRole("dialog", { name: /sign in required/i })).toBeTruthy();
    expect(navigateTo).not.toHaveBeenCalledWith("verification");

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^sign in$/i }));
    expect(navigateTo).toHaveBeenCalledWith("login");
  });
});
