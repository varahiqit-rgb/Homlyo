import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../auth/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));

import { WhySection } from "./WhyHomlyo";

describe("What we do, and what we never do", () => {
  it("shows do's and don'ts as two separate groups", () => {
    render(<WhySection navigateTo={vi.fn()} />);
    const dos = screen.getByRole("list", { name: "What we do" });
    const donts = screen.getByRole("list", { name: "What we never do" });
    const texts = (list) => within(list).getAllByRole("listitem").map((li) => li.textContent);
    expect(texts(dos)).toHaveLength(3);
    expect(texts(donts)).toHaveLength(3);
    // No mixing: every "don't" starts that way, no "do" does.
    expect(texts(donts).every((t) => /^We don’t/.test(t))).toBe(true);
    expect(texts(dos).some((t) => /^We don’t/.test(t))).toBe(false);
    expect(dos.closest("div")).not.toBe(donts.closest("div"));
  });
});
