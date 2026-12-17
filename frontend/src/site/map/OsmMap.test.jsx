import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import OsmMap from "./OsmMap";
import { groupPins, latToY, lngToX, xToLng, yToLat } from "./geo";

const PUNE = { id: 1, lat: 18.559, lng: 73.7868, short: "₹ 75L", label: "Flat A" };
const SAME = { ...PUNE, id: 2, label: "Flat B" };
const MUMBAI = { id: 3, lat: 19.076, lng: 72.8777, short: "₹ 90L", label: "Flat C" };
const pin = (name) => screen.queryByRole("button", { name });
const tiles = (c) => [...c.querySelectorAll(".om__tile")];
// jsdom has no PointerEvent: send the pointer fields on a mouse event.
const pointer = (el, type, x, y, id = 1) => {
  const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperties(e, { pointerId: { value: id }, isPrimary: { value: id === 1 } });
  fireEvent(el, e);
};

describe("tile maths", () => {
  it("converts a position to pixels and back", () => {
    expect(xToLng(lngToX(73.7868, 16), 16)).toBeCloseTo(73.7868, 6);
    expect(yToLat(latToY(18.559, 16), 16)).toBeCloseTo(18.559, 6);
  });
  it("groups only pins that would overlap, and skips missing positions", () => {
    const sizes = groupPins([PUNE, SAME, MUMBAI, { id: 4, lat: undefined, lng: 1 }], 12).map((g) => g.items.length);
    expect(sizes).toEqual([2, 1]);
  });
});

describe("OsmMap", () => {
  it("one failed tile leaves the others; the grid message shows only when all fail, with a retry", () => {
    const { container } = render(<OsmMap points={[PUNE]} />);
    const before = tiles(container).length;
    fireEvent.error(tiles(container)[0]);
    expect(tiles(container)).toHaveLength(before - 1);
    expect(screen.queryByText(/unavailable/i)).toBeNull();
    while (tiles(container).length) fireEvent.error(tiles(container)[0]);
    expect(screen.getByText(/map images unavailable/i)).toBeTruthy();
    expect(pin("Flat A")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(tiles(container)).toHaveLength(before);
  });

  it("lists properties at the same spot so each can be selected", () => {
    const onSelect = vi.fn();
    render(<OsmMap points={[PUNE, SAME]} onSelect={onSelect} />);
    expect(pin("Flat B")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /2 properties here/i }));
    fireEvent.click(pin("Flat A"));
    fireEvent.click(pin("Flat B"));
    expect(onSelect.mock.calls).toEqual([[1], [2]]);
  });

  it("pick mode: dragging the pin moves it; a tap on it doesn't", () => {
    const onPick = vi.fn();
    render(<OsmMap points={[PUNE]} onPick={onPick} />);
    const el = pin("Flat A");
    pointer(el, "pointerdown", 100, 100);
    pointer(el, "pointerup", 100, 100);
    expect(onPick).not.toHaveBeenCalled();
    pointer(el, "pointerdown", 100, 100);
    pointer(el, "pointermove", 150, 60);
    pointer(el, "pointerup", 150, 60);
    const [lat, lng, zoom] = onPick.mock.calls[0];
    expect(lngToX(lng, zoom) - lngToX(PUNE.lng, zoom)).toBeCloseTo(50, 3);
    expect(latToY(lat, zoom) - latToY(PUNE.lat, zoom)).toBeCloseTo(-40, 3);
  });

  it("pick mode: goes to a position that came from elsewhere (device location)", () => {
    const { rerender } = render(<OsmMap points={[]} onPick={vi.fn()} />);
    rerender(<OsmMap points={[PUNE]} onPick={vi.fn()} />);
    const { left, top } = pin("Flat A").style;
    expect([parseFloat(left), parseFloat(top)].map(Math.round)).toEqual([400, 240]); // centre of 800x480
  });

  it("two fingers zoom and never place a pin", () => {
    const onPick = vi.fn();
    const { container } = render(<OsmMap points={[]} onPick={onPick} />);
    const map = screen.getByRole("application");
    const zoomOf = () => Number(tiles(container)[0].src.match(/org\/(\d+)\//)[1]);
    const z = zoomOf();
    pointer(map, "pointerdown", 100, 100, 1);
    pointer(map, "pointerdown", 200, 100, 2);
    pointer(map, "pointermove", 300, 100, 2);
    pointer(map, "pointerup", 300, 100, 2);
    pointer(map, "pointerup", 100, 100, 1);
    expect(zoomOf()).toBe(z + 1);
    expect(onPick).not.toHaveBeenCalled();
  });
});
