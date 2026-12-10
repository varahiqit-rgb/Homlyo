import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listConversations: vi.fn(),
  getConversation: vi.fn(),
  startConversation: vi.fn(),
  getMessages: vi.fn(),
  sendMessage: vi.fn(),
  markConversationRead: vi.fn(),
  closeConversation: vi.fn(),
  reopenConversation: vi.fn(),
  assignConversation: vi.fn(),
  getChatUnread: vi.fn(),
}));
vi.mock("../../../api/chatApi", async () => ({ ...(await vi.importActual("../../../api/chatApi")), ...api }));
vi.mock("../../../api/propertyApi", () => ({ getEnquiryCounts: vi.fn().mockResolvedValue({ received_new: 0 }) }));
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Asha", email: "a@example.com" }, logout: vi.fn(), isAuthenticated: true, bootstrapped: true }),
}));

import Messages from "./Messages";
import AdminSupportChat from "../../../admin/pages/AdminSupportChat";

beforeAll(() => {
  window.scrollTo = () => {};
});

const conv = {
  id: 3, subject: "Property verification", status: "open", property: null, property_title: "",
  unread: 2, side: "member", last_message_at: "2026-12-04T10:00:00Z",
  last_message: { preview: "Please upload the tax receipt", from_staff: true, created_at: "2026-12-04T10:00:00Z" },
  member: { name: "Asha" },
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.getChatUnread.mockResolvedValue({ conversations: 1, messages: 2, open: 1, support_waiting: 4 });
  api.listConversations.mockResolvedValue({ count: 1, results: [conv] });
  api.getMessages.mockResolvedValue({ results: [], has_more: false, status: "open" });
  api.markConversationRead.mockResolvedValue({});
});

describe("Messages page", () => {
  it("lists conversations with unread counts, filters by status and opens a thread", async () => {
    render(<Messages navigateTo={vi.fn()} />);
    expect(await screen.findByText("Please upload the tax receipt")).toBeTruthy();
    expect(screen.getByLabelText("2 unread")).toBeTruthy();
    // Messages badge in the sidebar.
    expect(await screen.findByLabelText("2 new")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Closed" }));
    await waitFor(() => expect(api.listConversations).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "closed" })
    ));

    fireEvent.click(screen.getByText("Property verification"));
    await waitFor(() => expect(api.getMessages).toHaveBeenCalledWith(3));
    expect(screen.getByRole("button", { name: /all conversations/i })).toBeTruthy();
  });

  it("starts a new conversation with a topic", async () => {
    api.startConversation.mockResolvedValue({ ...conv, id: 4, subject: "My account", unread: 0 });
    render(<Messages navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /new conversation/i }));
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "My account" } });
    fireEvent.change(screen.getByLabelText("Your message"), { target: { value: "I can't change my phone number" } });
    fireEvent.click(screen.getByRole("button", { name: /start conversation/i }));
    await waitFor(() =>
      expect(api.startConversation).toHaveBeenCalledWith({
        message: "I can't change my phone number", subject: "My account", property: undefined,
      })
    );
  });

  it("shows an error state when the list fails", async () => {
    api.listConversations.mockRejectedValue({ status: 500 });
    render(<Messages navigateTo={vi.fn()} />);
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeTruthy();
  });
});

describe("Admin support chat", () => {
  it("lists every conversation with scope=all and filters by assignee", async () => {
    const staffConv = { ...conv, side: "staff", member: { name: "Asha", email: "a@example.com", id: 9 }, assigned_to: null };
    api.listConversations.mockResolvedValue({ count: 1, results: [staffConv] });
    api.getConversation.mockResolvedValue(staffConv);
    api.assignConversation.mockResolvedValue({ ...staffConv, assigned_to: { id: 1, name: "Ops" } });
    render(<AdminSupportChat />);
    expect(await screen.findByText("Asha")).toBeTruthy();
    expect(screen.getByText("Support:", { exact: false })).toBeTruthy();
    expect(api.listConversations).toHaveBeenCalledWith(expect.objectContaining({ scope: "all", status: "open" }));

    fireEvent.click(screen.getByRole("tab", { name: "Unassigned" }));
    await waitFor(() => expect(api.listConversations).toHaveBeenLastCalledWith(
      expect.objectContaining({ assigned: "none" })
    ));

    fireEvent.click(screen.getByText("Property verification"));
    expect(await screen.findByText(/a@example.com/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /assign to me/i }));
    await waitFor(() => expect(api.assignConversation).toHaveBeenCalledWith(3, "me"));
    expect(await screen.findByText("Ops")).toBeTruthy();
    expect(screen.getByPlaceholderText(/reply to the member/i)).toBeTruthy();
  });
});
