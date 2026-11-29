import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll } from "vitest";

beforeAll(() => {
  window.scrollTo = () => {};
});

const auth = vi.hoisted(() => ({ user: null }));

vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: auth.user, logout: vi.fn() }),
}));
vi.mock("../../../api/notificationApi", () => ({
  getNotifications: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../api/visitApi", () => ({
  getMyVisits: vi.fn().mockResolvedValue([
    {
      id: 7, order_id: "SEC-1", visit_date: "2026-10-20", start_time: "09:00:00",
      end_time: "10:00:00", status: "completed", plan_name: "Standard",
      property: { title: "Sea View" }, executive_name: "Ravi",
      report: "Locks checked.", photos: [{ id: 1, caption: "Gate", download_url: "/x" }],
    },
  ]),
  getStaffActiveOrders: vi.fn().mockResolvedValue([
    { order_id: "SEC-2", plan_name: "Premium", owner_name: "Asha", end_date: "2026-12-31",
      property: { title: "Hill House", city: "Ooty", location: "Main Rd" }, has_scheduled_visit: false },
  ]),
  getStaffVisits: vi.fn().mockResolvedValue({ results: [] }),
  scheduleVisit: vi.fn(),
  updateVisit: vi.fn(),
  uploadVisitPhoto: vi.fn(),
  openVisitPhoto: vi.fn(),
}));

import StaffVisits from "./StaffVisits";
import Inspections from "../Inspections/Inspections";

describe("Security team visits page", () => {
  it("is refused to users without the capability", () => {
    auth.user = { role: "user", capabilities: { manage_assessments: false } };
    render(<StaffVisits navigateTo={vi.fn()} />);
    expect(screen.getByText(/only available to the HOMLYO security team/i)).toBeTruthy();
  });

  it("lists active orders for the security team", async () => {
    auth.user = { role: "security_executive", capabilities: { manage_assessments: true } };
    render(<StaffVisits navigateTo={vi.fn()} />);
    expect(await screen.findByText("Hill House")).toBeTruthy();
    expect(screen.getByText(/schedule visit/i)).toBeTruthy();
  });
});

describe("Owner inspections page", () => {
  it("shows completed visits with the report and photos", async () => {
    auth.user = { role: "user", name: "Owner" };
    render(<Inspections navigateTo={vi.fn()} />);
    screen.getByText("All").click();
    expect(await screen.findByText("Sea View")).toBeTruthy();
    expect(screen.getByText(/Locks checked\./)).toBeTruthy();
    expect(screen.getByText(/Gate/)).toBeTruthy();
  });
});
