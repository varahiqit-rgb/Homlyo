import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./adminApi", () => ({
  decideVerification: vi.fn(),
  getProperty: vi.fn(),
  getUser: vi.fn(),
  listOwnerVerifications: vi.fn(),
  listVerificationQueue: vi.fn(),
  openDocument: vi.fn(),
  reviewDocument: vi.fn(),
}));

import WhatsAppTemplateSection, {
  PropertyWhatsAppFollowup,
  UserWhatsAppFollowup,
  WHATSAPP_WEB_NOTICE,
} from "./WhatsAppTemplateSection";
import AdminVerifications from "./pages/AdminVerifications";
import { getUser, listOwnerVerifications, listVerificationQueue } from "./adminApi";

beforeEach(() => vi.clearAllMocks());

const textOf = (url) => new URL(url).searchParams.get("text");

describe("WhatsAppTemplateSection", () => {
  it("selects the suggested template and shows the sender number and notice", () => {
    render(
      <WhatsAppTemplateSection
        name="Asha"
        phone="+919876543210"
        suggestedKey="docs_missing"
        propertyTitle="Lake View Villa"
        city="Hyderabad"
      />
    );
    expect(screen.getByLabelText("Template").value).toBe("docs_missing");
    expect(screen.getByText(/HOMLYO WhatsApp \+91 83281 43084/)).toBeTruthy();
    expect(screen.getByText(WHATSAPP_WEB_NOTICE)).toBeTruthy();
    const message = screen.getByLabelText("Message preview (editable)").value;
    expect(message).toContain('"Lake View Villa" in Hyderabad');

    const link = screen.getByRole("link", { name: /Open a WhatsApp Web chat with \+91 98765 43210/ });
    expect(link.getAttribute("href").startsWith("https://wa.me/919876543210?text=")).toBe(true);
    expect(textOf(link.getAttribute("href"))).toBe(message);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("switching templates rebuilds the draft; edits go into the link", () => {
    render(<WhatsAppTemplateSection name="Asha" phone="+919876543210" suggestedKey="agent_followup" />);
    fireEvent.change(screen.getByLabelText("Template"), { target: { value: "otp_pending" } });
    const box = screen.getByLabelText("Message preview (editable)");
    expect(box.value).toMatch(/e-mail verification step is still pending/);

    fireEvent.change(box, { target: { value: "Custom note & more\nline 2" } });
    const href = screen.getByRole("link", { name: /Open a WhatsApp Web chat/ }).getAttribute("href");
    expect(textOf(href)).toBe("Custom note & more\nline 2");

    fireEvent.click(screen.getByRole("button", { name: /Reset to the/ }));
    expect(box.value).toMatch(/e-mail verification step is still pending/);
  });

  it("shows a notice and no link when there is no valid number", () => {
    for (const phone of ["", null, "+91******3210", "9876543210"]) {
      const { unmount } = render(<WhatsAppTemplateSection name="Asha" phone={phone} />);
      expect(screen.queryByRole("link")).toBeNull();
      expect(screen.getByText(/No valid international mobile number is on file/)).toBeTruthy();
      expect(screen.getByText("No valid number on file")).toBeTruthy();
      unmount();
    }
  });

  it("uses the account's country for a number stored without a country code", () => {
    render(<WhatsAppTemplateSection phone="9876543210" phoneCountry="IN" />);
    expect(screen.getByRole("link").getAttribute("href").startsWith("https://wa.me/919876543210")).toBe(true);
  });

  it("does not offer a link while the draft is empty", () => {
    render(<WhatsAppTemplateSection phone="+919876543210" />);
    fireEvent.change(screen.getByLabelText("Message preview (editable)"), { target: { value: "  " } });
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("Record adapters", () => {
  it("user record: suggests no_property for an account with no listings", () => {
    render(
      <UserWhatsAppFollowup
        user={{ id: 3, name: "Uma", mobile: "+919876543210", email_verified: true, property_count: 0, recent_properties: [] }}
      />
    );
    expect(screen.getByLabelText("Template").value).toBe("no_property");
  });

  it("user record: detects missing required documents from recent_properties[].documents", () => {
    const user = (vs, documents) => ({
      id: 3, name: "Uma", mobile: "+919876543210", email_verified: true, property_count: 1,
      recent_properties: [{ id: 5, title: "Garden House", city: "Pune", verification_status: vs, documents }],
    });
    const cases = [
      [user("pending", [{ doc_type: "ownership", status: "uploaded" }]), "docs_missing"],
      [user("not_requested", []), "docs_missing"],
      [user("in_review", [{ doc_type: "ownership", status: "in_review" }, { doc_type: "address_proof", status: "needs_correction" }]), "correction_needed"],
      [user("in_review", [{ doc_type: "ownership", status: "received" }, { doc_type: "address_proof", status: "received" }]), "verification_pending"],
      [user("approved", []), "agent_followup"],
      // An older API response without documents: missing documents are never assumed.
      [user("pending", undefined), "verification_pending"],
    ];
    for (const [u, expected] of cases) {
      const { unmount } = render(<UserWhatsAppFollowup user={u} />);
      expect(screen.getByLabelText("Template").value, expected).toBe(expected);
      unmount();
    }
  });

  it("property record: suggests correction with the reviewer's reason", () => {
    render(
      <PropertyWhatsAppFollowup
        property={{
          id: 5, title: "Garden House", city: "Pune", verification_status: "rejected",
          rejection_reason: "Upload a clearer sale deed.",
          documents: [{ id: 1, doc_type: "ownership", status: "needs_correction" }],
          owner: { id: 3, name: "Uma", mobile: "+919876543210", email_verified: true },
        }}
      />
    );
    expect(screen.getByLabelText("Template").value).toBe("correction_needed");
    expect(screen.getByLabelText("Message preview (editable)").value).toContain("Reviewer's note: Upload a clearer sale deed.");
  });

  it("property record without an owner renders nothing", () => {
    const { container } = render(<PropertyWhatsAppFollowup property={{ id: 5, owner: null }} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("Owner verification row opens the owner drawer", () => {
  const row = {
    id: 3, name: "Uma User", email: "uma@example.com", mobile: "+91******3210",
    email_verified: true, phone_verified: false, identity_docs: 1, identity_docs_verified: 0,
    ownership_docs: 0, ownership_docs_verified: 0, property_count: 1, verified_property_count: 0,
  };
  const openOwnersTab = async () => {
    listVerificationQueue.mockResolvedValue({ count: 0, results: [] }); // first tab
    listOwnerVerifications.mockResolvedValue({ count: 1, results: [row] });
    render(<AdminVerifications />);
    fireEvent.click(screen.getByRole("tab", { name: "Owner verification" }));
    const cell = await screen.findByText("Uma User");
    fireEvent.click(cell.closest("tr"));
  };

  it("loads the owner through getUser(id) and shows the follow-up", async () => {
    getUser.mockResolvedValue({
      id: 3, name: "Uma User", email: "uma@example.com", mobile: "+919876543210", phone_country: "IN",
      is_verified: true, email_verified: true, phone_verified: false, is_active: true,
      recent_properties: [{ id: 5, title: "Garden House", city: "Pune", verification_status: "in_review", created_at: "2026-01-01T00:00:00Z" }],
    });
    await openOwnersTab();
    const drawer = await screen.findByRole("dialog");
    expect(getUser).toHaveBeenCalledWith(3);
    await waitFor(() => expect(within(drawer).getByLabelText("Template").value).toBe("verification_pending"));
    expect(within(drawer).getByText("+919876543210")).toBeTruthy();
    expect(within(drawer).getByRole("link", { name: /Open a WhatsApp Web chat/ }).getAttribute("href"))
      .toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
  });

  it("owner drawer detects missing documents from the user detail", async () => {
    getUser.mockResolvedValue({
      id: 3, name: "Uma User", email: "uma@example.com", mobile: "+919876543210",
      is_verified: true, email_verified: true, phone_verified: false, is_active: true,
      recent_properties: [{ id: 5, title: "Garden House", city: "Pune", verification_status: "pending",
        created_at: "2026-01-01T00:00:00Z", documents: [{ doc_type: "address_proof", status: "uploaded" }] }],
    });
    await openOwnersTab();
    const drawer = await screen.findByRole("dialog");
    await waitFor(() => expect(within(drawer).getByLabelText("Template").value).toBe("docs_missing"));
    expect(within(drawer).getByLabelText("Message preview (editable)").value).toMatch(/proof of ownership and a property address proof/);
  });

  it("shows an error with retry when the owner cannot be loaded", async () => {
    getUser.mockRejectedValueOnce(Object.assign(new Error("HTTP 500"), { status: 500 }));
    await openOwnersTab();
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByRole("button", { name: /retry|try again/i })).toBeTruthy();
    expect(within(drawer).queryByLabelText("Template")).toBeNull();
  });

  it("handles a missing user record", async () => {
    getUser.mockResolvedValueOnce(null);
    await openOwnersTab();
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("No account details were returned for this owner.")).toBeTruthy();
    expect(within(drawer).queryByLabelText("Template")).toBeNull();
  });
});
