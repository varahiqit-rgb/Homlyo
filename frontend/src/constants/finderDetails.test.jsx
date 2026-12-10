import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import FinderFilters from "../components/listings/FinderFilters";
import {
  EMPTY_FILTERS,
  activeFilterCount,
  detailKeysFor,
  filtersToQuery,
  parseFilters,
  sanitizeFilters,
} from "./finder";

describe("HOMLYO-3 detail filters", () => {
  it("parses valid detail filters from a URL and drops bad ones", () => {
    const f = parseFilters(
      "furnishing=semi&availability=under_construction&possession_by=2027-06-30&facing=east"
      + "&min_parking=2&amenities=gym,lift&negotiable=1&listed_by=owner"
    );
    expect(f).toMatchObject({
      furnishing: "semi", availability: "under_construction", possession_by: "2027-06-30",
      facing: "east", min_parking: "2", amenities: "gym,lift", negotiable: "1", listed_by: "owner",
    });
    const bad = parseFilters(
      "furnishing=luxury&availability=soon&possession_by=tomorrow&facing=up&min_parking=-1"
      + "&amenities=<script>&negotiable=yes&listed_by=bot"
    );
    for (const k of ["furnishing", "availability", "possession_by", "facing", "min_parking", "amenities", "negotiable", "listed_by"]) {
      expect(bad[k]).toBe("");
    }
  });

  it("round-trips through the query string", () => {
    const f = { ...EMPTY_FILTERS, category: "buy", furnishing: "fully", amenities: "gym,lift", negotiable: "1" };
    const q = filtersToQuery(sanitizeFilters(f));
    expect(q).toContain("furnishing=fully");
    expect(q).toContain("amenities=gym%2Clift");
    expect(parseFilters(q)).toMatchObject({ furnishing: "fully", amenities: "gym,lift", negotiable: "1" });
  });

  it("land searches keep only land-relevant details", () => {
    expect(detailKeysFor({ ...EMPTY_FILTERS, category: "plots" })).toEqual(["facing", "amenities", "negotiable", "listed_by"]);
    const f = sanitizeFilters({
      ...EMPTY_FILTERS, category: "plots", furnishing: "fully", min_parking: "2", facing: "east", availability: "ready",
    });
    expect(f).toMatchObject({ furnishing: "", min_parking: "", availability: "", facing: "east" });
    // A land type chosen inside "All" behaves the same.
    expect(sanitizeFilters({ ...EMPTY_FILTERS, property_type: "plot", furnishing: "semi" }).furnishing).toBe("");
  });

  it("commercial searches have no facing filter; ready-to-move drops the possession date", () => {
    expect(detailKeysFor({ ...EMPTY_FILTERS, category: "commercial" })).not.toContain("facing");
    const f = sanitizeFilters({ ...EMPTY_FILTERS, availability: "ready", possession_by: "2027-01-01" });
    expect(f.possession_by).toBe("");
  });

  it("counts detail filters as active filters", () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, furnishing: "semi", amenities: "gym" })).toBe(2);
  });
});

function Harness({ initial }) {
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS, ...initial });
  return (
    <>
      <FinderFilters filters={filters} update={(p) => setFilters((f) => sanitizeFilters({ ...f, ...p }))} onClear={() => {}} />
      <output data-testid="q">{filtersToQuery(filters)}</output>
    </>
  );
}

describe("FinderFilters More filters", () => {
  it("residential searches offer furnishing, facing, parking and residential amenities", () => {
    render(<Harness initial={{ category: "rent" }} />);
    fireEvent.change(screen.getByLabelText("Furnishing"), { target: { value: "fully" } });
    fireEvent.change(screen.getByLabelText("Parking"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Gym" }));
    fireEvent.click(screen.getByRole("button", { name: "Lift" }));
    fireEvent.click(screen.getByLabelText("Price negotiable only"));
    const q = screen.getByTestId("q").textContent;
    expect(q).toContain("furnishing=fully");
    expect(q).toContain("min_parking=2");
    expect(q).toContain("amenities=gym%2Clift");
    expect(q).toContain("negotiable=1");
    expect(screen.queryByRole("button", { name: "Borewell" })).toBeNull();
  });

  it("plots show land amenities and no furnishing or parking", () => {
    render(<Harness initial={{ category: "plots" }} />);
    expect(screen.queryByLabelText("Furnishing")).toBeNull();
    expect(screen.queryByLabelText("Parking")).toBeNull();
    expect(screen.getByRole("button", { name: "Borewell" })).toBeTruthy();
    expect(screen.getByLabelText("Facing")).toBeTruthy();
  });

  it("hides the possession date for ready-to-move", () => {
    render(<Harness initial={{ category: "buy" }} />);
    expect(screen.getByLabelText("Possession by")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Availability"), { target: { value: "ready" } });
    expect(screen.queryByLabelText("Possession by")).toBeNull();
  });
});
