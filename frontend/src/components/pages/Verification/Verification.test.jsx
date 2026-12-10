import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.scrollTo = () => {};
  window.matchMedia =
    window.matchMedia ||
    (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

const ROWS = [
  { id: 7, title: "Pending Plot", city: "Guntur", state: "AP", verification_status: "pending", is_verified: false, is_owner: true },
  { id: 8, title: "Fresh Villa", city: "Pune", state: "Maharashtra", verification_status: "not_requested", is_verified: false, is_owner: true },
];
const api = vi.hoisted(() => ({
  apiGetAllPages: vi.fn(),
  getPropertyVerification: vi.fn(),
  requestVerification: vi.fn(),
}));

vi.mock("../../../api/api", () => ({
  apiGetAllPages: (...a) => api.apiGetAllPages(...a),
  fetchAuthedBlobUrl: vi.fn(),
  apiGet: vi.fn().mockResolvedValue([]),
  API_BASE_URL: "http://x",
}));
vi.mock("../../../api/propertyApi", () => ({
  getPropertyVerification: (...a) => api.getPropertyVerification(...a),
  requestVerification: (...a) => api.requestVerification(...a),
  uploadPropertyDocument: vi.fn(),
  submitPropertyForVerification: vi.fn(),
  reviewPropertyDocument: vi.fn(),
  verifyProperty: vi.fn(),
  patchProperty: vi.fn(),
  getEnquiryCounts: vi.fn().mockResolvedValue({ received_new: 0 }),
}));
vi.mock("../../../api/notificationApi", () => ({
  getNotifications: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: 2, name: "Demo", email: "d@x.com", role: "user" }, logout: vi.fn() }),
}));

import Verification from "./Verification";

const detail = (status, docs) => ({
  property_id: 8, verification_status: status, timeline: [], documents: docs, document_summary: {},
});

beforeEach(() => {
  sessionStorage.clear();
  api.apiGetAllPages.mockReset().mockResolvedValue(ROWS);
  api.getPropertyVerification.mockReset();
  api.requestVerification.mockReset().mockResolvedValue({ id: 8, verification_status: "pending" });
});

describe("Verification centre", () => {
  it("groups the owner's listings by server state, including not requested", async () => {
    render(<Verification navigateTo={vi.fn()} />);
    expect(await screen.findByText("Pending Plot")).toBeTruthy();
    expect(api.apiGetAllPages).toHaveBeenCalledWith("/api/properties/properties/?mine=1");
    await waitFor(() => expect(screen.getByText(/requested - waiting for review \(1\)/i)).toBeTruthy());
    expect(screen.getByText(/not requested yet \(1\)/i)).toBeTruthy();
    expect(screen.queryByText(/review queue/i)).toBeNull();
  });

  it("keeps the request disabled until the required documents are uploaded", async () => {
    api.getPropertyVerification.mockResolvedValue(detail("not_requested", []));
    render(<Verification navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /fresh villa/i }));
    const btn = await screen.findByRole("button", { name: /request verification/i });
    expect(btn.disabled).toBe(true);
    expect(screen.getByText(/hasn't been requested/i)).toBeTruthy();
  });

  it("asks for confirmation before requesting verification", async () => {
    api.getPropertyVerification.mockResolvedValue(detail("not_requested", [
      { id: 1, doc_type: "ownership", status: "uploaded", original_name: "a.pdf" },
      { id: 2, doc_type: "address_proof", status: "uploaded", original_name: "b.pdf" },
    ]));
    render(<Verification navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /fresh villa/i }));
    fireEvent.click(await screen.findByRole("button", { name: /request verification/i }));
    expect(api.requestVerification).not.toHaveBeenCalled();
    expect(await screen.findByText("Request Property Verification?")).toBeTruthy();
    const confirm = screen.getAllByRole("button", { name: /request verification/i }).at(-1);
    fireEvent.click(confirm);
    await waitFor(() => expect(api.requestVerification).toHaveBeenCalledWith(8));
    expect(await screen.findByText(/verification requested\. the legal team/i)).toBeTruthy();
  });
});
