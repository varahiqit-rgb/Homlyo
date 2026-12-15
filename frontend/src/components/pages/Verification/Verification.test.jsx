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
const auth = vi.hoisted(() => ({ role: "user" }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: 2, name: "Demo", email: "d@x.com", role: auth.role }, logout: vi.fn() }),
}));

import Verification from "./Verification";

const detail = (status, docs) => ({
  property_id: 8, verification_status: status, timeline: [], documents: docs, document_summary: {},
});

beforeEach(() => {
  auth.role = "user";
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
    await waitFor(() => expect(screen.getByRole("heading", { name: "In progress (1)" })).toBeTruthy());
    expect(screen.getByRole("heading", { name: "Not requested (1)" })).toBeTruthy();
    // The pending listing reads "Submitted", not a raw backend value.
    expect(screen.getAllByText("Submitted").length).toBeGreaterThan(0);
    expect(screen.queryByText(/review queue/i)).toBeNull();
  });

  it("keeps the request disabled until the required documents are uploaded", async () => {
    api.getPropertyVerification.mockResolvedValue(detail("not_requested", []));
    render(<Verification navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /fresh villa/i }));
    const btn = await screen.findByRole("button", { name: /request verification/i });
    expect(btn.disabled).toBe(true);
    expect(screen.getByText(/upload both required documents to request verification/i)).toBeTruthy();
    expect(screen.getByText("0 of 2 required uploaded")).toBeTruthy();
    expect(screen.getAllByText(/missing: upload this/i)).toHaveLength(2);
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

describe("Verification - status mapping and roles", () => {
  it("shows 'Additional information required' with the note when documents need correction", async () => {
    api.apiGetAllPages.mockResolvedValue([
      { id: 9, title: "Lake House", city: "Pune", state: "MH", verification_status: "rejected", verification_needs_info: true, is_owner: true },
    ]);
    api.getPropertyVerification.mockResolvedValue({
      ...detail("rejected", [
        { id: 1, doc_type: "ownership", status: "needs_correction", reviewer_note: "Page 2 is missing", original_name: "deed.pdf", created_at: "2026-12-01T10:00:00Z", reviewed_at: "2026-12-02T10:00:00Z" },
        { id: 2, doc_type: "address_proof", status: "verified", original_name: "bill.pdf", created_at: "2026-12-01T10:00:00Z" },
      ]),
      rejection_reason: "Please upload the full sale deed.",
    });
    render(<Verification navigateTo={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Needs your attention (1)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /lake house/i }));
    expect(await screen.findByText("Note from the legal team")).toBeTruthy();
    expect(screen.getByText("Please upload the full sale deed.")).toBeTruthy();
    expect(screen.getByText(/needs correction: page 2 is missing/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /upload corrected file/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /resubmit for review/i })).toBeTruthy();
    // Owners never see the reviewer's decision controls.
    expect(screen.queryByRole("button", { name: /^approve$/i })).toBeNull();
  });

  it("shows a plain rejection as 'Rejected'", async () => {
    api.apiGetAllPages.mockResolvedValue([
      { id: 10, title: "Old Flat", city: "Pune", state: "MH", verification_status: "rejected", verification_needs_info: false, is_owner: true },
    ]);
    api.getPropertyVerification.mockResolvedValue({ ...detail("rejected", []), rejection_reason: "Ownership could not be confirmed." });
    render(<Verification navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /old flat/i }));
    expect(await screen.findByText("Reason from the legal team")).toBeTruthy();
    expect(screen.getAllByText("Rejected").length).toBeGreaterThan(0);
  });

  it("maps every backend state to one clear label", async () => {
    const { verificationState, stateInfo } = await import("../../../utils/verificationStatus");
    const label = (p, docs) => stateInfo(verificationState(p, docs)).label;
    expect(label({ verification_status: "not_requested" })).toBe("Not requested");
    expect(label({ verification_status: "pending" })).toBe("Submitted");
    expect(label({ verification_status: "in_review" })).toBe("Under review");
    expect(label({ verification_status: "rejected" }, [{ status: "needs_correction" }])).toBe("Additional information required");
    expect(label({ verification_status: "rejected" }, [{ status: "verified" }])).toBe("Rejected");
    expect(label({ verification_status: "approved" })).toBe("Approved");
  });

  it("locks owner uploads while the legal team is reviewing", async () => {
    api.apiGetAllPages.mockResolvedValue([{ ...ROWS[0], verification_status: "in_review" }]);
    api.getPropertyVerification.mockResolvedValue(detail("in_review", [
      { id: 1, doc_type: "ownership", status: "in_review", original_name: "a.pdf" },
      { id: 2, doc_type: "address_proof", status: "received", original_name: "b.pdf" },
    ]));
    render(<Verification navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /pending plot/i }));
    expect(await screen.findByText("2 of 2 required uploaded")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^upload/i })).toBeNull();
  });
});

describe("Verification - after decisions", () => {
  const corrected = [
    { id: 1, doc_type: "ownership", status: "needs_correction", original_name: "old.pdf", created_at: "2026-12-01T10:00:00Z" },
    { id: 3, doc_type: "ownership", status: "uploaded", original_name: "new.pdf", created_at: "2026-12-03T10:00:00Z" },
    { id: 2, doc_type: "address_proof", status: "needs_correction", original_name: "bill.jpg", created_at: "2026-12-01T10:00:00Z" },
  ];

  it("an approved property no longer shows old 'needs correction' flags to the owner", async () => {
    api.apiGetAllPages.mockResolvedValue([{ ...ROWS[0], verification_status: "approved" }]);
    api.getPropertyVerification.mockResolvedValue(detail("approved", corrected));
    render(<Verification navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /pending plot/i }));
    expect(await screen.findByText(/legal team has verified this property/i)).toBeTruthy();
    expect(screen.queryByText(/upload a corrected file/i)).toBeNull();
  });

  it("warns the reviewer before approving while a required document still needs correction", async () => {
    auth.role = "legal_expert";
    api.apiGetAllPages.mockResolvedValue([{ ...ROWS[0], verification_status: "pending" }]);
    api.getPropertyVerification.mockResolvedValue(detail("pending", corrected));
    render(<Verification navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /pending plot/i }));
    expect(await screen.findByText(/1 required document is still marked/i)).toBeTruthy();
    // The newer ownership upload replaces the flagged one; approving stays possible.
    expect(screen.getByRole("button", { name: /^approve$/i }).disabled).toBe(false);
    expect(screen.getByRole("button", { name: /^start review$/i }).disabled).toBe(false);
    // Reviewers don't get owner upload buttons.
    expect(screen.queryByRole("button", { name: /^upload/i })).toBeNull();
  });
});
