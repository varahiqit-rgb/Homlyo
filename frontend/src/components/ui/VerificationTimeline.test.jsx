import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";

import VerificationTimeline from "./VerificationTimeline";

const steps = [
  { key: "submitted", label: "Verification requested", state: "completed" },
  { key: "documents_received", label: "Documents received", state: "completed" },
  { key: "in_review", label: "Under review by the legal team", state: "current" },
  { key: "admin_review", label: "Additional Information Required", state: "pending" },
  { key: "decision", label: "Legal Verification Completed", state: "pending" },
];

describe("VerificationTimeline", () => {
  it("renders each server step with its state class", () => {
    const { container } = render(<VerificationTimeline steps={steps} />);
    expect(screen.getByText("Verification requested")).toBeTruthy();
    expect(container.querySelectorAll(".vt-step--completed").length).toBe(2);
    expect(container.querySelectorAll(".vt-step--current").length).toBe(1);
    expect(container.querySelectorAll(".vt-step--pending").length).toBe(2);
  });

  it("marks the rejected step", () => {
    const rejected = steps.map((s) =>
      s.key === "decision" ? { ...s, state: "rejected", label: "Rejected" } : s
    );
    const { container } = render(<VerificationTimeline steps={rejected} />);
    expect(container.querySelector(".vt-step--rejected")).toBeTruthy();
    expect(screen.getByText("Rejected")).toBeTruthy();
  });

  it("renders nothing when there are no steps", () => {
    const { container } = render(<VerificationTimeline steps={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
