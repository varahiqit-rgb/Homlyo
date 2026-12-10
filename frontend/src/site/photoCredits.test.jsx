import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ user: null, isAuthenticated: false, bootstrapped: true }),
}));

import Visual from "./media/Visual";

describe("Stock photos", () => {
  it("photos on the site carry no label or credit overlay", () => {
    const { container } = render(<Visual category="villas" seed={1} />);
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.textContent).toBe("");
    expect(container.querySelector("figcaption")).toBeNull();
  });
});
