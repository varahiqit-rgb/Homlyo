import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LISTING = {
  id: 41, title: "2 BHK near the metro", price: "28000", purpose: "lease", property_type: "plot", city: "Pune",
  state: "Maharashtra", location: "Baner", area: "1050", status: "available", listed_by: "agent", is_owner: false,
  verification_status: "not_requested", is_verified: false, images: [], amenities: [],
};

vi.mock("../../../api/propertyApi", () => ({
  getPropertyDetails: vi.fn(),
  verifyProperty: vi.fn(),
  contactPropertyOwner: vi.fn(),
}));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: true, user: { id: 9, role: "user", name: "Buyer" }, logout: vi.fn() }),
}));
vi.mock("../../ui/AppShell", () => ({ default: ({ children }) => <div>{children}</div> }));

import PropertyDetails from "./PropertyDetails";
import { OPEN_CHAT_EVENT } from "../../../api/chatApi";
import { getPropertyDetails } from "../../../api/propertyApi";

const opened = [];
const onOpen = (e) => opened.push(e.detail);

beforeEach(() => {
  opened.length = 0;
  window.sessionStorage.setItem("homlyo_nav_payload", JSON.stringify(41));
  window.addEventListener(OPEN_CHAT_EVENT, onOpen);
});
afterEach(() => {
  window.sessionStorage.clear();
  window.removeEventListener(OPEN_CHAT_EVENT, onOpen);
});

describe("Property details: who a chat goes to", () => {
  it("offers a live chat + voice call with the lister, separate from HOMLYO support", async () => {
    getPropertyDetails.mockResolvedValue(LISTING);
    render(<PropertyDetails navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /live chat & voice call with the agent/i }));
    expect(opened).toEqual([{ property: { id: 41, title: LISTING.title }, withLister: true }]);

    fireEvent.click(screen.getByRole("button", { name: /ask the homlyo team about this property/i }));
    expect(opened[1]).toEqual({ property: { id: 41, title: LISTING.title } }); // support, not the lister
  });

  it("doesn't offer the owner a chat with themself", async () => {
    getPropertyDetails.mockResolvedValue({ ...LISTING, is_owner: true });
    render(<PropertyDetails navigateTo={vi.fn()} />);
    await screen.findByRole("button", { name: /ask the homlyo team/i });
    expect(screen.queryByRole("button", { name: /live chat & voice call/i })).toBeNull();
  });
});
