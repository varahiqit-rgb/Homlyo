import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({
  getListingInsights: vi.fn(),
  getAreaStats: vi.fn(),
  getLocations: vi.fn(),
  adminGetListingReports: vi.fn(),
  adminListingAction: vi.fn(),
  adminUpdateListingReport: vi.fn(),
}));
const props = vi.hoisted(() => ({
  getProperties: vi.fn().mockResolvedValue({ results: [] }),
  getEnquiryCounts: vi.fn().mockResolvedValue({ received_new: 0 }),
}));
vi.mock("../api/platformApi", async () => ({ ...(await vi.importActual("../api/platformApi")), ...platform }));
vi.mock("../api/propertyApi", async () => ({ ...(await vi.importActual("../api/propertyApi")), ...props }));
vi.mock("../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../api/chatApi", async () => ({
  ...(await vi.importActual("../api/chatApi")),
  getChatUnread: vi.fn().mockResolvedValue({ messages: 0 }),
}));
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Asha", email: "a@example.com" }, logout: vi.fn(), isAuthenticated: true, bootstrapped: true }),
}));

import InsightsPage from "./member/InsightsPage";
import { AreaPage, AreasHub } from "./pages/AreaPages";
import WhyPage from "./pages/WhyHomlyo";
import AdminListingReports from "../admin/pages/AdminListingReports";
import { LocationStep } from "../components/pages/AddProperty/ListingSteps";
import { EMPTY_LISTING } from "../constants/listingForm";

beforeAll(() => {
  window.scrollTo = () => {};
});
beforeEach(() => {
  Object.values(platform).forEach((f) => f.mockReset());
});

const daily = Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(10 + (i % 20)).padStart(2, "0")}`, views: i === 29 ? 5 : 0 }));

describe("Listing insights", () => {
  it("shows totals, a chart with a table view, and improvement tips", async () => {
    platform.getListingInsights.mockResolvedValue({
      window_days: 30,
      totals: { listings: 1, views_30d: 5, saves: 2, enquiries: 3, new_enquiries: 1, visits_requested: 1, visits_upcoming: 0 },
      daily,
      listings: [{
        id: 7, title: "Sunny flat", city: "Pune", locality: "Baner", purpose: "sale", price: "6500000",
        views_total: 9, views_30d: 5, saves: 2, enquiries: 3, new_enquiries: 1, visits_requested: 1, visits_upcoming: 0,
        visits_completed: 0, completeness: { score: 57, tips: [{ key: "map", label: "Add a map pin so buyers can see the area" }] },
      }],
    });
    const navigateTo = vi.fn();
    render(<InsightsPage navigateTo={navigateTo} />);
    expect(await screen.findByText("Sunny flat")).toBeTruthy();
    expect(screen.getByRole("img", { name: /5 in total over 30 days/i })).toBeTruthy();
    expect(screen.getByText("1 unread")).toBeTruthy();
    expect(screen.getByRole("meter", { name: /completeness/i }).getAttribute("aria-valuenow")).toBe("57");
    expect(screen.getByText(/add a map pin/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /improve listing/i }));
    expect(navigateTo).toHaveBeenCalledWith("edit-property", 7);
  });

  it("labels rent per month and a lease as its lease amount", async () => {
    const row = { city: "Pune", locality: "Baner", views_total: 0, views_30d: 0, saves: 0, enquiries: 0, new_enquiries: 0,
      visits_requested: 0, visits_upcoming: 0, visits_completed: 0, completeness: { score: 90, tips: [] } };
    platform.getListingInsights.mockResolvedValue({
      window_days: 30, totals: { listings: 2 }, daily,
      listings: [{ ...row, id: 1, title: "Rented flat", purpose: "rent", price: "25000" },
        { ...row, id: 2, title: "Leased shop", purpose: "lease", price: "1500000" }],
    });
    render(<InsightsPage navigateTo={vi.fn()} />);
    const rentRow = (await screen.findByText("Rented flat")).closest(".in-row");
    const leaseRow = screen.getByText("Leased shop").closest(".in-row");
    expect(rentRow.textContent).toMatch(/\/ month/);
    expect(leaseRow.textContent).toMatch(/lease amount/);
    expect(leaseRow.textContent).not.toMatch(/month/);
  });

  it("explains the empty state", async () => {
    platform.getListingInsights.mockResolvedValue({ window_days: 30, totals: {}, daily: [], listings: [] });
    render(<InsightsPage navigateTo={vi.fn()} />);
    expect(await screen.findByText("No listings yet")).toBeTruthy();
  });
});

describe("Areas", () => {
  it("lists cities with listings and links to their area page", async () => {
    platform.getLocations.mockResolvedValue({
      states: [{ code: "MH", name: "Maharashtra", count: 3, cities: [{ name: "Navi Mumbai", count: 3 }] }, { code: "GA", name: "Goa", count: 0, cities: [] }],
    });
    const navigateTo = vi.fn();
    render(<AreasHub navigateTo={navigateTo} />);
    fireEvent.click(await screen.findByRole("button", { name: /navi mumbai/i }));
    expect(navigateTo).toHaveBeenCalledWith("area/navi-mumbai");
    expect(screen.queryByText("Goa")).toBeNull();
  });

  it("shows median prices only with enough data, and says so otherwise", async () => {
    platform.getAreaStats.mockResolvedValue({
      city: "Pune", state: "Maharashtra", locality: "Baner", count: 4, verified: 1,
      by_purpose: { sale: 3, rent: 1 }, by_type: { apartment: 4 },
      sale_per_sqft: { sample: 3, median: 6000, low: 5000, high: 9000 }, rent_monthly: { sample: 1 },
      min_sample: 3, localities: [],
    });
    render(<AreaPage slug="pune_baner" navigateTo={vi.fn()} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Property in Baner, Pune" })).toBeTruthy();
    expect(platform.getAreaStats).toHaveBeenCalledWith({ city: "pune", locality: "baner" });
    expect(screen.getByText("₹6,000")).toBeTruthy();
    expect(screen.getByText(/1 of 3 listings needed/)).toBeTruthy();
    expect(screen.getByText(/asking prices set by listers, not sale prices/i)).toBeTruthy();
    await waitFor(() => expect(props.getProperties).toHaveBeenCalledWith(expect.stringContaining("locality=Baner")));
  });
});

describe("Why HOMLYO", () => {
  it("makes no numeric or comparative claims", () => {
    const { container } = render(<WhyPage navigateTo={vi.fn()} />);
    const text = container.textContent;
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(text).not.toMatch(/\d+\s*(\+|%|lakh users|customers)/i);
    expect(text).not.toMatch(/best|#1|number one|cheapest|guarantee/i);
  });
});

describe("Admin listing reports", () => {
  it("holds a reported listing with a message to the owner", async () => {
    const report = {
      id: 4, property_id: 9, property_title: "Odd listing", reason_display: "Wrong details", status: "open",
      status_display: "Open", reporter_email: "r@example.com", property_owner_email: "o@example.com",
      open_reports_on_listing: 1, created_at: "2026-12-09T10:00:00Z", listing_on_hold: false, listing_hold_note: "",
    };
    platform.adminGetListingReports.mockResolvedValue({ count: 1, results: [report] });
    platform.adminListingAction.mockResolvedValue({ ...report, status: "reviewing", status_display: "Under review", listing_on_hold: true });
    render(<AdminListingReports navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByText("Odd listing"));
    const drawer = screen.getByRole("dialog", { name: "Odd listing" });
    const hold = within(drawer).getByRole("button", { name: "Hold listing" });
    expect(hold.disabled).toBe(true);
    fireEvent.change(within(drawer).getByLabelText("Message to the owner"), { target: { value: "Photos don't match." } });
    fireEvent.click(hold);
    await waitFor(() => expect(platform.adminListingAction).toHaveBeenCalledWith(4, { action: "hold", message: "Photos don't match." }));
    expect(await within(drawer).findByRole("button", { name: "Release hold" })).toBeTruthy();
  });
});

describe("Map pin picker", () => {
  it("opens a map and places the pin at the centre with Enter", async () => {
    const update = vi.fn();
    render(<LocationStep form={{ ...EMPTY_LISTING, state: "Maharashtra", city: "Pune" }} set={() => vi.fn()} update={update} errors={{}} />);
    fireEvent.click(screen.getByRole("button", { name: /pick on a map/i }));
    const map = await screen.findByRole("application", { name: /pick the property location/i });
    fireEvent.keyDown(map, { key: "Enter" });
    expect(update).toHaveBeenCalledTimes(1);
    const { latitude, longitude } = update.mock.calls[0][0];
    expect(Number(latitude)).toBeGreaterThan(6);
    expect(Number(longitude)).toBeGreaterThan(68);
  });
});
