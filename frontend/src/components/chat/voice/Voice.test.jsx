import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getMessages: vi.fn(),
  markConversationRead: vi.fn(),
  blockConversation: vi.fn(),
  unblockConversation: vi.fn(),
  getIncomingCalls: vi.fn(),
  declineCall: vi.fn(),
  getIceServers: vi.fn(),
}));
vi.mock("../../../api/chatApi", async () => {
  const real = await vi.importActual("../../../api/chatApi");
  return { ...real, ...api };
});

import ChatThread from "../ChatThread";
import ConversationList from "../ConversationList";
import CallProvider from "./CallProvider";
import { CallContext } from "./callContext";
import { callSupportProblem, micErrorText } from "./webrtc";

beforeAll(() => {
  window.scrollTo = () => {};
});

const listingConv = {
  id: 11, kind: "listing", subject: "About: Sea-view flat", status: "open",
  property: { id: 4, title: "Sea-view flat", city: "Chennai" }, property_title: "Sea-view flat",
  side: "member", peer: { name: "Bob", role: "lister" }, blocked: false, blocked_by_me: false,
  unread: 0, last_message_at: "2026-12-04T10:00:00Z",
  last_message: { preview: "Yes it is", from_staff: true, created_at: "2026-12-04T10:00:00Z" },
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.markConversationRead.mockResolvedValue({});
  api.getMessages.mockResolvedValue({
    results: [
      { id: 1, kind: "text", body: "Is it available?", from_staff: false, sender_name: "Alice", mine: true, created_at: "2026-12-04T09:59:00Z" },
      { id: 2, kind: "call", body: "Missed voice call", from_staff: true, sender_name: "Bob", mine: false, created_at: "2026-12-04T10:00:00Z" },
      { id: 3, kind: "call", body: "Voice call · 2 min", from_staff: false, sender_name: "Alice", mine: true, created_at: "2026-12-04T10:05:00Z" },
    ],
    has_more: false,
    status: "open",
  });
});

function fakeCapableBrowser() {
  const saved = {
    rtc: window.RTCPeerConnection,
    secure: Object.getOwnPropertyDescriptor(window, "isSecureContext"),
    media: Object.getOwnPropertyDescriptor(navigator, "mediaDevices"),
  };
  window.RTCPeerConnection = function FakePeer() {};
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn() } });
  return () => {
    if (saved.rtc) window.RTCPeerConnection = saved.rtc;
    else delete window.RTCPeerConnection;
    if (saved.secure) Object.defineProperty(window, "isSecureContext", saved.secure);
    else delete window.isSecureContext;
    if (saved.media) Object.defineProperty(navigator, "mediaDevices", saved.media);
    else delete navigator.mediaDevices;
  };
}

const withCalls = (ui, value) => render(<CallContext.Provider value={value}>{ui}</CallContext.Provider>);

describe("Listing chat thread", () => {
  it("shows who you're chatting with and call-log lines", async () => {
    withCalls(<ChatThread conversation={listingConv} />, { call: vi.fn(), busy: false, problem: "" });
    expect(screen.getByText("Chat with Bob (lister)")).toBeTruthy();
    expect(await screen.findByText(/Missed voice call/)).toBeTruthy();
    expect(screen.getByText(/Missed voice call/).closest("p").className).toContain("is-missed");
    expect(screen.getByText(/Voice call · 2 min/).closest("p").className).not.toContain("is-missed");
    expect(screen.getByPlaceholderText("Message Bob…")).toBeTruthy();
  });

  it("starts a call from the thread header", async () => {
    const call = vi.fn();
    withCalls(<ChatThread conversation={listingConv} />, { call, busy: false, problem: "" });
    await screen.findByText("Is it available?");
    fireEvent.click(screen.getByRole("button", { name: /call/i }));
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ id: 11, peer: { name: "Bob", role: "lister" } }));
  });

  it("disables calling while another call is in progress or the browser can't call", async () => {
    const { unmount } = withCalls(<ChatThread conversation={listingConv} />, { call: vi.fn(), busy: true, problem: "" });
    await screen.findByText("Is it available?");
    expect(screen.getByRole("button", { name: /call/i }).disabled).toBe(true);
    unmount();
    withCalls(<ChatThread conversation={listingConv} />, { call: vi.fn(), busy: false, problem: "Voice calls need a secure (https) connection." });
    await screen.findByText("Is it available?");
    const btn = screen.getByRole("button", { name: /call/i });
    expect(btn.disabled).toBe(true);
    expect(btn.title).toMatch(/https/);
  });

  it("hides the call button when signed out (no call context)", async () => {
    render(<ChatThread conversation={listingConv} />);
    await screen.findByText("Is it available?");
    expect(screen.queryByRole("button", { name: /^call$/i })).toBeNull();
  });

  it("blocks the chat and replaces the composer", async () => {
    api.blockConversation.mockResolvedValue({ ...listingConv, blocked: true, blocked_by_me: true });
    withCalls(<ChatThread conversation={listingConv} />, { call: vi.fn(), busy: false, problem: "" });
    await screen.findByText("Is it available?");
    fireEvent.click(screen.getByRole("button", { name: /block/i }));
    expect(await screen.findByText(/You blocked this chat/)).toBeTruthy();
    expect(screen.queryByPlaceholderText("Message Bob…")).toBeNull();
    expect(screen.getByRole("button", { name: /call/i }).disabled).toBe(true);
    expect(screen.getByRole("button", { name: /unblock/i })).toBeTruthy();
  });

  it("the other side of a blocked chat can't unblock it", async () => {
    withCalls(<ChatThread conversation={{ ...listingConv, blocked: true, blocked_by_me: false }} />,
      { call: vi.fn(), busy: false, problem: "" });
    expect(await screen.findByText(/This chat has been blocked/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /block/i })).toBeNull();
  });
});

describe("Conversation list", () => {
  it("labels listing chats with the other person and support chats as Support", () => {
    render(
      <ConversationList
        items={[listingConv, { ...listingConv, id: 12, kind: "support", peer: { name: "HOMLYO Support", role: "support" }, property: null, property_title: "", subject: "My account" }]}
        onSelect={() => {}}
      />,
    );
    expect(screen.getAllByText("Bob").length).toBeGreaterThan(0);
    expect(screen.getByText("Support")).toBeTruthy();
    // Lister replied last in the listing chat: shown by name, not "You".
    expect(screen.getByText("Bob:")).toBeTruthy();
  });
});

describe("CallProvider incoming call", () => {
  it("rings and lets you decline", async () => {
    api.getIncomingCalls.mockResolvedValue({
      results: [{ id: 5, status: "ringing", role: "callee", peer_name: "Alice", offer: "v=0\r\n",
        conversation: { id: 11, kind: "listing", subject: "About: Sea-view flat", property_title: "Sea-view flat" } }],
    });
    api.declineCall.mockResolvedValue({ id: 5, status: "declined" });
    // jsdom has no WebRTC: pretend this is a capable browser on https.
    const restore = fakeCapableBrowser();
    try {
      expect(callSupportProblem()).toBe("");
      render(<CallProvider enabled><p>page</p></CallProvider>);
      expect(await screen.findByRole("alertdialog")).toBeTruthy();
      expect(screen.getByText("Alice is calling")).toBeTruthy();
      expect(screen.getByText("Sea-view flat")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /decline call/i }));
      await waitFor(() => expect(api.declineCall).toHaveBeenCalledWith(5));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    } finally {
      restore();
    }
  });

  it("does not poll for calls when the browser can't make them", () => {
    render(<CallProvider enabled><p>page</p></CallProvider>);
    expect(callSupportProblem()).not.toBe("");
    expect(api.getIncomingCalls).not.toHaveBeenCalled();
  });

  it("provides no call context when disabled (signed out)", () => {
    let seen = "unset";
    const Probe = () => (
      <CallContext.Consumer>{(v) => { seen = v; return null; }}</CallContext.Consumer>
    );
    render(<CallProvider enabled={false}><Probe /></CallProvider>);
    expect(seen).toBeNull();
  });
});

describe("webrtc helpers", () => {
  it("explains microphone errors in plain words", () => {
    expect(micErrorText({ name: "NotAllowedError" })).toMatch(/blocked/i);
    expect(micErrorText({ name: "NotFoundError" })).toMatch(/no microphone/i);
    expect(micErrorText({ name: "NotReadableError" })).toMatch(/another app/i);
  });

  it("says why calling isn't possible without WebRTC", () => {
    const had = window.RTCPeerConnection;
    delete window.RTCPeerConnection;
    expect(callSupportProblem()).toMatch(/doesn't support voice calls/);
    if (had) window.RTCPeerConnection = had;
  });
});
