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
  window.localStorage.clear();
  vi.clearAllMocks();
});

const findPhoneInput = async () => {
  await waitFor(
    () => expect(document.querySelector("#enq-phone.pi__number")).not.toBeNull(),
    { timeout: 12000 }
  );
  return screen.getByRole("textbox", { name: /Phone number/i });
};

const LISTING = {
  id: 41, title: "2 BHK near the metro", price: "6500000", purpose: "sale", property_type: "apartment",
  city: "Pune", locality: "Baner", bedrooms: 2, bathrooms: 2, area: "1050", status: "available",
  verification_status: "approved", is_verified: true, image: null,
};

vi.mock("../../../api/contactApi", () => ({
  submitEnquiry: vi.fn().mockResolvedValue({ detail: "ok" }),
}));
vi.mock("../../../api/propertyApi", () => ({
  getProperties: vi.fn(),
  getPropertyCategories: vi.fn(),
  getPropertyPreviews: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../api/platformApi", () => ({
  getLocations: vi.fn().mockResolvedValue({
    states: [{ code: "MH", name: "Maharashtra", count: 2, cities: [{ name: "Pune", count: 2 }] }],
  }),
}));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: false, user: null }),
}));

import Home from "./Home";
import { submitEnquiry } from "../../../api/contactApi";
import { getProperties, getPropertyCategories } from "../../../api/propertyApi";

beforeEach(() => {
  getProperties.mockResolvedValue({ count: 1, results: [LISTING] });
  getPropertyCategories.mockResolvedValue({ categories: [{ key: "buy", count: 1 }, { key: "rent", count: 0 }] });
});

describe("Home Page", { timeout: 20000 }, () => {
  it("renders the hero, services in Discover → Verify → Secure order and the main sections", async () => {
    render(<Home navigateTo={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1, name: /find a home you can trust/i })).toBeTruthy();
    expect(screen.getByText("Discover · Verify · Secure")).toBeTruthy();
    for (const name of [/start with what you need/i, /newest on homlyo/i, /three separate services/i,
      /plan with real numbers/i, /know the process/i]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy();
    }
    const services = screen.getByRole("region", { name: /three separate services/i }).textContent;
    expect(services.indexOf("Discover")).toBeLessThan(services.indexOf("Verify"));
    expect(services.indexOf("Verify")).toBeLessThan(services.indexOf("Secure"));
    // Latest listings come from the API, never from hard-coded samples.
    expect(await screen.findByText("2 BHK near the metro")).toBeTruthy();
    expect(getProperties).toHaveBeenCalledWith("status=available&page_size=8");
  });

  it("makes no unsupported claims and shows no invented figures or contacts", async () => {
    const { container } = render(<Home navigateTo={vi.fn()} />);
    await screen.findByText("2 BHK near the metro");
    const text = container.textContent;
    expect(text).not.toMatch(/24\/7/);
    expect(text).not.toMatch(/secure payments/i);
    expect(text).not.toMatch(/100\s?%/);
    expect(text).not.toMatch(/98765 43210|homlyo\.local/);
    expect(text).not.toMatch(/\d[\d,]*\+\s*(happy|customers|users|listings)/i);
    expect(text).not.toMatch(/Secure\W+Verify\W+Discover/);
    // The unlicensed Phase 0 hero photo is never shown.
    expect(container.querySelector('img[src*="home-hero"]')).toBeNull();
  });

  it("sends the hero search to the public search page with the chosen mode and type", () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);
    const form = screen.getByRole("search", { name: /search properties/i });
    // Requested order: Sell first, Rent / Lease second; Buy stays preselected.
    const tabs = within(form).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent.trim())).toEqual(
      ["Sell", "Rent / Lease", "Buy", "Projects", "Plots", "Commercial"]);
    expect(within(form).getByRole("tab", { name: "Buy" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(within(form).getByRole("tab", { name: "Rent / Lease" }));
    fireEvent.change(within(form).getByPlaceholderText(/city, locality/i), { target: { value: "  Baner  " } });
    fireEvent.change(within(form).getByLabelText(/property type/i), { target: { value: "apartment" } });
    fireEvent.submit(form);
    expect(navigateTo).toHaveBeenCalledWith("search?category=rent&q=Baner&property_type=apartment");
  });

  it("opens a property's public page from a card", async () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);
    fireEvent.click(await screen.findByRole("button", { name: "View 2 BHK near the metro" }));
    expect(navigateTo).toHaveBeenCalledWith("property/41");
  });

  it("shows live category counts and routes categories to search", async () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);
    const region = screen.getByRole("region", { name: /start with what you need/i });
    await waitFor(() => expect(region.textContent).toMatch(/1 listing/));
    const buttons = within(region).getAllByRole("button");
    fireEvent.click(buttons.find((b) => /rent/i.test(b.textContent)));
    expect(navigateTo).toHaveBeenCalledWith("search?category=rent");
  });

  it("shows popular areas from live listing counts", async () => {
    const navigateTo = vi.fn();
    render(<Home navigateTo={navigateTo} />);
    fireEvent.click(await screen.findByRole("button", { name: /pune.*maharashtra.*2 listings/i }));
    expect(navigateTo).toHaveBeenCalledWith("area/pune");
  });

  it("explains a listings outage instead of showing an empty grid", async () => {
    getProperties.mockRejectedValueOnce(new Error("down"));
    render(<Home navigateTo={vi.fn()} />);
    expect(await screen.findByText(/couldn.t be loaded/i)).toBeTruthy();
  });

  it("opens the Buy mega menu and closes it with Escape, returning focus", () => {
    render(<Home navigateTo={vi.fn()} />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    const toggle = within(nav).getByRole("button", { name: /^buy$/i });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("works out price per sq.ft in the homepage quick check, with no loan or EMI tools", () => {
    render(<Home navigateTo={vi.fn()} />);
    const region = screen.getByRole("region", { name: /plan with real numbers/i });
    // ₹75 lakh for 1,100 sq.ft is ₹6,818 per sq.ft.
    expect(region.textContent).toContain("₹6,818");
    expect(document.body.textContent).not.toMatch(/\bEMI\b|loan/i);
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

});
