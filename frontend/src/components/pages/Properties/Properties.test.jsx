import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

const listing = (id, extra = {}) => ({
  id, title: `Listing ${id}`, price: "7500000.00", city: "Bengaluru", state: "Karnataka",
  locality: "Indiranagar", pincode: "560038", purpose: "sale", property_type: "apartment",
  is_verified: false, image: null, image_sources: null, ...extra,
});

const props = vi.hoisted(() => ({
  getProperties: vi.fn(),
  getPropertyLocations: vi.fn(),
  getPropertyCategories: vi.fn(),
}));
vi.mock("../../../api/propertyApi", () => props);
vi.mock("../../../api/api", async (orig) => ({
  ...(await orig()),
  apiGet: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Buyer", email: "b@example.co.uk" }, logout: vi.fn() }),
}));

import Properties from "./Properties";

beforeAll(() => {
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = window.matchMedia ||
    (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/properties");
  props.getProperties.mockReset().mockResolvedValue({
    count: 1, next: null,
    results: [listing(7, { title: "Lake View Flat" })],
  });
  props.getPropertyLocations.mockReset().mockResolvedValue({
    states: [{ code: "KA", name: "Karnataka", count: 1, cities: [{ name: "Bengaluru", count: 1 }] }],
  });
  props.getPropertyCategories.mockReset().mockResolvedValue([
    { key: "buy", label: "Buy", count: 4 },
    { key: "rent", label: "Rent", count: 2 },
    { key: "lease", label: "Lease", count: 1 },
  ]);
});

const lastQuery = () => new URLSearchParams(props.getProperties.mock.calls.at(-1)[0]);
const openFilters = () => fireEvent.click(screen.getByRole("button", { name: /^filters/i }));
const tab = (name) => within(screen.getByRole("group", { name: /property category/i }))
  .getByRole("button", { name: new RegExp(`^${name}`) });

describe("Property Finder - category tabs", () => {
  it("offers every search category (one Rent / Lease tab, no In Use)", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Lake View Flat");
    const labels = within(screen.getByRole("group", { name: /property category/i }))
      .getAllByRole("button").map((b) => b.textContent.replace(/\d+$/, ""));
    expect(labels).toEqual([
      "All", "Buy", "Rent / Lease", "Commercial", "Plots & Lands", "New Projects", "Gated Communities",
    ]);
    openFilters();
    expect(screen.queryByText(/in use/i)).toBeNull();
    // live counts from the categories endpoint
    expect(tab("Rent").textContent).toMatch(/\d/);
  });

  it("filters server-side by the chosen tab and puts it in the URL", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Lake View Flat");
    fireEvent.click(tab("Rent"));
    await waitFor(() => expect(lastQuery().get("category")).toBe("rent"));
    expect(window.location.search).toContain("category=rent");
    expect(tab("Rent").getAttribute("aria-pressed")).toBe("true");
  });

  it("shows bedrooms and bathrooms for residential searches only", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Lake View Flat");
    fireEvent.click(tab("Buy"));
    openFilters();
    expect(screen.getByRole("group", { name: /bedrooms/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2 BHK" }));
    await waitFor(() => expect(lastQuery().get("min_bedrooms")).toBe("2"));
    expect(lastQuery().get("max_bedrooms")).toBe("2");

    // Commercial: no bedrooms, and the bedroom filter is dropped.
    fireEvent.click(tab("Commercial"));
    await waitFor(() => expect(lastQuery().get("category")).toBe("commercial"));
    expect(lastQuery().get("min_bedrooms")).toBeNull();
    expect(screen.queryByRole("group", { name: /bedrooms/i })).toBeNull();
    const types = [...screen.getByLabelText("Property type").options].map((o) => o.value);
    expect(types).toEqual(["", "office", "shop", "warehouse", "commercial"]);
    expect(screen.getByText("Built-up area (sq.ft)")).toBeTruthy();
  });

  it("Plots & Lands shows land types and land area; project filters only for projects", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Lake View Flat");
    fireEvent.click(tab("Plots"));
    openFilters();
    const types = [...screen.getByLabelText("Property type").options].map((o) => o.value);
    expect(types).toEqual(["", "plot", "open_land", "agricultural_land"]);
    const labels = [...screen.getByLabelText("Property type").options].map((o) => o.textContent);
    expect(labels.slice(1)).toEqual(["Open Plot", "Open Land", "Agricultural Land"]);
    expect(screen.getByText("Land area (sq.ft)")).toBeTruthy();
    expect(screen.queryByLabelText(/project name/i)).toBeNull();
    fireEvent.change(screen.getByLabelText(/minimum area/i), { target: { value: "1000" } });
    await waitFor(() => expect(lastQuery().get("min_area")).toBe("1000"));

    fireEvent.click(tab("New Projects"));
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Sky Tower" } });
    await waitFor(() => expect(lastQuery().get("project")).toBe("Sky Tower"));
    fireEvent.click(tab("Gated"));
    expect(screen.getByLabelText(/community \/ project name/i)).toBeTruthy();
  });

  it("selecting a residential type on Buy keeps rooms; a land type hides them", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Lake View Flat");
    fireEvent.click(tab("Buy"));
    openFilters();
    fireEvent.change(screen.getByLabelText("Property type"), { target: { value: "plot" } });
    await waitFor(() => expect(lastQuery().get("property_type")).toBe("plot"));
    expect(screen.queryByRole("group", { name: /bedrooms/i })).toBeNull();
  });
});

describe("Property Finder - filters, validation, sorting and pagination", () => {
  it("filters by state, city and PIN code through the API", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    expect(await screen.findByText("Lake View Flat")).toBeTruthy();
    expect(screen.getByText("₹75,00,000")).toBeTruthy();
    expect(screen.getByText(/Indiranagar, Bengaluru, Karnataka 560038/)).toBeTruthy();

    openFilters();
    fireEvent.change(screen.getByLabelText("State / UT"), { target: { value: "Karnataka" } });
    await waitFor(() => expect(lastQuery().get("state")).toBe("Karnataka"));
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Bengaluru" } });
    await waitFor(() => expect(lastQuery().get("city")).toBe("Bengaluru"));
    fireEvent.change(screen.getByLabelText("PIN code"), { target: { value: "56a0" } });
    await waitFor(() => expect(lastQuery().get("pincode")).toBe("560"));
  });

  it("explains an invalid budget range and does not send it", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Lake View Flat");
    fireEvent.click(tab("Buy"));
    openFilters();
    fireEvent.change(screen.getByLabelText("Minimum budget"), { target: { value: "10000000" } });
    fireEvent.change(screen.getByLabelText("Maximum budget"), { target: { value: "5000000" } });
    expect(await screen.findByText(/maximum budget must be more than the minimum/i)).toBeTruthy();
    await waitFor(() => expect(lastQuery().get("category")).toBe("buy"));
    expect(lastQuery().get("min_price")).toBeNull();
    expect(lastQuery().get("max_price")).toBeNull();
    expect(screen.getByLabelText("Maximum budget").getAttribute("aria-invalid")).toBe("true");
  });

  it("rent budgets are monthly", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Lake View Flat");
    fireEvent.click(tab("Rent"));
    openFilters();
    expect(screen.getByText("Budget (per month)")).toBeTruthy();
    const options = [...screen.getByLabelText("Maximum budget").options].map((o) => o.textContent);
    expect(options).toContain("₹10,000 / month");
  });

  it("sorts and paginates on the server, keeping both in the URL", async () => {
    props.getProperties.mockResolvedValue({
      count: 30, next: "x",
      results: Array.from({ length: 12 }, (_, i) => listing(i + 1)),
    });
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Listing 1");
    expect(lastQuery().get("page_size")).toBe("12");
    expect(screen.getByText(/30 properties · showing 1–12/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Sort properties"), { target: { value: "area_desc" } });
    await waitFor(() => expect(lastQuery().get("ordering")).toBe("area_desc"));

    const pager = screen.getByRole("navigation", { name: /pagination/i });
    expect(within(pager).getByRole("button", { name: "Page 3" })).toBeTruthy();
    fireEvent.click(within(pager).getByRole("button", { name: /next page/i }));
    await waitFor(() => expect(lastQuery().get("page")).toBe("2"));
    expect(window.location.search).toContain("page=2");
    expect(window.location.search).toContain("ordering=area_desc");

    // Any filter change returns to page 1.
    fireEvent.click(tab("Buy"));
    await waitFor(() => expect(lastQuery().get("category")).toBe("buy"));
    expect(lastQuery().get("page")).toBeNull();
  });

  it("clears filters but keeps the category", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    await screen.findByText("Lake View Flat");
    fireEvent.click(tab("Buy"));
    openFilters();
    fireEvent.click(screen.getByRole("checkbox", { name: /only show available/i }));
    await waitFor(() => expect(lastQuery().get("status")).toBe("available"));
    fireEvent.click(screen.getByRole("button", { name: /clear filters \(1\)/i }));
    await waitFor(() => expect(lastQuery().get("status")).toBeNull());
    expect(lastQuery().get("category")).toBe("buy");
  });

  it("shows a helpful empty state with a clear-filters action", async () => {
    props.getProperties.mockResolvedValue({ count: 0, next: null, results: [] });
    render(<Properties navigateTo={vi.fn()} />);
    fireEvent.change(screen.getByRole("searchbox", { name: /search properties/i }), {
      target: { value: "nowhere" },
    });
    expect(await screen.findByText("No properties match")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(lastQuery().get("q")).toBeNull());
  });

  it("shows an error state with retry", async () => {
    props.getProperties.mockRejectedValueOnce(new Error("Server unavailable"));
    render(<Properties navigateTo={vi.fn()} />);
    expect(await screen.findByText("Server unavailable")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(await screen.findByText("Lake View Flat")).toBeTruthy();
  });
});

describe("Property Finder - URL and homepage hand-off", () => {
  it("restores category and filters from the URL, dropping invalid values", async () => {
    window.history.replaceState(
      null, "",
      "/properties?category=commercial&purpose=rent&property_type=castle&min_bedrooms=2&ordering=evil&max_price=500000"
    );
    render(<Properties navigateTo={vi.fn()} />);
    await waitFor(() => expect(props.getProperties).toHaveBeenCalled());
    const q = lastQuery();
    expect(q.get("category")).toBe("commercial");
    // "Rent / Lease" asks the API for both purposes.
    expect(q.get("purpose")).toBe("rent,lease");
    expect(q.get("max_price")).toBe("500000");
    // irrelevant (bedrooms on Commercial) and invalid values never reach the API
    expect(q.get("property_type")).toBeNull();
    expect(q.get("min_bedrooms")).toBeNull();
    expect(q.get("ordering")).toBeNull();
    expect(tab("Commercial").getAttribute("aria-pressed")).toBe("true");
  });

  it("starts with the hero query in the search box and sends it to the API once", async () => {
    window.sessionStorage.setItem(
      "homlyo_pending_property_search",
      JSON.stringify({ q: "Koramangala & HSR / 2BHK", at: Date.now() })
    );
    render(<Properties navigateTo={vi.fn()} />);
    expect(screen.getByRole("searchbox", { name: /search properties/i }).value).toBe(
      "Koramangala & HSR / 2BHK"
    );
    await waitFor(() => expect(props.getProperties).toHaveBeenCalled());
    expect(lastQuery().get("q")).toBe("Koramangala & HSR / 2BHK");
    expect(window.sessionStorage.getItem("homlyo_pending_property_search")).toBeNull();
  });

  it("ignores an expired hero search", () => {
    window.sessionStorage.setItem(
      "homlyo_pending_property_search",
      JSON.stringify({ q: "Old search", at: Date.now() - 31 * 60 * 1000 })
    );
    render(<Properties navigateTo={vi.fn()} />);
    expect(screen.getByRole("searchbox", { name: /search properties/i }).value).toBe("");
  });

  it("applies the homepage category and hero filters, and All removes the category", async () => {
    window.sessionStorage.setItem(
      "homlyo_pending_property_search",
      JSON.stringify({ q: "", category: "plots", params: "property_type=plot&max_price=5000000", at: Date.now() })
    );
    render(<Properties navigateTo={vi.fn()} />);
    await waitFor(() => expect(lastQuery().get("category")).toBe("plots"));
    expect(lastQuery().get("property_type")).toBe("plot");
    expect(lastQuery().get("max_price")).toBe("5000000");
    fireEvent.click(tab("All"));
    await waitFor(() => expect(lastQuery().get("category")).toBeNull());
  });

  it("ignores an unknown category from storage", async () => {
    window.sessionStorage.setItem(
      "homlyo_pending_property_search",
      JSON.stringify({ q: "", category: "castles';drop", at: Date.now() })
    );
    render(<Properties navigateTo={vi.fn()} />);
    await waitFor(() => expect(props.getProperties).toHaveBeenCalled());
    expect(props.getProperties).not.toHaveBeenCalledWith(expect.stringContaining("category="));
    expect(tab("All").getAttribute("aria-pressed")).toBe("true");
  });

  it("the URL wins over a stashed search", async () => {
    window.sessionStorage.setItem(
      "homlyo_pending_property_search",
      JSON.stringify({ q: "", category: "plots", at: Date.now() })
    );
    window.history.replaceState(null, "", "/properties?category=rent");
    render(<Properties navigateTo={vi.fn()} />);
    await waitFor(() => expect(lastQuery().get("category")).toBe("rent"));
  });
});
