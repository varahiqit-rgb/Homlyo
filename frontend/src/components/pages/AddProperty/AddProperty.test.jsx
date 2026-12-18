import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

beforeAll(() => {
  window.scrollTo = () => {};
  window.matchMedia = window.matchMedia ||
    (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  globalThis.URL.createObjectURL = vi.fn(() => "blob:x");
  globalThis.URL.revokeObjectURL = vi.fn();
});

const api = vi.hoisted(() => ({
  createProperty: vi.fn(),
  patchProperty: vi.fn(),
  getPropertyDetails: vi.fn(),
  uploadPropertyImage: vi.fn(),
  deletePropertyImage: vi.fn(),
  getEnquiryCounts: vi.fn().mockResolvedValue({ received_new: 0 }),
  getSecurityPlans: vi.fn(),
  startAssessment: vi.fn(),
  getPaymentConfig: vi.fn(),
  getMyProfessional: vi.fn(),
  requestVerification: vi.fn(),
  shrinkPhoto: vi.fn(),
}));
vi.mock("../../../utils/photoPrep", () => ({ shrinkPhoto: api.shrinkPhoto }));
vi.mock("../../../api/propertyApi", () => ({
  createProperty: api.createProperty, patchProperty: api.patchProperty,
  getPropertyDetails: api.getPropertyDetails, uploadPropertyImage: api.uploadPropertyImage,
  deletePropertyImage: api.deletePropertyImage, getEnquiryCounts: api.getEnquiryCounts,
  requestVerification: api.requestVerification,
}));
vi.mock("../../../api/securityApi", () => ({
  getSecurityPlans: api.getSecurityPlans, startAssessment: api.startAssessment,
}));
vi.mock("../../../api/paymentApi", () => ({
  getPaymentConfig: api.getPaymentConfig,
  arePaymentsDisabled: (c) => c?.enabled === false,
}));
vi.mock("../../../api/membershipApi", () => ({
  getMyMembership: vi.fn().mockResolvedValue({ free_used: 1, free_limit: 5, free_remaining: 4, can_post_property: true }),
}));
vi.mock("../../../api/platformApi", () => ({ getMyProfessional: api.getMyProfessional }));
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Owner", email: "o@example.com", role: "user" }, logout: vi.fn() }),
}));

import AddProperty from "./AddProperty";

const PLANS = [
  { id: 3, plan_type: "premium", name: "Premium", price: "4999", duration_months: 6 },
  { id: 1, plan_type: "basic", name: "Basic", price: "999", duration_months: 1 },
  { id: 2, plan_type: "standard", name: "Standard", price: "1999", duration_months: 3 },
];

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  Object.values(api).forEach((f) => f.mockReset?.());
  api.getEnquiryCounts.mockResolvedValue({ received_new: 0 });
  api.getMyProfessional.mockResolvedValue({ profile: null });
  api.createProperty.mockResolvedValue({ id: 42, title: "Corner plot" });
  api.patchProperty.mockResolvedValue({ id: 42 });
  api.uploadPropertyImage.mockResolvedValue({ id: 1 });
  api.getSecurityPlans.mockResolvedValue(PLANS);
  api.getPaymentConfig.mockResolvedValue({ enabled: false });
  api.startAssessment.mockResolvedValue({ id: 9, status: "requested" });
});

const type = (label, value) => fireEvent.change(screen.getByLabelText(new RegExp(label, "i")), { target: { value } });
const next = () => fireEvent.click(screen.getByRole("button", { name: /continue/i }));

async function fillPlotListing() {
  render(<AddProperty navigateTo={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: /plots & lands/i }));
  type("^Listing title", "Corner plot");
  type("^Description", "East-facing plot in an approved layout.");
  next();
  type("Street address", "Plot 4, Ring Road");
  type("^City", "Mysuru");
  type("State / union territory", "Karnataka");
  next();
}

describe("Add Property wizard", { timeout: 20000 }, () => {
  it("blocks a step until its essential fields are valid, with field messages", async () => {
    render(<AddProperty navigateTo={vi.fn()} />);
    await screen.findByRole("button", { name: /^sell/i });
    next();
    expect(await screen.findByText(/title of at least 4 characters/i)).toBeTruthy();
    expect(screen.getByLabelText(/^listing title/i).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("heading", { name: /step 1 of 6/i })).toBeTruthy();
  });

  it("shows only the fields that fit the category (plots: land area, no rooms)", async () => {
    await fillPlotListing();
    expect(screen.getByLabelText(/plot \/ land area/i)).toBeTruthy();
    expect(screen.queryByLabelText(/^bedrooms/i)).toBeNull();
    expect(screen.queryByLabelText(/furnishing/i)).toBeNull();
    expect(screen.getAllByText("Optional").length).toBeGreaterThan(0);
  });

  it("asks for the community name for Gated Communities", async () => {
    render(<AddProperty navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /gated communities/i }));
    type("^Listing title", "Gated villa");
    type("^Description", "Villa inside a managed community.");
    next();
    expect(screen.getByLabelText(/community name/i)).toBeTruthy();
    type("Street address", "Road 1");
    type("^City", "Hyderabad");
    type("State / union territory", "Telangana");
    next();
    expect(await screen.findByText("Enter the community's name.")).toBeTruthy();
  });

  it("rejects unsupported photos in the browser", async () => {
    await fillPlotListing();
    type("Lease amount|Expected price", "4800000");
    type("plot / land area", "2400");
    next(); // amenities
    next(); // photos
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [new File(["x"], "plan.gif", { type: "image/gif" })] } });
    expect(await screen.findByText(/isn't a JPG, PNG or WEBP image/i)).toBeTruthy();
  });

  it("accepts .jfif / image/pjpeg JPEGs and makes a large phone photo smaller instead of refusing it", async () => {
    const big = (name) => {
      const f = new File(["x"], name, { type: "image/jpeg" });
      Object.defineProperty(f, "size", { value: 7 * 1024 * 1024 });
      return f;
    };
    const small = new File(["small"], "camera.jpg", { type: "image/jpeg" });
    api.shrinkPhoto.mockImplementation(async (f) => (f.name === "camera.jpg" ? small : null));
    await fillPlotListing();
    type("Expected price", "4800000");
    type("plot / land area", "2400");
    next();
    next(); // photos
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [
      new File(["a"], "scan.jfif", { type: "image/jpeg" }),
      new File(["b"], "old.jpg", { type: "image/pjpeg" }),
      big("camera.jpg"),
      big("huge.png"),
    ] } });
    expect(await screen.findByText(/"huge.png" is larger than 5 MB and couldn't be made smaller/)).toBeTruthy();
    expect(api.shrinkPhoto).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/isn't a JPG, PNG or WEBP/)).toBeNull();
    // Cover + 2 gallery photos: the .jfif, the pjpeg and the shrunk camera photo.
    expect(screen.getAllByRole("button", { name: /^Remove / })).toHaveLength(3);
    next();
    fireEvent.click(screen.getByRole("button", { name: /publish listing/i }));
    expect(await screen.findByText("Your listing is live")).toBeTruthy();
    const uploaded = api.uploadPropertyImage.mock.calls.map((c) => c[1]);
    expect(uploaded).toContain(small);
    expect(uploaded.every((f) => f.size <= 5 * 1024 * 1024)).toBe(true);
  });

  it("reviews, publishes, uploads photos and offers optional next steps", async () => {
    await fillPlotListing();
    type("Expected price", "4800000");
    type("plot / land area", "2400");
    next();
    fireEvent.click(screen.getByLabelText(/boundary wall/i));
    next();
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [
      new File(["a"], "front.jpg", { type: "image/jpeg" }),
      new File(["b"], "side.png", { type: "image/png" }),
    ] } });
    next();
    expect(screen.getByRole("heading", { name: /review/i })).toBeTruthy();
    expect(screen.getByText("Boundary wall")).toBeTruthy();
    expect(api.createProperty).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /publish listing/i }));

    expect(await screen.findByText("Your listing is live")).toBeTruthy();
    const payload = api.createProperty.mock.calls[0][0];
    expect(payload).toMatchObject({ property_type: "plot", purpose: "sale", price: "4800000", area: "2400",
      bedrooms: 0, furnishing: "", amenities: ["boundary_wall"], in_gated_community: false });
    expect(payload).not.toHaveProperty("verification_status");
    expect(api.patchProperty.mock.calls[0][0]).toBe(42); // cover photo
    expect(api.uploadPropertyImage).toHaveBeenCalledWith(42, expect.any(File), { kind: "photo" });
  });
});

describe("Next steps", { timeout: 20000 }, () => {
  async function reachNextSteps(navigateTo = vi.fn()) {
    api.getPropertyDetails.mockResolvedValue({});
    render(<AddProperty navigateTo={navigateTo} />);
    fireEvent.click(await screen.findByRole("button", { name: /plots & lands/i }));
    type("^Listing title", "Corner plot");
    type("^Description", "East-facing plot in an approved layout.");
    next();
    type("Street address", "Plot 4");
    type("^City", "Mysuru");
    type("State / union territory", "Karnataka");
    next();
    type("Expected price", "4800000");
    type("plot / land area", "2400");
    for (let i = 0; i < 3; i += 1) next();
    fireEvent.click(screen.getByRole("button", { name: /publish listing/i }));
    await screen.findByText("Your listing is live");
  }

  it("shows protection plans as unavailable while payments are off", async () => {
    await reachNextSteps();
    expect(await screen.findByText(/payments are switched off/i)).toBeTruthy();
    expect(screen.getAllByText("Not available yet")).toHaveLength(3);
    const names = screen.getAllByRole("listitem").map((li) => li.textContent).filter((t) => /Basic|Standard|Premium/.test(t));
    expect(names[0]).toMatch(/^Basic/);
    expect(screen.queryByRole("button", { name: /view plan/i })).toBeNull();
  });

  it("requests a security assessment only after confirmation", async () => {
    await reachNextSteps();
    fireEvent.click(screen.getByRole("button", { name: /^request assessment$/i }));
    expect(api.startAssessment).not.toHaveBeenCalled();
    expect(screen.getByText("Request a security assessment?")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /^request assessment$/i }).at(-1));
    await waitFor(() => expect(api.startAssessment).toHaveBeenCalledWith(42));
    expect(await screen.findByText(/assessment requested/i)).toBeTruthy();
  });

  it("offers verification only as an optional, not-started service; Skip for now leaves", async () => {
    const navigateTo = vi.fn();
    await reachNextSteps(navigateTo);
    expect(screen.getByText(/hasn't started and only starts if you request it/i)).toBeTruthy();
    // Publishing is a normal listing: no verification request, no verification fields sent.
    expect(api.requestVerification).not.toHaveBeenCalled();
    const payload = api.createProperty.mock.calls.at(-1)[0];
    const sent = payload instanceof FormData ? [...payload.keys()] : Object.keys(payload);
    expect(sent.filter((k) => /verif/i.test(k))).toEqual([]);
    expect(navigateTo).not.toHaveBeenCalledWith("verification", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: /about verification/i }));
    expect(navigateTo).toHaveBeenCalledWith("verification", 42);
    fireEvent.click(screen.getByRole("button", { name: /skip for now/i }));
    expect(navigateTo).toHaveBeenCalledWith("my-properties");
  });
});

describe("Edit property", { timeout: 20000 }, () => {
  it("prefills the wizard and saves only the changed fields", async () => {
    sessionStorage.setItem("homlyo_nav_payload", JSON.stringify(42));
    api.getPropertyDetails.mockResolvedValue({
      id: 42, title: "Sunlit flat", property_type: "apartment", purpose: "sale",
      description: "A bright flat near the metro.", price: "6500000.00", location: "1 Road", locality: "",
      city: "Pune", state: "Maharashtra", pincode: "", area: "1100.00", bedrooms: 2, bathrooms: 2,
      amenities: [], listed_by: "owner", is_verified: false, gallery: [], image: null,
    });
    render(<AddProperty navigateTo={vi.fn()} mode="edit" />);
    expect(await screen.findByDisplayValue("Sunlit flat")).toBeTruthy();
    next();
    next();
    type("Furnishing", "semi");
    for (let i = 0; i < 3; i += 1) next();
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(await screen.findByText("Changes saved")).toBeTruthy();
    expect(api.patchProperty).toHaveBeenCalledWith(42, { furnishing: "semi" });
    expect(api.createProperty).not.toHaveBeenCalled();
  });
});

describe("List a property - reliability", { timeout: 20000 }, () => {
  const toReview = async () => {
    render(<AddProperty navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /plots & lands/i }));
    type("^Listing title", "Corner plot");
    type("^Description", "East-facing plot in an approved layout.");
    next();
    type("Street address", "Plot 4");
    type("^City", "Mysuru");
    type("State / union territory", "Karnataka");
    next();
    type("Expected price", "4800000");
  };

  it("publishes only once when Publish is clicked twice", async () => {
    let resolve;
    api.createProperty.mockReturnValue(new Promise((r) => { resolve = r; }));
    await toReview();
    type("plot / land area", "2400");
    for (let i = 0; i < 3; i += 1) next();
    const publish = screen.getByRole("button", { name: /publish listing/i });
    fireEvent.click(publish);
    fireEvent.submit(publish.closest("form"));
    resolve({ id: 42, title: "Corner plot" });
    expect(await screen.findByText(/your listing is live/i)).toBeTruthy();
    expect(api.createProperty).toHaveBeenCalledTimes(1);
  });

  it("accepts the area in another unit and sends it in sq.ft", async () => {
    await toReview();
    type("^Area unit", "sqyd");
    type("plot / land area \\(sq.yd\\)", "200");
    expect(screen.getByText("= 1,800 sq.ft")).toBeTruthy();
    for (let i = 0; i < 3; i += 1) next();
    expect(screen.getByText("200 sq.yd (1,800 sq.ft)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /publish listing/i }));
    await screen.findByText(/your listing is live/i);
    expect(api.createProperty.mock.calls[0][0]).toMatchObject({ area: "1800" });
    expect(api.createProperty.mock.calls[0][0]).not.toHaveProperty("area_unit");
  });

  it("keeps an unfinished listing in this browser and can start over", async () => {
    const first = render(<AddProperty navigateTo={vi.fn()} />);
    type("^Listing title", "Half-written listing");
    await waitFor(() => expect(localStorage.getItem("homlyo_listing_draft_v1")).toContain("Half-written listing"));
    first.unmount();

    render(<AddProperty navigateTo={vi.fn()} />);
    expect(await screen.findByDisplayValue("Half-written listing")).toBeTruthy();
    expect(screen.getByText(/we restored the listing you started/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /start over/i }));
    expect(screen.queryByDisplayValue("Half-written listing")).toBeNull();
    expect(localStorage.getItem("homlyo_listing_draft_v1")).toBeNull();
  });

  it("clears the draft once the listing is published", async () => {
    await toReview();
    type("plot / land area", "2400");
    for (let i = 0; i < 3; i += 1) next();
    fireEvent.click(screen.getByRole("button", { name: /publish listing/i }));
    await screen.findByText(/your listing is live/i);
    expect(localStorage.getItem("homlyo_listing_draft_v1")).toBeNull();
  });

  it("starts an agent's or builder's listing as listed by them", async () => {
    api.getMyProfessional.mockResolvedValue({ profile: { kind: "builder", display_name: "Bela", company_name: "Bela Constructions" } });
    render(<AddProperty navigateTo={vi.fn()} />);
    type("^Listing title", "Builder flat");
    type("^Description", "A new flat in our latest tower.");
    next();
    type("Street address", "Plot 4");
    type("^City", "Mysuru");
    type("State / union territory", "Karnataka");
    next();
    expect(await screen.findByDisplayValue("Bela Constructions")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Builder" }).checked).toBe(true);
  });

  it("explains a rate limit instead of claiming the free limit is used up", async () => {
    api.createProperty.mockRejectedValue(Object.assign(new Error("Request was throttled."), { status: 429 }));
    await toReview();
    type("plot / land area", "2400");
    for (let i = 0; i < 3; i += 1) next();
    fireEvent.click(screen.getByRole("button", { name: /publish listing/i }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/please wait a while and try again/i);
  });
});
