import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("../../api/chatApi", async () => {
  const real = await vi.importActual("../../api/chatApi");
  return { ...real, ...api };
});
const auth = vi.hoisted(() => ({ value: { isAuthenticated: true, bootstrapped: true } }));
vi.mock("../../auth/AuthContext", () => ({ useAuth: () => auth.value }));

import { openChat } from "../../api/chatApi";
import ChatThread from "./ChatThread";
import ChatWidget from "./ChatWidget";

beforeAll(() => {
  window.scrollTo = () => {};
});

const conv = {
  id: 7, subject: "Listing my property", status: "open", property: null, property_title: "",
  unread: 1, side: "member", last_message_at: "2026-12-04T10:00:00Z",
  last_message: { preview: "We can help", from_staff: true, created_at: "2026-12-04T10:00:00Z" },
};
const msgs = [
  { id: 1, body: "Hello <b>team</b>", from_staff: false, sender_name: "Asha", mine: true, created_at: "2026-12-04T09:59:00Z" },
  { id: 2, body: "We can help", from_staff: true, sender_name: "HOMLYO Support", mine: false, created_at: "2026-12-04T10:00:00Z" },
];

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  auth.value = { isAuthenticated: true, bootstrapped: true };
  api.getChatUnread.mockResolvedValue({ conversations: 1, messages: 1, open: 1 });
  api.listConversations.mockResolvedValue({ count: 1, results: [conv] });
  api.getMessages.mockImplementation((id, after) =>
    Promise.resolve({ results: after ? [] : msgs, has_more: false, status: "open" })
  );
  api.markConversationRead.mockResolvedValue({ last_read_id: 2 });
  api.sendMessage.mockImplementation((id, body) =>
    Promise.resolve({ id: 3, body, from_staff: false, sender_name: "Asha", mine: true, created_at: "2026-12-04T10:01:00Z" })
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ChatThread", () => {
  it("renders messages as text, marks read and sends with Enter", async () => {
    render(<ChatThread conversation={conv} />);
    expect(await screen.findByText("Hello <b>team</b>")).toBeTruthy(); // never parsed as HTML
    expect(document.querySelector(".ct__body b")).toBeNull();
    expect(screen.getByText("HOMLYO Support")).toBeTruthy();
    await waitFor(() => expect(api.markConversationRead).toHaveBeenCalledWith(7));

    const box = screen.getByLabelText("Message");
    fireEvent.change(box, { target: { value: "  Is verification required?  " } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith(7, "Is verification required?"));
    expect(await screen.findByText("Is verification required?")).toBeTruthy();
    expect(box.value).toBe("");
  });

  it("Shift+Enter does not send and empty messages are not sent", async () => {
    render(<ChatThread conversation={conv} />);
    const box = await screen.findByLabelText("Message");
    await screen.findByText("We can help");
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.change(box, { target: { value: "line one" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(api.sendMessage).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /send/i }).disabled).toBe(false);
  });

  it("shows the server error when sending fails and keeps the draft", async () => {
    api.sendMessage.mockRejectedValue({ status: 400, data: { detail: "This conversation is closed." } });
    render(<ChatThread conversation={conv} />);
    const box = await screen.findByLabelText("Message");
    await screen.findByText("We can help");
    fireEvent.change(box, { target: { value: "hi" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(box.value).toBe("hi");
  });

  it("closed conversations hide the composer and can be reopened", async () => {
    api.getMessages.mockResolvedValue({ results: msgs, has_more: false, status: "closed" });
    api.reopenConversation.mockImplementation(() => {
      api.getMessages.mockResolvedValue({ results: [], has_more: false, status: "open" });
      return Promise.resolve({ ...conv, status: "open" });
    });
    render(<ChatThread conversation={{ ...conv, status: "closed" }} />);
    expect(await screen.findByText(/this conversation is closed/i)).toBeTruthy();
    expect(screen.queryByLabelText("Message")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /reopen/i }));
    await waitFor(() => expect(api.reopenConversation).toHaveBeenCalledWith(7));
    expect(await screen.findByLabelText("Message")).toBeTruthy();
  });

  it("polls for new messages after the last id while visible", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<ChatThread conversation={conv} />);
    await screen.findByText("We can help");
    api.getMessages.mockResolvedValueOnce({
      results: [{ id: 9, body: "Any update?", from_staff: true, sender_name: "HOMLYO Support", mine: false, created_at: "2026-12-04T10:05:00Z" }],
      status: "open",
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4100);
    });
    expect(api.getMessages).toHaveBeenCalledWith(7, 2);
    expect(await screen.findByText("Any update?")).toBeTruthy();
  });
});

describe("ChatWidget", () => {
  it("guests get a sign-in prompt instead of conversations", async () => {
    auth.value = { isAuthenticated: false, bootstrapped: true };
    const navigateTo = vi.fn();
    render(<ChatWidget navigateTo={navigateTo} />);
    fireEvent.click(screen.getByRole("button", { name: /open homlyo live chat/i }));
    expect(screen.getByText(/sign in to chat with homlyo/i)).toBeTruthy();
    expect(api.listConversations).not.toHaveBeenCalled();
    expect(api.getChatUnread).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect(navigateTo).toHaveBeenCalledWith("login");
  });

  it("shows the unread badge, lists conversations and opens a thread", async () => {
    render(<ChatWidget navigateTo={vi.fn()} />);
    expect(await screen.findByRole("button", { name: /open homlyo live chat, 1 unread/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /open homlyo live chat/i }));
    fireEvent.click(await screen.findByText("Listing my property"));
    expect(await screen.findByText("Hello <b>team</b>")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /back to conversations/i }));
    expect(await screen.findByText("Your conversations")).toBeTruthy();
  });

  it("starts a new conversation about a property opened from elsewhere", async () => {
    api.listConversations.mockResolvedValue({ count: 0, results: [] });
    api.startConversation.mockResolvedValue({ ...conv, id: 8, subject: "About: Lake flat", property: { id: 5, title: "Lake flat" } });
    render(<ChatWidget navigateTo={vi.fn()} />);
    await act(async () => {
      openChat({ property: { id: 5, title: "Lake flat" } });
    });
    expect(await screen.findByText("Lake flat")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your message"), { target: { value: "Is the price negotiable?" } });
    fireEvent.click(screen.getByRole("button", { name: /start conversation/i }));
    await waitFor(() =>
      expect(api.startConversation).toHaveBeenCalledWith({ message: "Is the price negotiable?", subject: undefined, property: 5 })
    );
    expect(await screen.findByText("About: Lake flat")).toBeTruthy();
  });

  it("reuses an open conversation about the same property", async () => {
    api.listConversations.mockResolvedValue({ count: 1, results: [{ ...conv, property: { id: 5, title: "Lake flat" } }] });
    render(<ChatWidget navigateTo={vi.fn()} />);
    await act(async () => {
      openChat({ property: { id: 5, title: "Lake flat" } });
    });
    expect(await screen.findByText("Hello <b>team</b>")).toBeTruthy();
    expect(api.startConversation).not.toHaveBeenCalled();
  });
});
