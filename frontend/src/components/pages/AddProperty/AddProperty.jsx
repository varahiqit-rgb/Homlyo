import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, UploadCloud, CheckCircle2, Crown } from "lucide-react";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import { Skeleton, ErrorState } from "../../ui/States";
import {
  createProperty,
  patchProperty,
  getPropertyDetails,
} from "../../../api/propertyApi";
import { getMyMembership } from "../../../api/membershipApi";
import { readNavPayload } from "../../../utils/storage";
import { fieldErrorsFrom } from "../../../utils/apiErrors";
import { INDIAN_STATES, PINCODE_RE, UNION_TERRITORIES } from "../../../constants/india";
import { FREE_LISTING_LIMIT } from "../../../constants/serviceNames";

const TYPES = ["apartment", "villa", "house", "plot", "commercial"];
// Matches Property.PURPOSE_CHOICES on the backend. "use" = kept for
// personal / owner use rather than offered for sale or rent.
const PURPOSES = [
  ["sale", "For Sale"],
  ["rent", "For Rent"],
  ["use", "In Use"],
];
const MAX_IMAGE = 5 * 1024 * 1024;

const empty = {
  title: "",
  property_type: "apartment",
  purpose: "sale",
  description: "",
  price: "",
  location: "",
  locality: "",
  city: "",
  state: "",
  pincode: "",
  bedrooms: "0",
  bathrooms: "0",
  area: "",
};

/**
 * Create OR edit a property listing (`editId` from the nav payload
 * switches to edit mode). Sends multipart/form-data when a new image is
 * attached; otherwise a JSON PATCH. The server owns `owner` and
 * `is_verified` - the client can never self-verify, and editing an
 * already-approved listing sends it back to "pending" on the backend.
 */
function AddProperty({ navigateTo, mode = "create" }) {
  // In edit mode the property id arrives via navigateTo("edit-property", id).
  const editId = useMemo(() => (mode === "edit" ? readNavPayload() : null), [mode]);
  const isEdit = Boolean(editId);

  const [form, setForm] = useState(empty);
  const [image, setImage] = useState(null);
  const [imageErr, setImageErr] = useState("");
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(isEdit ? "loading" : "idle"); // loading | idle | saving | done | error
  const [serverError, setServerError] = useState("");
  const [savedId, setSavedId] = useState(null);
  const [membership, setMembership] = useState(null); // /api/memberships/my/ response
  const [limitBlocked, setLimitBlocked] = useState(false);

  // Courtesy display only - the backend is the actual enforcement point on
  // every POST. Skipped in edit mode (editing never consumes a free slot).
  useEffect(() => {
    if (isEdit) return;
    let cancelled = false;
    (async () => {
      try {
        const m = await getMyMembership();
        if (!cancelled) setMembership(m);
      } catch {
        /* non-essential */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isEdit]);

  // Prefill when editing.
  useEffect(() => {
    if (!isEdit) return;
    let cancelled = false;
    (async () => {
      try {
        const p = await getPropertyDetails(editId);
        if (cancelled) return;
        setForm({
          title: p.title ?? "",
          property_type: p.property_type ?? "apartment",
          purpose: p.purpose ?? "sale",
          description: p.description ?? "",
          price: String(p.price ?? ""),
          location: p.location ?? "",
          locality: p.locality ?? "",
          city: p.city ?? "",
          state: p.state ?? "",
          pincode: p.pincode ?? "",
          bedrooms: String(p.bedrooms ?? "0"),
          bathrooms: String(p.bathrooms ?? "0"),
          area: String(p.area ?? ""),
        });
        setStatus("idle");
      } catch (err) {
        if (!cancelled) {
          setServerError(err?.message || "Unable to load this property.");
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isEdit, editId]);

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((p) => ({ ...p, [k]: undefined }));
  };

  const onImage = (e) => {
    const f = e.target.files?.[0];
    setImageErr("");
    if (!f) return setImage(null);
    if (!/\.(jpe?g|png|webp)$/i.test(f.name)) {
      setImageErr("Use a JPG, PNG or WEBP image.");
      return;
    }
    if (f.size > MAX_IMAGE) {
      setImageErr("Image must be 5 MB or smaller.");
      return;
    }
    setImage(f);
  };

  const validate = () => {
    const e = {};
    if (form.title.trim().length < 4) e.title = "Enter a descriptive title.";
    if (form.description.trim().length < 10) e.description = "Add a short description.";
    if (!(Number(form.price) > 0)) e.price = "Enter a valid price.";
    if (!(Number(form.area) > 0)) e.area = "Enter the area.";
    if (!form.city.trim()) e.city = "Required.";
    if (!form.state.trim()) e.state = "Select the state or union territory.";
    if (form.pincode.trim() && !PINCODE_RE.test(form.pincode.replace(/s/g, "")))
      e.pincode = "Enter a valid 6-digit PIN code.";
    if (!form.location.trim()) e.location = "Required.";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    setServerError("");
    if (!validate()) return;

    setStatus("saving");
    try {
      let payload;
      if (image) {
        payload = new FormData();
        Object.entries(form).forEach(([k, v]) => payload.append(k, v));
        payload.append("image", image);
      } else {
        payload = { ...form };
      }

      const saved = isEdit
        ? await patchProperty(editId, payload)
        : await createProperty(payload);

      setStatus("done");
      setSavedId(saved.id);
      // Verification is optional now - let the owner choose the next step
      // from the confirmation screen rather than auto-redirecting them.
    } catch (err) {
      setStatus("idle");
      setErrors((p) => ({ ...p, ...fieldErrorsFrom(err) }));
      if (!isEdit && err?.status === 403) {
        // The backend's own entitlement service rejected this - the only
        // reason a create ever gets 403 is the free-listing limit.
        setLimitBlocked(true);
        setServerError(err?.message || "Your free listing limit has been reached.");
      } else {
        setServerError(
          err?.status === 403
            ? "You can only edit your own property."
            : err?.message || "Could not save the listing."
        );
      }
    }
  };

  const field = (name, label, extra = {}) => (
    <div className="hm-field">
      <label className="hm-label" htmlFor={`ap-${name}`}>{label}</label>
      <input
        id={`ap-${name}`}
        className="hm-input"
        value={form[name]}
        onChange={set(name)}
        aria-invalid={Boolean(errors[name])}
        {...extra}
      />
      {errors[name] && <span className="hm-error-text">{errors[name]}</span>}
    </div>
  );

  const heading = isEdit ? "Edit property" : "List a property";

  if (status === "loading") {
    return (
      <AppShell active={isEdit ? "properties" : "add-property"} navigateTo={navigateTo} title={heading}>
        <Card>
          <Skeleton h={24} w="40%" />
          <Skeleton h={44} style={{ marginTop: 16 }} />
          <Skeleton h={110} style={{ marginTop: 12 }} />
          <Skeleton h={44} style={{ marginTop: 12 }} />
        </Card>
      </AppShell>
    );
  }

  if (status === "error") {
    return (
      <AppShell active="properties" navigateTo={navigateTo} title={heading}>
        <ErrorState message={serverError} onRetry={() => navigateTo("properties")} />
      </AppShell>
    );
  }

  if (status === "done") {
    return (
      <AppShell active={isEdit ? "properties" : "add-property"} navigateTo={navigateTo} title={heading}>
        <Card style={{ textAlign: "center", padding: "3rem" }}>
          <CheckCircle2 size={44} color="var(--hm-success)" />
          <h2 style={{ marginTop: 12 }}>
            {isEdit ? "Changes saved" : "Listed in the Property Marketplace"}
          </h2>
          <p style={{ color: "var(--hm-text-muted)" }}>
            {isEdit
              ? "Your changes were saved. Editing a legally verified listing sends it back for re-verification."
              : "Your property is now publicly visible. Legal verification and property protection are optional — start either whenever you're ready."}
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 16, flexWrap: "wrap" }}>
            <button className="hm-btn" onClick={() => navigateTo("verification")}>
              Start Property Verification
            </button>
            <button
              className="hm-btn hm-btn--ghost"
              onClick={() => navigateTo("property-details", savedId)}
            >
              View property
            </button>
          </div>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell active={isEdit ? "properties" : "add-property"} navigateTo={navigateTo} title={heading}>
      <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("properties")}>
        <ArrowLeft size={16} /> Back
      </button>

      <PageHeader
        title={heading}
        subtitle={
          isEdit
            ? "Update the details below. Editing sends the listing back for verification."
            : "Your property is listed in the Property Marketplace immediately after submission. Property Verification and Property Protection are optional next steps."
        }
      />

      {!isEdit && membership && (
        <div className="hm-alert hm-alert--info" style={{ marginBottom: 16 }}>
          Free listings used: {Math.min(membership.free_used, membership.free_limit)}/{membership.free_limit} ·{" "}
          Free listings remaining: {membership.free_remaining}
          {membership.free_used >= FREE_LISTING_LIMIT && membership.can_post_property && (
            <> — Your {FREE_LISTING_LIMIT} free property listings have been used.</>
          )}
        </div>
      )}

      {limitBlocked ? (
        <Card style={{ textAlign: "center", padding: "2.5rem" }}>
          <Crown size={40} color="var(--hm-primary)" />
          <h2 style={{ marginTop: 12 }}>Free listing limit reached</h2>
          <p style={{ color: "var(--hm-text-muted)", maxWidth: 480, margin: "0.5rem auto 0" }}>
            Your free listing limit has been reached. Choose a membership plan to continue posting properties.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 20, flexWrap: "wrap" }}>
            <button className="hm-btn" onClick={() => navigateTo("memberships")}>
              View Membership Plans
            </button>
            <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("memberships")}>
              Compare Plans
            </button>
            <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("dashboard")}>
              Maybe Later
            </button>
          </div>
        </Card>
      ) : (
      <Card>
        <form className="ap-form" onSubmit={submit} noValidate>
          {field("title", "Property title", { placeholder: "e.g. 3BHK apartment near MG Road" })}

          <div className="ap-form__row">
            <div className="hm-field">
              <label className="hm-label" htmlFor="ap-type">Type</label>
              <select id="ap-type" className="hm-select" value={form.property_type} onChange={set("property_type")}>
                {TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
              </select>
            </div>
            <div className="hm-field">
              <label className="hm-label" htmlFor="ap-purpose">Purpose</label>
              <select id="ap-purpose" className="hm-select" value={form.purpose} onChange={set("purpose")}>
                {PURPOSES.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="hm-field">
            <label className="hm-label" htmlFor="ap-description">Description</label>
            <textarea
              id="ap-description"
              className="hm-textarea"
              rows={4}
              value={form.description}
              onChange={set("description")}
              aria-invalid={Boolean(errors.description)}
              placeholder="Key features, condition, nearby landmarks…"
            />
            {errors.description && <span className="hm-error-text">{errors.description}</span>}
          </div>

          <div className="ap-form__row">
            {field("price", "Price (INR)", { type: "number", min: "0", placeholder: "5000000" })}
            {field("area", "Area (sq.ft)", { type: "number", min: "0", placeholder: "1200" })}
          </div>

          <div className="ap-form__row">
            {field("bedrooms", "Bedrooms", { type: "number", min: "0" })}
            {field("bathrooms", "Bathrooms", { type: "number", min: "0" })}
          </div>

          <p className="hm-alert hm-alert--info" style={{ margin: "4px 0" }}>
            The marketplace lists properties located in India. Owners and buyers can be anywhere.
          </p>

          {field("location", "Street address / project", { placeholder: "House no., street, project name" })}

          <div className="ap-form__row">
            {field("locality", "Locality / area", { placeholder: "e.g. Indiranagar" })}
            {field("city", "City", { placeholder: "e.g. Bengaluru" })}
          </div>

          <div className="ap-form__row">
            <div className="hm-field">
              <label className="hm-label" htmlFor="ap-state">State / union territory</label>
              <select
                id="ap-state"
                className="hm-input"
                value={form.state}
                onChange={set("state")}
                aria-invalid={Boolean(errors.state)}
              >
                <option value="">Select…</option>
                {form.state && ![...INDIAN_STATES, ...UNION_TERRITORIES].includes(form.state) && (
                  <option value={form.state}>{form.state}</option>
                )}
                <optgroup label="States">
                  {INDIAN_STATES.map((n) => <option key={n} value={n}>{n}</option>)}
                </optgroup>
                <optgroup label="Union territories">
                  {UNION_TERRITORIES.map((n) => <option key={n} value={n}>{n}</option>)}
                </optgroup>
              </select>
              {errors.state && <span className="hm-error-text">{errors.state}</span>}
            </div>
            {field("pincode", "PIN code", { inputMode: "numeric", maxLength: 7, placeholder: "560038" })}
          </div>

          <div className="hm-field">
            <label className="hm-label" htmlFor="ap-image">
              {isEdit ? "Replace photo (optional)" : "Photo (optional)"}
            </label>
            <label className="ap-upload">
              <UploadCloud size={18} />
              <span>{image ? image.name : "Choose an image (JPG/PNG/WEBP, ≤5 MB)"}</span>
              <input
                id="ap-image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={onImage}
                hidden
              />
            </label>
            {imageErr && <span className="hm-error-text">{imageErr}</span>}
          </div>

          {serverError && (
            <div className="hm-alert hm-alert--error" role="alert">{serverError}</div>
          )}

          <button className="hm-btn hm-btn--lg" disabled={status === "saving"}>
            {status === "saving" ? (
              <><span className="hm-spinner" /> Saving…</>
            ) : isEdit ? (
              "Save changes"
            ) : (
              "List Property"
            )}
          </button>
        </form>
      </Card>
      )}

      <style>{`
        .ap-upload{display:flex;align-items:center;gap:.6rem;padding:.75rem .9rem;border:1px dashed var(--hm-border-strong);border-radius:var(--hm-radius-sm);background:var(--hm-bg-alt);cursor:pointer;color:var(--hm-text-muted);font-size:var(--hm-fs-sm)}
        .ap-upload:hover{border-color:var(--hm-primary);color:var(--hm-primary)}
      `}</style>
    </AppShell>
  );
}

export default AddProperty;
