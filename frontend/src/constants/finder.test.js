import { describe, expect, it } from "vitest";

import {
  appliedFilters,
  filterErrors,
  filtersToQuery,
  parseFilters,
  sanitizeFilters,
  showsRooms,
} from "./finder";
import { pageWindow } from "../components/listings/pageWindow";

describe("finder filter rules", () => {
  it("parses only known, valid values", () => {
    const f = parseFilters("category=gated&purpose=use&ordering=area_asc&min_price=12abc&page=3&q=%20x%20");
    expect(f.category).toBe("gated");
    expect(f.purpose).toBe(""); // legacy "use" is not a search option
    expect(f.ordering).toBe("area_asc");
    expect(f.min_price).toBe("");
    expect(f.page).toBe("3");
    expect(f.q).toBe("x");
  });

  it("drops filters the category does not show", () => {
    const f = sanitizeFilters({ category: "buy", purpose: "rent", min_bedrooms: "2", project: "x" });
    expect(f.purpose).toBe("");
    expect(f.project).toBe("");
    expect(f.min_bedrooms).toBe("2");
    const plots = sanitizeFilters({ category: "plots", property_type: "villa", min_bedrooms: "2" });
    expect(plots.property_type).toBe("");
    expect(plots.min_bedrooms).toBe("");
  });

  it("rooms only for residential types", () => {
    expect(showsRooms({ category: "", property_type: "" })).toBe(true);
    expect(showsRooms({ category: "", property_type: "shop" })).toBe(false);
    expect(showsRooms({ category: "commercial", property_type: "" })).toBe(false);
  });

  it("invalid ranges are reported and not applied", () => {
    const f = { ...parseFilters(""), min_area: "500", max_area: "100", pincode: "56" };
    expect(Object.keys(filterErrors(f)).sort()).toEqual(["area", "pincode"]);
    const q = new URLSearchParams(filtersToQuery(appliedFilters(f)));
    expect(q.get("min_area")).toBeNull();
    expect(q.get("pincode")).toBeNull();
  });

  it("pagination window", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(5, 10)).toEqual([1, "gap-4", 4, 5, 6, "gap-10", 10]);
  });
});

describe("Rent / Lease search", () => {
  it("asks the API for rent and lease together; other purposes are unchanged", async () => {
    const { apiFilters, filtersToQuery, EMPTY_FILTERS } = await import("./finder");
    const q = (patch) => new URLSearchParams(filtersToQuery(apiFilters({ ...EMPTY_FILTERS, category: "commercial", ...patch })));
    expect(q({ purpose: "rent" }).get("purpose")).toBe("rent,lease");
    expect(q({ purpose: "sale" }).get("purpose")).toBe("sale");
    expect(q({}).get("purpose")).toBeNull();
  });
});
