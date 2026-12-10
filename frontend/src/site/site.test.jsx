import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({
  getSiteVisits: vi.fn(),
  siteVisitAction: vi.fn(),
  getMyProfessional: vi.fn(),
  createProfessional: vi.fn(),
  getPublicProfessional: vi.fn(),
}));
const props = vi.hoisted(() => ({
  getPropertyDetails: vi.fn(),
  getProperties: vi.fn(),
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

import { ComparePage } from "./pages/ListPages";
import { ToolPage } from "./pages/ToolsPage";
import { ProfessionalPage, SiteVisitsPage } from "./member/MemberPages";
import { COMPARE_KEY, toggleCompare } from "../utils/localLists";

beforeAll(() => {
  window.scrollTo = () => {};
});
beforeEach(() => {
  window.localStorage.clear();
  Object.values(platform).forEach((f) => f.mockReset());
  props.getPropertyDetails.mockReset();
});

describe("Tools", () => {
  it("computes price per sq.ft and recalculates on input", () => {
    render(<ToolPage slug="price" navigateTo={vi.fn()} />);
    // ₹90 lakh for 1,200 sq.ft is ₹7,500 per sq.ft.
    expect(screen.getAllByText("₹7,500").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Area"), { target: { value: "1500" } });
    expect(screen.getAllByText("₹6,000").length).toBeGreaterThan(0);
  });

  it("offers no loan or EMI calculators", () => {
    for (const slug of ["emi", "affordability", "loan-eligibility"]) {
      const { unmount } = render(<ToolPage slug={slug} navigateTo={vi.fn()} />);
      expect(screen.getByRole("heading", { level: 1, name: "Tool not found" })).toBeTruthy();
      unmount();
    }
  });

  it("shows a not-found state for an unknown tool", () => {
    render(<ToolPage slug="nope" navigateTo={vi.fn()} />);
    expect(screen.getAllByText(/tool/i).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Asking price")).toBeNull();
  });
});

describe("Compare", () => {
  it("is empty with a route to search when nothing is selected", async () => {
    const navigateTo = vi.fn();
    render(<ComparePage navigateTo={navigateTo} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find properties" }));
    expect(navigateTo).toHaveBeenCalledWith("search");
  });

  it("loads full details for each compared property and can remove one", async () => {
    toggleCompare({ id: 1, title: "Flat A", price: "5000000" });
    toggleCompare({ id: 2, title: "Flat B", price: "7000000" });
    props.getPropertyDetails.mockImplementation(async (id) => ({
      id: Number(id), title: `Flat ${id === "1" || id === 1 ? "A" : "B"}`, price: id == 1 ? "5000000" : "7000000",
      purpose: "sale", property_type: "apartment", city: "Pune", bedrooms: 2, area: "1000", is_verified: id == 1,
    }));
    render(<ComparePage navigateTo={vi.fn()} />);
    const table = await screen.findByRole("table");
    expect(props.getPropertyDetails).toHaveBeenCalledTimes(2);
    const verified = within(table).getByRole("row", { name: /legally verified/i });
    expect(verified.textContent).toMatch(/YesNo/);
    fireEvent.click(within(table).getByRole("button", { name: "Remove Flat B" }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(COMPARE_KEY)).map((x) => x.id)).toEqual([1]));
  });
});

describe("Site visits", () => {
  it("lets an owner confirm a requested visit with a time", async () => {
    const visit = {
      id: 9, property: 4, property_title: "Villa in Whitefield", preferred_date: "2026-12-20",
      preferred_slot_display: "Morning", status: "requested", status_display: "Requested", role: "owner",
      other_party: { name: "Ravi" }, note: "", owner_note: "",
    };
    platform.getSiteVisits.mockResolvedValue({ results: [visit] });
    platform.siteVisitAction.mockResolvedValue({ ...visit, status: "confirmed", status_display: "Confirmed", confirmed_time: "10:30:00" });
    render(<SiteVisitsPage navigateTo={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "For my properties" }));
    await waitFor(() => expect(platform.getSiteVisits).toHaveBeenLastCalledWith({ role: "owner", page_size: 50 }));
    fireEvent.click(await screen.findByRole("button", { name: /confirm/i }));
    const dialog = screen.getByRole("dialog", { name: /confirm the visit/i });
    fireEvent.change(within(dialog).getByLabelText(/exact time/i), { target: { value: "10:30" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm visit" }));
    await waitFor(() => expect(platform.siteVisitAction).toHaveBeenCalledWith(9, "confirm", { confirmed_time: "10:30", owner_note: "" }));
    expect(await screen.findByText("Confirmed")).toBeTruthy();
  });
});

describe("Agent / builder profile", () => {
  it("submits an application and then asks for documents", async () => {
    platform.getMyProfessional.mockResolvedValue({ profile: null });
    platform.createProfessional.mockResolvedValue({
      id: 3, kind: "builder", kind_display: "Builder", display_name: "Sunrise Homes", status: "pending",
      status_display: "Under review", documents: [],
    });
    render(<ProfessionalPage navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByLabelText(/builder \/ developer/i));
    fireEvent.change(screen.getByLabelText("Name buyers will see"), { target: { value: "Sunrise Homes" } });
    fireEvent.change(screen.getByLabelText(/company \/ firm/i), { target: { value: "Sunrise Pvt Ltd" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Pune" } });
    fireEvent.click(screen.getByRole("button", { name: /submit application/i }));
    await waitFor(() => expect(platform.createProfessional).toHaveBeenCalledTimes(1));
    expect(platform.createProfessional.mock.calls[0][0]).toMatchObject({
      kind: "builder", display_name: "Sunrise Homes", company_name: "Sunrise Pvt Ltd", city: "Pune", years_experience: null,
    });
    expect(await screen.findByText(/now upload your documents/i)).toBeTruthy();
    expect(screen.getByText(/review can.t start without them/i)).toBeTruthy();
  });
});
