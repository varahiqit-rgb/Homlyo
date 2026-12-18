import { Component, lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Check, Crosshair, FileImage, ImagePlus, MapPin, Pencil, Star, Trash2, UploadCloud, X } from "lucide-react";

import Price from "../../ui/Price";
import { mediaUrl } from "../../../utils/format";
import { formatPricePerSqft, PER_SQFT_EXPLAINER } from "../../../utils/pricePerSqft";
import { INDIAN_STATES, UNION_TERRITORIES } from "../../../constants/india";
import { propertyTypeLabel, TYPE_GROUP_LABELS } from "../../../constants/finder";
import {
  AREA_UNIT_SHORT,
  AVAILABILITY_OPTIONS,
  LISTING_AREA_UNITS,
  toSqft,
  FACING_OPTIONS,
  FURNISHING_OPTIONS,
  LISTING_CATEGORIES,
  purposesFor,
  PHOTO_LIMITS,
  PURPOSE_NAMES,
  amenitiesFor,
  amenityLabel,
  areaLabel,
  detailFields,
  groupOf,
  listingCategory,
  priceLabel,
  typesFor,
} from "../../../constants/listingForm";

/* -------------------------------------------------------------------------- */
/* Field helpers                                                              */
/* -------------------------------------------------------------------------- */

export function Field({ id, label, optional, hint, error, children, className = "" }) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  return (
    <div className={`hm-field lf-field ${className}`}>
      <label className="hm-label" htmlFor={id}>
        {label}
        {optional ? <span className="lf-opt">Optional</span> : <span className="lf-req" aria-hidden="true">*</span>}
      </label>
      {children({ "aria-describedby": [hintId, errId].filter(Boolean).join(" ") || undefined,
        "aria-invalid": Boolean(error), id })}
      {hint && !error && <span id={hintId} className="lf-hint">{hint}</span>}
      {error && <span id={errId} className="hm-error-text" role="alert">{error}</span>}
    </div>
  );
}

function TextInput({ form, set, errors, name, label, optional, hint, type = "text", ...rest }) {
  return (
    <Field id={`lf-${name}`} label={label} optional={optional} hint={hint} error={errors[name]}>
      {(a11y) => (
        <input className="hm-input" type={type} value={form[name]} onChange={set(name)} {...a11y} {...rest} />
      )}
    </Field>
  );
}

function SelectInput({ form, set, errors, name, label, optional, hint, options, placeholder = "Not specified" }) {
  return (
    <Field id={`lf-${name}`} label={label} optional={optional} hint={hint} error={errors[name]}>
      {(a11y) => (
        <select className="hm-select" value={form[name]} onChange={set(name)} {...a11y}>
          <option value="">{placeholder}</option>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
    </Field>
  );
}

const numberProps = (min, max, step = "1") => ({ type: "number", inputMode: "numeric", min, max, step });

/* -------------------------------------------------------------------------- */
/* Step 1 - category & basics                                                 */
/* -------------------------------------------------------------------------- */

export function CategoryStep({ form, set, update, errors }) {
  const cat = listingCategory(form.category);
  const types = typesFor(form.category);
  const purposes = purposesFor(form);

  const chooseCategory = (key) => {
    const next = listingCategory(key);
    const nextTypes = typesFor(key);
    update({
      category: key,
      property_type: nextTypes.some((t) => t.key === form.property_type) ? form.property_type : nextTypes[0].key,
      purpose: next.purposes.includes(form.purpose) || (form.legacyUse && form.purpose === "use")
        || (form.legacyLease && form.purpose === "lease") ? form.purpose : next.purposes[0],
    });
  };

  const grouped = types.reduce((acc, t) => ({ ...acc, [t.group]: [...(acc[t.group] || []), t] }), {});

  return (
    <div className="lf-step">
      <fieldset className="lf-cats">
        <legend className="hm-label">What are you listing?<span className="lf-req" aria-hidden="true">*</span></legend>
        <div className="lf-cats__grid">
          {LISTING_CATEGORIES.map((c) => {
            const active = c.key === form.category;
            return (
              <button
                key={c.key}
                type="button"
                className={`lf-cat${active ? " is-active" : ""}`}
                aria-pressed={active}
                onClick={() => chooseCategory(c.key)}
              >
                <span className="lf-cat__icon"><c.Icon size={20} aria-hidden="true" /></span>
                <span className="lf-cat__label">{c.label}</span>
                <span className="lf-cat__blurb">{c.blurb}</span>
                {active && <Check className="lf-cat__tick" size={16} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="lf-grid">
        <Field id="lf-property_type" label="Property type" error={errors.property_type}>
          {(a11y) => (
            <select className="hm-select" value={form.property_type} onChange={set("property_type")} {...a11y}>
              {Object.entries(grouped).map(([g, list]) => (
                <optgroup key={g} label={TYPE_GROUP_LABELS[g]}>
                  {list.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </optgroup>
              ))}
            </select>
          )}
        </Field>

        {purposes.length > 1 ? (
          <fieldset className="lf-field lf-seg-wrap">
            <legend className="hm-label">I want to<span className="lf-req" aria-hidden="true">*</span></legend>
            <div className="lf-seg" role="radiogroup">
              {purposes.map((p) => (
                <label key={p} className={`lf-seg__opt${form.purpose === p ? " is-active" : ""}`}>
                  <input type="radio" name="lf-purpose" value={p} checked={form.purpose === p}
                    onChange={set("purpose")} />
                  {p === "use" ? "Personal use (existing)" : PURPOSE_NAMES[p]}
                </label>
              ))}
            </div>
            {errors.purpose && <span className="hm-error-text" role="alert">{errors.purpose}</span>}
          </fieldset>
        ) : (
          <div className="lf-field">
            <span className="hm-label">I want to</span>
            <p className="lf-fixed">{PURPOSE_NAMES[purposes[0]]} <small>(set by the {cat.label} category)</small></p>
          </div>
        )}
      </div>

      <TextInput form={form} set={set} errors={errors} name="title" label="Listing title" maxLength={200}
        placeholder="e.g. Sunlit 2BHK near the metro" hint="Shown on cards and search results." />
      <Field id="lf-description" label="Description" error={errors.description}
        hint="Condition, highlights, nearby landmarks. Avoid phone numbers - buyers reach you through HOMLYO.">
        {(a11y) => (
          <textarea className="hm-textarea" rows={5} maxLength={5000} value={form.description}
            onChange={set("description")} {...a11y} />
        )}
      </Field>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Step 2 - location                                                          */
/* -------------------------------------------------------------------------- */

// The map is only downloaded when the lister opens the picker.
const loadMap = () => import("../../../site/map/OsmMap");
const OsmMap = lazy(loadMap);

/**
 * If the map's code can't be downloaded (offline, flaky network), show a
 * note with a retry instead of letting the error take down the whole form:
 * everything typed so far, and the latitude / longitude fields, stay usable.
 */
class MapBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="lf-pin__loading lf-pin__failed" role="alert">
        <p>
          The map couldn’t load. Your details are kept; you can type the latitude and longitude below.{" "}
          <button type="button" className="hm-btn hm-btn--ghost" onClick={this.props.onRetry}>Try again</button>
        </p>
      </div>
    );
  }
}
const IN_INDIA = (lat, lng) => lat >= 6 && lat <= 37.6 && lng >= 68 && lng <= 97.5;
const round6 = (v) => String(Math.round(v * 1e6) / 1e6);

/** Tap the map (or use the device location) to fill latitude / longitude. */
function PinPicker({ form, update }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  // A failed download is remembered by lazy(); a retry needs a fresh one.
  const [attempt, setAttempt] = useState(0);
  const PickerMap = useMemo(() => (attempt ? lazy(loadMap) : OsmMap), [attempt]);
  const lat = Number(form.latitude), lng = Number(form.longitude);
  const has = form.latitude !== "" && form.longitude !== "" && IN_INDIA(lat, lng);
  const place = (la, ln, zoom) => {
    if (!IN_INDIA(la, ln)) {
      setMsg("That spot is outside India. Move the map and try again.");
      return;
    }
    // Far out, one pixel is hundreds of metres.
    setMsg(zoom < 14 ? "Pin placed roughly. Zoom in, then drag the pin to the exact spot." : "");
    update({ latitude: round6(la), longitude: round6(ln) });
  };
  const locate = () => {
    if (!navigator.geolocation) {
      setMsg("This browser can’t share its location. Tap the map instead.");
      return;
    }
    setMsg("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => place(pos.coords.latitude, pos.coords.longitude),
      () => setMsg("Location not available. Tap the map instead."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  if (!open) {
    return (
      <button type="button" className="hm-btn hm-btn--ghost lf-pin__open" onClick={() => setOpen(true)}>
        <MapPin size={16} aria-hidden="true" /> {has ? "Move the pin on a map" : "Pick on a map"}
      </button>
    );
  }
  return (
    <div className="lf-pin">
      <div className="lf-pin__bar">
        <span>Tap the property’s location, or drag the pin. Drag the map to move it; use + / − to zoom.</span>
        <span className="lf-pin__actions">
          <button type="button" className="hm-btn hm-btn--ghost" onClick={locate}><Crosshair size={15} aria-hidden="true" /> Use my location</button>
          {has && <button type="button" className="hm-btn hm-btn--ghost" onClick={() => update({ latitude: "", longitude: "" })}><X size={15} aria-hidden="true" /> Clear</button>}
          <button type="button" className="hm-btn" onClick={() => setOpen(false)}>Done</button>
        </span>
      </div>
      <MapBoundary key={attempt} onRetry={() => setAttempt((n) => n + 1)}>
        <Suspense fallback={<div className="lf-pin__loading">Loading map…</div>}>
          <PickerMap height={320} label="Pick the property location" onPick={place}
            points={has ? [{ id: "pin", lat, lng, short: "", label: "Property location" }] : []} />
        </Suspense>
      </MapBoundary>
      {msg && <p className="lf-hint" role="status">{msg}</p>}
    </div>
  );
}

export function LocationStep({ form, set, update, errors }) {
  const show = detailFields(form);
  return (
    <div className="lf-step">
      <p className="lf-note">HOMLYO lists properties located in India. Owners and buyers can be anywhere.</p>
      {show.project_name && (
        <div className="lf-grid">
          <TextInput form={form} set={set} errors={errors} name="project_name" maxLength={120}
            label={form.category === "gated" ? "Community name" : "Project name"}
            placeholder={form.category === "gated" ? "e.g. Palm Meadows" : "e.g. Riverside Residences"} />
          {show.developer_name && (
            <TextInput form={form} set={set} errors={errors} name="developer_name" label="Developer / builder"
              optional maxLength={120} />
          )}
        </div>
      )}
      <TextInput form={form} set={set} errors={errors} name="location" label="Street address or landmark"
        maxLength={255} placeholder="House / plot no., street, landmark"
        hint="Shown on the listing page. Leave out flat numbers if you prefer." />
      <div className="lf-grid">
        <TextInput form={form} set={set} errors={errors} name="locality" label="Locality / area" optional
          maxLength={120} placeholder="e.g. Indiranagar" />
        <TextInput form={form} set={set} errors={errors} name="city" label="City" maxLength={100}
          placeholder="e.g. Bengaluru" />
      </div>
      <div className="lf-grid">
        <Field id="lf-state" label="State / union territory" error={errors.state}>
          {(a11y) => (
            <select className="hm-select" value={form.state} onChange={set("state")} {...a11y}>
              <option value="">Select…</option>
              {form.state && ![...INDIAN_STATES, ...UNION_TERRITORIES].includes(form.state) && (
                <option value={form.state}>{form.state}</option>
              )}
              <optgroup label="States">{INDIAN_STATES.map((n) => <option key={n} value={n}>{n}</option>)}</optgroup>
              <optgroup label="Union territories">
                {UNION_TERRITORIES.map((n) => <option key={n} value={n}>{n}</option>)}
              </optgroup>
            </select>
          )}
        </Field>
        <TextInput form={form} set={set} errors={errors} name="pincode" label="PIN code" optional
          inputMode="numeric" maxLength={7} placeholder="560038" />
      </div>
      <h3 className="lf-sub">Map pin <span className="lf-opt">Optional</span></h3>
      <p className="lf-hint">Lets buyers see the area on a map. Pick it on the map below, or type the two numbers.</p>
      <PinPicker form={form} update={update} />
      <div className="lf-grid">
        <TextInput form={form} set={set} errors={errors} name="latitude" label="Latitude" optional
          inputMode="decimal" placeholder="12.971599" />
        <TextInput form={form} set={set} errors={errors} name="longitude" label="Longitude" optional
          inputMode="decimal" placeholder="77.594566" />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Step 3 - details                                                           */
/* -------------------------------------------------------------------------- */

export function DetailsStep({ form, set, errors }) {
  const show = detailFields(form);
  const land = groupOf(form.property_type) === "land";
  const p = { form, set, errors };
  const unit = AREA_UNIT_SHORT[form.area_unit] || "sq.ft";
  const sqftForm = { ...form, area: toSqft(form.area, form.area_unit) };
  const inSqft = form.area_unit !== "sqft" && Number(form.area) > 0 ? Number(sqftForm.area) : null;
  return (
    <div className="lf-step">
      <h3 className="lf-sub">Price</h3>
      <div className="lf-grid">
        <TextInput {...p} name="price" label={`${priceLabel(form.purpose)} (₹)`} {...numberProps(1, undefined, "1")}
          hint={form.purpose === "rent" ? "Per month, in Indian rupees." : form.purpose === "lease"
            ? "Total lease amount for the term, in Indian rupees." : "In Indian rupees."} />
        <div className="lf-field lf-check-wrap">
          <label className="lf-check">
            <input type="checkbox" checked={form.price_negotiable}
              onChange={(e) => set("price_negotiable")({ target: { value: e.target.checked } })} />
            Price is negotiable
          </label>
        </div>
        {show.maintenance_monthly && (
          <TextInput {...p} name="maintenance_monthly" label="Maintenance per month (₹)" optional {...numberProps(0)} />
        )}
        {show.security_deposit && (
          <TextInput {...p} name="security_deposit" label="Security deposit (₹)" optional {...numberProps(0)} />
        )}
        {show.lease_duration_months && (
          <TextInput {...p} name="lease_duration_months" label="Lease term (months)" optional
            {...numberProps(1, 600)} hint="e.g. 36 for three years." />
        )}
      </div>

      <h3 className="lf-sub">Size</h3>
      <div className="lf-grid">
        <SelectInput {...p} name="area_unit" label="Area unit" placeholder="Square feet (sq.ft)"
          options={LISTING_AREA_UNITS.filter((u) => u.key !== "sqft").map((u) => [u.key, u.label])}
          hint="All area fields below use this unit. HOMLYO shows areas in sq.ft." />
        <TextInput {...p} name="area" label={`${areaLabel(form.property_type)} (${unit})`} {...numberProps(0.01, undefined, "any")}
          hint={inSqft ? `= ${inSqft.toLocaleString("en-IN")} sq.ft` : land ? "1 acre = 43,560 sq.ft." : "Total built-up area."} />
        {show.carpet_area && (
          <TextInput {...p} name="carpet_area" label={`Carpet area (${unit})`} optional {...numberProps(0.01, undefined, "any")} />
        )}
        {show.plot_area && (
          <TextInput {...p} name="plot_area" label={`Plot area (${unit})`} optional {...numberProps(0.01, undefined, "any")} />
        )}
      </div>
      {formatPricePerSqft(sqftForm) && (
        <p className="lf-psf" aria-live="polite">
          <strong>Price per sq.ft: {formatPricePerSqft(sqftForm)}</strong>
          <span>
            Shown on your listing card and property page so buyers can compare it with other homes in the same
            locality. {PER_SQFT_EXPLAINER}
          </span>
        </p>
      )}

      {show.rooms && (
        <>
          <h3 className="lf-sub">Rooms</h3>
          <div className="lf-grid lf-grid--4">
            <TextInput {...p} name="bedrooms" label="Bedrooms" optional {...numberProps(0, 20)} />
            <TextInput {...p} name="bathrooms" label="Bathrooms" optional {...numberProps(0, 20)} />
            <TextInput {...p} name="balconies" label="Balconies" optional {...numberProps(0, 20)} />
            {show.parking && <TextInput {...p} name="parking" label="Parking spaces" optional {...numberProps(0, 50)} />}
          </div>
        </>
      )}

      {!land && (
        <>
          <h3 className="lf-sub">Building</h3>
          <div className="lf-grid lf-grid--4">
            {show.floor_number && (
              <TextInput {...p} name="floor_number" label="Floor" optional {...numberProps(-3, 200)}
                hint="0 = ground, -1 = basement." />
            )}
            {show.total_floors && <TextInput {...p} name="total_floors" label="Total floors" optional {...numberProps(1, 200)} />}
            {!show.rooms && show.parking && (
              <TextInput {...p} name="parking" label="Parking spaces" optional {...numberProps(0, 50)} />
            )}
            {show.furnishing && <SelectInput {...p} name="furnishing" label="Furnishing" optional options={FURNISHING_OPTIONS} />}
            {show.property_age_years && (
              <TextInput {...p} name="property_age_years" label="Age (years)" optional {...numberProps(0, 200)} />
            )}
          </div>
        </>
      )}

      <h3 className="lf-sub">{land ? "Plot" : "Possession"}</h3>
      <div className="lf-grid">
        <SelectInput {...p} name="facing" label="Facing" optional options={FACING_OPTIONS} />
        {show.availability && (
          <SelectInput {...p} name="availability" label="Availability" optional options={AVAILABILITY_OPTIONS} />
        )}
        {show.availability && (
          <TextInput {...p} name="available_from" type="date" optional
            label={form.availability === "under_construction" ? "Expected possession" : "Available from"} />
        )}
      </div>

      <h3 className="lf-sub">Listed by</h3>
      <div className="lf-grid">
        <fieldset className="lf-field lf-seg-wrap">
          <legend className="hm-label">Who is listing?</legend>
          <div className="lf-seg" role="radiogroup">
            {[["owner", "Owner"], ["agent", "Agent"], ["builder", "Builder"]].map(([v, l]) => (
              <label key={v} className={`lf-seg__opt${form.listed_by === v ? " is-active" : ""}`}>
                <input type="radio" name="lf-listed_by" value={v} checked={form.listed_by === v}
                  onChange={set("listed_by")} />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
        {form.listed_by !== "owner" && (
          <TextInput {...p} name="agent_name" maxLength={120}
            label={form.listed_by === "builder" ? "Builder / developer name" : "Agent's name"}
            hint="A verified agent or builder profile adds a badge to your listings." />
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Step 4 - amenities                                                         */
/* -------------------------------------------------------------------------- */

export function AmenitiesStep({ form, update, set, errors }) {
  const options = amenitiesFor(form.property_type);
  const toggle = (key) =>
    update({ amenities: form.amenities.includes(key) ? form.amenities.filter((a) => a !== key) : [...form.amenities, key] });
  return (
    <div className="lf-step">
      <fieldset className="lf-amen">
        <legend className="hm-label">Amenities <span className="lf-opt">Optional</span></legend>
        <div className="lf-amen__grid">
          {options.map((a) => {
            const on = form.amenities.includes(a.key);
            return (
              <label key={a.key} className={`lf-chip${on ? " is-on" : ""}`}>
                <input type="checkbox" checked={on} onChange={() => toggle(a.key)} />
                {on && <Check size={14} aria-hidden="true" />} {a.label}
              </label>
            );
          })}
        </div>
      </fieldset>
      <Field id="lf-nearby_facilities" label="Nearby facilities" optional error={errors.nearby_facilities}
        hint="Schools, hospitals, transport, markets - one line is enough.">
        {(a11y) => (
          <textarea className="hm-textarea" rows={3} maxLength={1000} value={form.nearby_facilities}
            onChange={set("nearby_facilities")} {...a11y} />
        )}
      </Field>
      <TextInput form={form} set={set} errors={errors} name="video_url" type="url" label="Video tour link" optional
        hint="An https YouTube or Vimeo link. Buyers open it on YouTube or Vimeo." placeholder="https://youtu.be/…" maxLength={300} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Step 5 - photos                                                            */
/* -------------------------------------------------------------------------- */

function Thumb({ file, url, label, onRemove, badge }) {
  // Saved photos come from the API (absolute URL, or /media/... with the API
  // base); a picked file is previewed from memory.
  const src = useMemo(() => (file ? URL.createObjectURL(file) : mediaUrl(url)), [file, url]);
  const [broken, setBroken] = useState("");
  useEffect(() => () => {
    if (file && src) URL.revokeObjectURL(src);
  }, [file, src]);
  return (
    <li className="lf-thumb">
      {src && broken !== src ? (
        <img src={src} alt={label} onError={() => setBroken(src)} />
      ) : (
        <span className="lf-thumb__ph" role="img" aria-label={src ? `${label} (photo unavailable)` : label}>
          <FileImage size={22} aria-hidden="true" />
        </span>
      )}
      {badge && <span className="lf-thumb__badge"><Star size={12} aria-hidden="true" /> {badge}</span>}
      <button type="button" className="lf-thumb__rm" onClick={onRemove} aria-label={`Remove ${label}`}>
        <Trash2 size={14} aria-hidden="true" />
      </button>
    </li>
  );
}

export function PhotosStep({ form, photos, setPhotos, photoErrors, onPick }) {
  const show = detailFields(form);
  const { cover, existingCover, gallery, existingGallery, plans, existingPlans } = photos;
  const galleryCount = gallery.length + existingGallery.length;
  const planCount = plans.length + existingPlans.length;
  const hasCover = Boolean(cover || existingCover);

  return (
    <div className="lf-step">
      <p className="lf-note">
        JPG, PNG or WEBP, up to 5 MB each. The first photo is the cover shown on cards. Photos are public;
        never upload ownership documents here - those go privately to Property Verification.
      </p>

      <section className="lf-photos" aria-labelledby="lf-photos-h">
        <h3 id="lf-photos-h" className="lf-sub">
          Photos <span className="lf-opt">Optional</span>
          <small className="lf-count">{(hasCover ? 1 : 0) + galleryCount}/{PHOTO_LIMITS.gallery + 1}</small>
        </h3>
        <ul className="lf-thumbs">
          {cover && (
            <Thumb file={cover} label="New cover photo" badge="Cover"
              onRemove={() => setPhotos((p) => ({ ...p, cover: null }))} />
          )}
          {!cover && existingCover && (
            <Thumb url={existingCover} label="Current cover photo" badge="Cover"
              onRemove={() => setPhotos((p) => ({ ...p, existingCover: null, removeCover: true }))} />
          )}
          {existingGallery.map((g) => (
            <Thumb key={`e${g.id}`} url={g.image} label={g.caption || "Gallery photo"}
              onRemove={() => setPhotos((p) => ({
                ...p, existingGallery: p.existingGallery.filter((x) => x.id !== g.id),
                removeIds: [...p.removeIds, g.id],
              }))} />
          ))}
          {gallery.map((f, i) => (
            <Thumb key={`n${i}-${f.name}`} file={f} label={f.name}
              onRemove={() => setPhotos((p) => ({ ...p, gallery: p.gallery.filter((_, j) => j !== i) }))} />
          ))}
          {galleryCount < PHOTO_LIMITS.gallery && (
            <li>
              <label className="lf-add">
                <ImagePlus size={22} aria-hidden="true" />
                <span>{hasCover ? "Add photos" : "Add a cover photo"}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
                  onChange={(e) => { onPick("photo", e.target.files); e.target.value = ""; }} />
              </label>
            </li>
          )}
        </ul>
      </section>

      {show.floor_plan && (
        <section className="lf-photos" aria-labelledby="lf-plans-h">
          <h3 id="lf-plans-h" className="lf-sub">
            Floor plans <span className="lf-opt">Optional</span>
            <small className="lf-count">{planCount}/{PHOTO_LIMITS.floorPlans}</small>
          </h3>
          <ul className="lf-thumbs">
            {existingPlans.map((g) => (
              <Thumb key={`ep${g.id}`} url={g.image} label="Floor plan"
                onRemove={() => setPhotos((p) => ({
                  ...p, existingPlans: p.existingPlans.filter((x) => x.id !== g.id),
                  removeIds: [...p.removeIds, g.id],
                }))} />
            ))}
            {plans.map((f, i) => (
              <Thumb key={`np${i}-${f.name}`} file={f} label={f.name}
                onRemove={() => setPhotos((p) => ({ ...p, plans: p.plans.filter((_, j) => j !== i) }))} />
            ))}
            {planCount < PHOTO_LIMITS.floorPlans && (
              <li>
                <label className="lf-add">
                  <UploadCloud size={22} aria-hidden="true" />
                  <span>Add a floor plan</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
                    onChange={(e) => { onPick("floor_plan", e.target.files); e.target.value = ""; }} />
                </label>
              </li>
            )}
          </ul>
        </section>
      )}

      {photoErrors.length > 0 && (
        <div className="hm-alert hm-alert--error" role="alert">
          <ul className="lf-errlist">{photoErrors.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Step 6 - review                                                            */
/* -------------------------------------------------------------------------- */

const fmtNum = (v, suffix = "") => (v === "" || v == null ? null : `${Number(v).toLocaleString("en-IN")}${suffix}`);
const opt = (list, v) => list.find(([k]) => k === v)?.[1] || null;

export function ReviewStep({ form, photos, goTo }) {
  const show = detailFields(form);
  const unitKey = form.area_unit || "sqft";
  const sqftForm = { ...form, area: toSqft(form.area, unitKey) };
  const fmtArea = (v) => {
    if (v === "" || v == null) return null;
    const base = fmtNum(toSqft(v, unitKey), " sq.ft");
    return unitKey === "sqft" ? base : `${fmtNum(v, ` ${AREA_UNIT_SHORT[unitKey]}`)} (${base})`;
  };
  const cat = listingCategory(form.category);
  const sections = [
    {
      step: 0, title: "Category",
      rows: [
        ["Category", cat.label],
        ["Property type", propertyTypeLabel(form.property_type)],
        ["I want to", form.purpose === "use" ? "Personal use (existing)" : PURPOSE_NAMES[form.purpose]],
        ["Title", form.title],
        ["Description", form.description],
      ],
    },
    {
      step: 1, title: "Location",
      rows: [
        [form.category === "gated" ? "Community" : "Project", show.project_name ? form.project_name : null],
        ["Developer", show.developer_name ? form.developer_name : null],
        ["Address", form.location],
        ["Locality", form.locality],
        ["City", form.city],
        ["State / UT", form.state],
        ["PIN code", form.pincode],
        ["Map pin", form.latitude && form.longitude ? `${form.latitude}, ${form.longitude}` : null],
      ],
    },
    {
      step: 2, title: "Details",
      rows: [
        [priceLabel(form.purpose), form.price ? <Price key="price" amount={form.price} /> : null],
        ["Negotiable", form.price_negotiable ? "Yes" : null],
        ["Maintenance / month", show.maintenance_monthly ? fmtNum(form.maintenance_monthly, " ₹") : null],
        ["Security deposit", show.security_deposit ? fmtNum(form.security_deposit, " ₹") : null],
        ["Lease term", show.lease_duration_months ? fmtNum(form.lease_duration_months, " months") : null],
        [areaLabel(form.property_type), fmtArea(form.area)],
        ["Price per sq.ft", formatPricePerSqft(sqftForm)],
        ["Carpet area", show.carpet_area ? fmtArea(form.carpet_area) : null],
        ["Plot area", show.plot_area ? fmtArea(form.plot_area) : null],
        ["Bedrooms", show.rooms ? fmtNum(form.bedrooms) : null],
        ["Bathrooms", show.rooms ? fmtNum(form.bathrooms) : null],
        ["Balconies", show.balconies ? fmtNum(form.balconies) : null],
        ["Floor", show.floor_number ? form.floor_number : null],
        ["Total floors", show.total_floors ? form.total_floors : null],
        ["Parking", show.parking ? fmtNum(form.parking) : null],
        ["Furnishing", show.furnishing ? opt(FURNISHING_OPTIONS, form.furnishing) : null],
        ["Facing", opt(FACING_OPTIONS, form.facing)],
        ["Age", show.property_age_years ? fmtNum(form.property_age_years, " years") : null],
        ["Availability", show.availability ? opt(AVAILABILITY_OPTIONS, form.availability) : null],
        [form.availability === "under_construction" ? "Possession" : "Available from",
          show.availability ? form.available_from : null],
        ["Listed by", form.listed_by === "owner" ? "Owner" : `${form.listed_by === "builder" ? "Builder" : "Agent"} - ${form.agent_name}`],
      ],
    },
    {
      step: 3, title: "Amenities",
      rows: [
        ["Amenities", form.amenities.length ? form.amenities.map(amenityLabel).join(", ") : null],
        ["Nearby", form.nearby_facilities],
        ["Video", form.video_url],
      ],
    },
    {
      step: 4, title: "Photos",
      rows: [
        ["Cover photo", photos.cover ? photos.cover.name : photos.existingCover ? "Current photo" : null],
        ["More photos", String(photos.gallery.length + photos.existingGallery.length)],
        ["Floor plans", show.floor_plan ? String(photos.plans.length + photos.existingPlans.length) : null],
      ],
    },
  ];

  const noPhotos = !photos.cover && !photos.existingCover && photos.gallery.length + photos.existingGallery.length === 0;
  return (
    <div className="lf-step lf-review">
      {noPhotos && (
        <div className="hm-alert hm-alert--warning lf-review__nophotos" role="note">
          <span>
            <strong>No photos added.</strong> Your listing will show a “Photos not added yet” placeholder.
            Listings with photos get more enquiries.
          </span>
          <button type="button" className="hm-btn hm-btn--sm hm-btn--ghost" onClick={() => goTo(4)}>Add photos</button>
        </div>
      )}
      {sections.map((s) => (
        <section key={s.title} className="lf-review__sec" aria-labelledby={`lf-rv-${s.step}`}>
          <header>
            <h3 id={`lf-rv-${s.step}`}>{s.title}</h3>
            <button type="button" className="ap-card__link" onClick={() => goTo(s.step)}>
              <Pencil size={13} aria-hidden="true" /> Edit<span className="hm-sr-only"> {s.title}</span>
            </button>
          </header>
          <dl>
            {s.rows.map(([k, v]) => (
              <div key={k} className={v === null || v === "" ? "is-empty" : ""}>
                <dt>{k}</dt>
                <dd>{v === null || v === "" ? "Not added" : v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
