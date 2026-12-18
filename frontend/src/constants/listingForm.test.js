import { describe, expect, it } from "vitest";

import {
  EMPTY_LISTING,
  LISTING_CATEGORIES,
  purposesFor,
  categoryOfListing,
  changedFields,
  detailFields,
  fromListing,
  photoError,
  stepErrors,
  toPayload,
  typesFor,
} from "./listingForm";

const base = {
  ...EMPTY_LISTING, title: "Nice home", description: "A lovely place to live.", location: "1 Road",
  city: "Pune", state: "Maharashtra", price: "5000000", area: "1000",
};

describe("listing form rules", () => {
  it("covers six categories (Sell, Rent / Lease) with valid types and purposes", () => {
    expect(LISTING_CATEGORIES.map((c) => c.key)).toEqual(
      ["buy", "rent", "commercial", "plots", "new_projects", "gated"]);
    expect(LISTING_CATEGORIES[0].label).toBe("Sell");
    // Rent and lease share one category; its owner picks "Rent out" or "Lease out".
    const rent = LISTING_CATEGORIES.find((c) => c.key === "rent");
    expect(rent.label).toBe("Rent / Lease");
    expect(rent.purposes).toEqual(["rent", "lease"]);
    expect(LISTING_CATEGORIES.find((c) => c.key === "commercial").purposes).toEqual(["sale", "rent", "lease"]);
    expect(LISTING_CATEGORIES.filter((c) => c.purposes.includes("lease")).map((c) => c.key)).toEqual(["rent", "commercial"]);
    // Open Plot keeps the stored value "plot"; Open Land is its own type.
    expect(typesFor("plots").map((t) => [t.key, t.label])).toEqual([
      ["plot", "Open Plot"], ["open_land", "Open Land"], ["agricultural_land", "Agricultural Land"]]);
    // Sell and Rent / Lease both offer Open Plot and Open Land next to homes.
    for (const key of ["buy", "rent"]) {
      const types = typesFor(key).map((t) => [t.key, t.label]);
      expect(types).toEqual(expect.arrayContaining([["plot", "Open Plot"], ["open_land", "Open Land"]]));
      expect(types.map(([k]) => k)).not.toContain("agricultural_land");
      expect(types.map(([k]) => k)).toEqual(expect.arrayContaining(["apartment", "villa", "house", "builder_floor"]));
    }
    expect(typesFor("commercial").every((t) => t.group === "commercial")).toBe(true);
  });

  it("shows only the fields that apply", () => {
    const plot = detailFields({ category: "plots", property_type: "plot", purpose: "sale" });
    expect(plot.rooms || plot.furnishing || plot.floor_number || plot.floor_plan).toBe(false);
    const lease = detailFields({ category: "commercial", property_type: "office", purpose: "lease" });
    expect(lease.lease_duration_months && lease.security_deposit).toBe(true);
    expect(lease.rooms).toBe(false);
    const villa = detailFields({ category: "gated", property_type: "villa", purpose: "sale" });
    expect(villa.plot_area && villa.project_name).toBe(true);
    expect(villa.floor_number).toBe(false);
    expect(detailFields({ category: "new_projects", property_type: "apartment", purpose: "sale" }).developer_name).toBe(true);
  });

  it("requires only essential fields, with clear messages", () => {
    expect(stepErrors("category", { ...base, title: "x", description: "" })).toMatchObject({
      title: expect.stringMatching(/at least 4/), description: expect.any(String) });
    expect(stepErrors("location", { ...base, city: "", state: "" })).toHaveProperty("state");
    expect(stepErrors("location", { ...base, category: "gated", property_type: "villa" }))
      .toHaveProperty("project_name", "Enter the community's name.");
    expect(stepErrors("details", base)).toEqual({});
    expect(stepErrors("location", { ...base, pincode: "12345" })).toHaveProperty("pincode");
  });

  it("validates detail ranges and cross-field rules", () => {
    const e = stepErrors("details", {
      ...base, carpet_area: "2000", floor_number: "12", total_floors: "10", balconies: "2.5",
      security_deposit: "-1", listed_by: "agent", agent_name: "",
    });
    expect(Object.keys(e).sort()).toEqual(
      ["agent_name", "balconies", "carpet_area", "floor_number", "security_deposit"]);
  });

  it("sends no irrelevant fields and sets category flags", () => {
    const p = toPayload({ ...base, category: "plots", property_type: "plot", bedrooms: "3",
      furnishing: "fully", amenities: ["gym", "boundary_wall"] });
    expect(p.bedrooms).toBe(0);
    expect(p.furnishing).toBe("");
    expect(p.amenities).toEqual(["boundary_wall"]);
    const g = toPayload({ ...base, category: "gated", property_type: "villa", project_name: " Palm " });
    expect(g.in_gated_community).toBe(true);
    expect(g.project_name).toBe("Palm");
    expect(toPayload({ ...base, listed_by: "owner", agent_name: "X" }).agent_name).toBe("");
  });

  it("round-trips an existing listing and diffs only real changes", () => {
    const listing = { ...toPayload(base), id: 1, price: "5000000.00", area: "1000.00", carpet_area: null,
      amenities: [], purpose: "sale" };
    const form = fromListing(listing);
    expect(categoryOfListing(listing)).toBe("buy");
    expect(changedFields(toPayload(form), listing)).toEqual({});
    expect(changedFields(toPayload({ ...form, furnishing: "semi" }), listing)).toEqual({ furnishing: "semi" });
    expect(fromListing({ ...listing, purpose: "use" }).legacyUse).toBe(true);
  });

  it("reopens Open Plot / Open Land in the right category and keeps the type", () => {
    for (const property_type of ["plot", "open_land"]) {
      for (const purpose of ["rent", "lease"]) {
        const l = { ...toPayload(base), id: 2, property_type, purpose, amenities: [] };
        expect(categoryOfListing(l)).toBe("rent");
        const f = fromListing(l);
        expect(f.property_type).toBe(property_type);
        expect(typesFor(f.category).some((t) => t.key === property_type)).toBe(true);
        expect(purposesFor(f)).toContain(purpose);
      }
      const sale = { ...toPayload(base), id: 3, property_type, purpose: "sale", amenities: [] };
      expect(categoryOfListing(sale)).toBe("plots");
      expect(fromListing(sale).property_type).toBe(property_type);
    }
  });

  it("checks photo type and size in the browser", () => {
    expect(photoError({ name: "a.jpg", type: "image/jpeg", size: 1000 })).toBe("");
    expect(photoError({ name: "a.gif", type: "image/gif", size: 1000 })).toMatch(/JPG, PNG or WEBP/);
    expect(photoError({ name: "a.png", type: "image/png", size: 6 * 1024 * 1024 })).toMatch(/5 MB/);
    // Other names / types browsers and Windows give real JPEGs are fine; the server checks content.
    expect(photoError({ name: "scan.JFIF", type: "image/jpeg", size: 1000 })).toBe("");
    expect(photoError({ name: "a.jpg", type: "image/pjpeg", size: 1000 })).toBe("");
    expect(photoError({ name: "a.jpg", type: "", size: 1000 })).toBe("");
    expect(photoError({ name: "a.heic", type: "image/heic", size: 1000 })).toMatch(/JPG, PNG or WEBP/);
    expect(photoError({ name: "a.jpg", type: "image/jpeg", size: 0 })).toMatch(/empty/);
  });
});

describe("lease listings", () => {
  it("can be created under Rent / Lease and commercial, and edited", () => {
    expect(purposesFor({ ...EMPTY_LISTING, category: "commercial" })).toEqual(["sale", "rent", "lease"]);
    expect(purposesFor({ ...EMPTY_LISTING, category: "rent" })).toEqual(["rent", "lease"]);
    expect(stepErrors("category", { ...EMPTY_LISTING, category: "rent", property_type: "apartment", purpose: "lease" }).purpose)
      .toBeUndefined();
    // A leased home opens in the Rent / Lease category when edited, not Sell.
    expect(fromListing({ id: 4, title: "Leased flat", description: "A flat on lease.", purpose: "lease",
      property_type: "apartment", city: "Pune", state: "Maharashtra", location: "FC Road", price: "300000" }).category)
      .toBe("rent");
    const old = fromListing({ id: 3, title: "Office on lease", description: "Ground floor office.", purpose: "lease",
      property_type: "office", city: "Pune", state: "Maharashtra", location: "FC Road", price: "900000" });
    expect(old.category).toBe("commercial");
    expect(purposesFor(old)).toEqual(["sale", "rent", "lease"]);
    expect(stepErrors("category", old).purpose).toBeUndefined();
    // Lease isn't offered for land; only a listing already stored that way keeps it.
    expect(stepErrors("category", { ...old, category: "plots", property_type: "plot" }).purpose).toBeUndefined();
    expect(stepErrors("category", { ...old, category: "plots", property_type: "plot", legacyLease: false }).purpose).toBeTruthy();
  });
});
