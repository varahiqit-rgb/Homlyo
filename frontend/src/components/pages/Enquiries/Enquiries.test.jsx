import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

const api = vi.hoisted(() => ({
  getEnquiries: vi.fn(),
  getEnquiryCounts: vi.fn(),
  setEnquiryStatus: vi.fn(),
}));
vi.mock("../../../api/propertyApi", () => api);
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Owner", email: "o@example.com" }, logout: vi.fn() }),
}));

import Enquiries from "./Enquiries";

beforeAll(() => {
  window.scrollTo = () => {};
});

const received = {
  id: 11, direction: "received", property: { id: 5, title: "Lake flat", city: "Pune" },
  property_title: "Lake flat", message: "Is it available?", sender_name: "Asha",
  recipient_name: "Owner", status: "new", status_display: "New", created_at: "2026-12-01T10:00:00Z",
};
const sent = {
  id: 12, direction: "sent", property: null, property_title: "Old villa",
  message: "Can I visit?", sender_name: "Owner", recipient_name: "Ravi",
  status: "new", status_display: "New", created_at: "2026-12-02T10:00:00Z",
};

beforeEach(() => {
  api.getEnquiries.mockReset().mockImplementation((qs) =>
    Promise.resolve({ count: 1, results: [qs.includes("box=sent") ? sent : received] })
  );
  api.getEnquiryCounts.mockReset().mockResolvedValue({ received: 1, received_new: 1, sent: 1 });
  api.setEnquiryStatus.mockReset().mockImplementation((id, status) =>
    Promise.resolve({ ...received, status, status_display: status[0].toUpperCase() + status.slice(1) })
  );
});

describe("Enquiries", () => {
  it("lists received enquiries with the sender's display name only", async () => {
    render(<Enquiries navigateTo={vi.fn()} />);
    expect(await screen.findByText("Is it available?")).toBeTruthy();
    expect(screen.getByText("From Asha")).toBeTruthy();
    expect(new URLSearchParams(api.getEnquiries.mock.calls[0][0]).get("box")).toBe("received");
  });

  it("lets the recipient mark an enquiry read and close it", async () => {
    render(<Enquiries navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /mark read/i }));
    await waitFor(() => expect(api.setEnquiryStatus).toHaveBeenCalledWith(11, "read"));
    expect(await screen.findByText("Enquiry marked read.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^close$/i }));
    await waitFor(() => expect(api.setEnquiryStatus).toHaveBeenCalledWith(11, "closed"));
  });

  it("sent enquiries have no status actions and show removed listings", async () => {
    render(<Enquiries navigateTo={vi.fn()} />);
    await screen.findByText("Is it available?");
    fireEvent.click(within(screen.getByRole("group", { name: /enquiry box/i })).getByRole("button", { name: /sent/i }));
    expect(await screen.findByText("Can I visit?")).toBeTruthy();
    expect(screen.getByText("To Ravi")).toBeTruthy();
    expect(screen.getByText("(listing removed)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /mark read/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^close$/i })).toBeNull();
  });

  it("filters by status on the server", async () => {
    render(<Enquiries navigateTo={vi.fn()} />);
    await screen.findByText("Is it available?");
    fireEvent.click(screen.getByRole("button", { name: /^closed$/i }));
    await waitFor(() =>
      expect(new URLSearchParams(api.getEnquiries.mock.calls.at(-1)[0]).get("status")).toBe("closed")
    );
  });

  it("shows empty and error states", async () => {
    api.getEnquiries.mockResolvedValueOnce({ count: 0, results: [] });
    const { unmount } = render(<Enquiries navigateTo={vi.fn()} />);
    expect(await screen.findByText("No enquiries received yet")).toBeTruthy();
    unmount();
    api.getEnquiries.mockRejectedValueOnce(new Error("Enquiries unavailable"));
    render(<Enquiries navigateTo={vi.fn()} />);
    expect(await screen.findByText("Enquiries unavailable")).toBeTruthy();
  });
});
