import { StrictMode, useRef, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSiteEffects } from "./effects";

// Minimal IntersectionObserver double: records the live observers so a test
// can scroll an element "into view".
let observers = [];
class FakeIO {
  constructor(cb) { this.cb = cb; this.els = new Set(); observers.push(this); }
  observe(el) { this.els.add(el); }
  unobserve(el) { this.els.delete(el); }
  disconnect() { this.els.clear(); observers = observers.filter((o) => o !== this); }
}
const scrollIntoView = (el) =>
  act(() => observers.filter((o) => o.els.has(el)).forEach((o) => o.cb([{ target: el, isIntersecting: true }])));

function Page() {
  const ref = useRef(null);
  const [active, setActive] = useState(false);
  useSiteEffects(ref);
  return (
    <div ref={ref}>
      <article data-testid="above" className="wy-card">Above the fold</article>
      <article data-testid="below" className={`wy-card${active ? " is-active" : ""}`}>Below the fold</article>
      <button type="button" onClick={() => setActive(true)}>re-render</button>
    </div>
  );
}

beforeEach(() => {
  observers = [];
  vi.stubGlobal("IntersectionObserver", FakeIO);
  vi.stubGlobal("matchMedia", (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect() {
    const top = this.dataset?.testid === "below" ? 2000 : 10;
    return { top, bottom: top + 100, left: 0, right: 100, width: 100, height: 100 };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.classList.remove("js-motion");
});

describe("scroll reveal", () => {
  it("shows on-screen content at once and below-the-fold content on scroll, even in StrictMode", () => {
    render(<StrictMode><Page /></StrictMode>);
    expect(screen.getByTestId("above").dataset.reveal).toBe("in");
    const below = screen.getByTestId("below");
    // The effect ran twice: the element is either already shown or watched
    // by the surviving observer - never hidden with nobody watching (the bug).
    const watched = observers.some((o) => o.els.has(below));
    expect(below.dataset.reveal === "in" || watched).toBe(true);
    scrollIntoView(below);
    expect(below.dataset.reveal).toBe("in");
  });

  it("fades content in only when it scrolls into view", () => {
    render(<Page />);
    const below = screen.getByTestId("below");
    expect(below.dataset.reveal).toBe("wait");
    scrollIntoView(below);
    expect(below.dataset.reveal).toBe("in");
  });

  it("stays visible when React re-renders the element's className", () => {
    render(<Page />);
    const below = screen.getByTestId("below");
    scrollIntoView(below);
    fireEvent.click(screen.getByRole("button", { name: "re-render" }));
    expect(below.className).toContain("is-active");
    expect(below.dataset.reveal).toBe("in");
  });

  it("never leaves content hidden after unmount of the effect", () => {
    const { unmount, container } = render(<Page />);
    const below = screen.getByTestId("below");
    expect(below.dataset.reveal).toBe("wait");
    unmount();
    expect(container.innerHTML).toBe("");
    expect(below.dataset.reveal).toBe("in");
  });
});
