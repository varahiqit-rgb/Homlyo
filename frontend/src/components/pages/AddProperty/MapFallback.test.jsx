import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The map stands in for a download / start-up failure: it throws until
// `mapWorks` is set, like a chunk that fails while the network is down.
const state = vi.hoisted(() => ({ mapWorks: false }));
vi.mock("../../../site/map/OsmMap", () => ({
  default: function FakeMap({ label }) {
    if (!state.mapWorks) throw new Error("Failed to fetch dynamically imported module");
    return <div role="application" aria-label={label} />;
  },
}));

import { LocationStep } from "./ListingSteps";
import { EMPTY_LISTING } from "../../../constants/listingForm";

afterEach(() => {
  state.mapWorks = false;
});

describe("Location step when the map can't load", () => {
  it("keeps the form usable and the typed data, and can try again", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const form = {
      ...EMPTY_LISTING, location: "12 MG Road", city: "Pune", state: "Maharashtra",
      latitude: "18.559", longitude: "73.7868",
    };
    const update = vi.fn();
    render(<LocationStep form={form} set={() => vi.fn()} update={update} errors={{}} />);
    fireEvent.click(screen.getByRole("button", { name: /move the pin on a map/i }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/map couldn’t load/i);
    // Nothing typed is lost and the coordinates can still be entered by hand.
    expect(screen.getByLabelText(/street address/i).value).toBe("12 MG Road");
    expect(screen.getByLabelText(/^city/i).value).toBe("Pune");
    expect(screen.getByLabelText(/^latitude/i).value).toBe("18.559");
    expect(screen.getByLabelText(/^longitude/i).value).toBe("73.7868");
    expect(update).not.toHaveBeenCalled();

    state.mapWorks = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("application", { name: /pick the property location/i })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    spy.mockRestore();
  });
});
