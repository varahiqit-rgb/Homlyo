import { describe, it, expect } from "vitest";
import { journeySteps, verificationState } from "./verificationStatus";

const DOCS = [
  { doc_type: "ownership", status: "uploaded" },
  { doc_type: "address_proof", status: "uploaded" },
];
const states = (stateKey, docs = DOCS, timeline = []) =>
  Object.fromEntries(journeySteps(stateKey, docs, timeline).map((s) => [s.key, s.state]));

describe("five-step verification journey (only real server state)", () => {
  it("has exactly five steps in order", () => {
    expect(journeySteps("pending", DOCS).map((s) => s.key)).toEqual(["upload", "request", "received", "review", "decision"]);
  });

  it("not requested, nothing uploaded: only the upload step is current", () => {
    expect(states("not_requested", [])).toEqual({ upload: "current", request: "todo", received: "todo", review: "todo", decision: "todo" });
  });

  it("not requested, documents ready: the request is the next step", () => {
    expect(states("not_requested")).toEqual({ upload: "done", request: "current", received: "todo", review: "todo", decision: "todo" });
  });

  it("pending: documents are only 'received' once the server says so", () => {
    expect(states("pending").received).toBe("current");
    const timeline = [{ key: "documents_received", state: "completed" }];
    expect(states("pending", DOCS, timeline).received).toBe("done");
  });

  it("under review, more information, rejected and approved", () => {
    expect(states("in_review")).toEqual({ upload: "done", request: "done", received: "done", review: "current", decision: "todo" });
    expect(states("needs_info").review).toBe("attention");
    expect(states("needs_info").decision).toBe("todo");
    expect(states("rejected").decision).toBe("rejected");
    expect(states("approved")).toEqual({ upload: "done", request: "done", received: "done", review: "done", decision: "done" });
  });

  it("never marks the decision done unless the backend approved it", () => {
    for (const s of ["not_requested", "pending", "in_review", "needs_info", "rejected"]) {
      expect(states(s).decision).not.toBe("done");
    }
  });

  it("maps a correction request to 'needs_info' and a plain rejection to 'rejected'", () => {
    expect(verificationState({ verification_status: "rejected" }, [{ status: "needs_correction" }])).toBe("needs_info");
    expect(verificationState({ verification_status: "rejected", verification_needs_info: true })).toBe("needs_info");
    expect(verificationState({ verification_status: "rejected" }, [{ status: "verified" }])).toBe("rejected");
  });
});
