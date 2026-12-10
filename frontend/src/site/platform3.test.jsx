import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../admin/adminApi", async () => ({
  ...(await vi.importActual("../admin/adminApi")),
  getProfile: vi.fn().mockResolvedValue({ name: "Ada", email: "a***@example.com" }),
  getSystem: vi.fn().mockResolvedValue({
    environment: "production", debug: false, payments: { provider: "disabled", mode: "live", currency: "INR" },
    email_backend: "smtp", sms_provider: "console", jwt: { access_minutes: 15, refresh_days: 1 }, signed_in_as: "a***",
    scheduler: {
      healthy: false,
      jobs: [
        { job: "send_queued_emails", last_finished: "2026-12-09T10:00:00Z", last_ok: true, last_error: "", runs: 4, failures: 0, late: false },
        { job: "send_saved_search_alerts", last_finished: "2026-12-09T09:00:00Z", last_ok: false, last_error: "RuntimeError: smtp down", runs: 2, failures: 1, late: false },
      ],
    },
  }),
}));
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Ada" }, refreshUser: vi.fn(), isAuthenticated: true, bootstrapped: true }),
}));

import AdminSettings from "../admin/pages/AdminSettings";
import { PropertyGallery } from "../components/pages/PropertyDetails/PropertyFacts";
import { VideoTour } from "./pages/PropertyPage";
import { FilterChips } from "./pages/SearchPage";
import { CountUp } from "./Motion";
import { tileSrc } from "./map/geo";

const photos = {
  title: "Sunny flat",
  image: "/media/a.jpg",
  gallery: [
    { id: 2, kind: "photo", image: "/media/b.jpg", caption: "Kitchen" },
    { id: 3, kind: "photo", image: "/media/c.jpg", caption: "" },
  ],
};

describe("Full-screen gallery", () => {
  it("opens, steps with keys and buttons, and closes with Escape", () => {
    render(<PropertyGallery property={photos} />);
    fireEvent.click(screen.getByRole("button", { name: /full screen/i }));
    const dialog = screen.getByRole("dialog", { name: /sunny flat: photo 1 of 3/i });
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: /photo 2 of 3/i })).toBeTruthy();
    expect(within(dialog).getByText("Kitchen")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /previous photo/i }));
    expect(screen.getByRole("dialog", { name: /photo 1 of 3/i })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("swipes between photos on touch", () => {
    render(<PropertyGallery property={photos} />);
    const media = document.querySelector(".pd-media");
    fireEvent.pointerDown(media, { pointerType: "touch", clientX: 300, clientY: 100 });
    fireEvent.pointerUp(media, { pointerType: "touch", clientX: 200, clientY: 105 });
    expect(screen.getByText("2 / 3")).toBeTruthy();
  });
});

describe("Video tour", () => {
  it("loads the no-cookie player only after the visitor presses play", () => {
    render(<VideoTour url="https://www.youtube.com/watch?v=dQw4w9WgXcQ" title="Sunny flat" />);
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /play the video tour/i }));
    const frame = screen.getByTitle("Video tour: Sunny flat");
    expect(frame.getAttribute("src")).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  });

  it("keeps an outbound link for other hosts", () => {
    render(<VideoTour url="https://example.com/tour" title="Flat" />);
    expect(screen.getByRole("link", { name: /watch the video tour/i }).getAttribute("rel")).toContain("noopener");
  });
});

describe("Search filter chips", () => {
  it("lists active filters and removes one or all", () => {
    const update = vi.fn();
    render(<FilterChips filters={{ city: "Pune", property_type: "villa", min_price: "5000000", max_price: "", category: "buy" }} update={update} />);
    const list = screen.getByRole("list", { name: /active filters/i });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Remove filter: Villa" }));
    expect(update).toHaveBeenCalledWith({ property_type: "" });
    fireEvent.click(screen.getByRole("button", { name: /from ₹50 lakh/i }));
    expect(update).toHaveBeenLastCalledWith({ min_price: "", max_price: "" });
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ city: "", property_type: "", min_price: "" }));
  });

  it("renders nothing without filters", () => {
    const { container } = render(<FilterChips filters={{ category: "rent" }} update={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("Admin background jobs", () => {
  it("shows each job and flags a failure", async () => {
    render(<AdminSettings me={{ is_superuser: false }} navigateTo={vi.fn()} />);
    expect(await screen.findByText("Needs attention")).toBeTruthy();
    expect(screen.getByText("Saved-search alerts & digests")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByText(/run_scheduler/)).toBeTruthy();
  });
});

describe("Small helpers", () => {
  it("CountUp shows the real value at once without IntersectionObserver", () => {
    render(<CountUp value={1234} />);
    expect(screen.getAllByText("1,234").length).toBeGreaterThan(0);
  });

  it("builds tile URLs from a base or a provider template", () => {
    expect(tileSrc(5, 1, 2, "https://tile.openstreetmap.org")).toBe("https://tile.openstreetmap.org/5/1/2.png");
    expect(tileSrc(5, 1, 2, "https://t.example.com/s/{z}/{x}/{y}.png?key=k")).toBe("https://t.example.com/s/5/1/2.png?key=k");
  });
});

describe("No loans or EMI", () => {
  it("has no EMI or loan tool in the tools list", async () => {
    const { TOOLS } = await import("./tools/toolList");
    expect(TOOLS.map((t) => t.slug)).toEqual(["rental-yield", "area", "price", "stamp-duty"]);
    await waitFor(() => expect(TOOLS.some((t) => /emi|loan|afford/i.test(t.title))).toBe(false));
  });
});
