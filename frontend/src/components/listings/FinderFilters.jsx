import { useMemo } from "react";
import { SlidersHorizontal, X } from "lucide-react";

import {
  BATHROOM_OPTIONS,
  BEDROOM_OPTIONS,
  BUDGET_PRESETS,
  PARKING_OPTIONS,
  PROPERTY_TYPES,
  PURPOSE_OPTIONS,
  TYPE_GROUP_LABELS,
  activeFilterCount,
  amenityGroupFor,
  budgetMode,
  detailKeysFor,
  filterErrors,
  profileFor,
  showsRooms,
} from "../../constants/finder";
import { INDIAN_STATES, UNION_TERRITORIES } from "../../constants/india";
import {
  AMENITIES,
  AVAILABILITY_OPTIONS,
  FACING_OPTIONS,
  FURNISHING_OPTIONS,
} from "../../constants/listingForm";
import { formatINRShort } from "../../utils/format";

const budgetLabel = (amount, mode) => `${formatINRShort(amount)}${mode === "rent" ? " / month" : ""}`;

/**
 * Property Finder filters. Only the filters that make sense for the
 * selected category are rendered (constants/finder.js FILTER_PROFILES):
 * bedrooms/bathrooms for residential searches, commercial sub-types for
 * Commercial, land types and land area for Plots & Lands, project /
 * community name for New Projects and Gated Communities.
 */
export default function FinderFilters({ filters, update, onClear, locations, idPrefix = "ff" }) {
  const profile = profileFor(filters.category);
  const mode = budgetMode(filters);
  const errors = filterErrors(filters);
  const rooms = showsRooms(filters);
  const id = (name) => `${idPrefix}-${name}`;
  const set = (key) => (e) => update({ [key]: e.target.value });
  const digits = (key, max) => (e) => update({ [key]: e.target.value.replace(/\D/g, "").slice(0, max) });

  const typeGroups = useMemo(() => {
    const groups = {};
    PROPERTY_TYPES.filter((t) => profile.types.includes(t.key)).forEach((t) => {
      (groups[t.group] ||= []).push(t);
    });
    return Object.entries(groups);
  }, [profile]);

  const cities = useMemo(() => {
    if (!locations?.states) return [];
    if (filters.state) return locations.states.find((s) => s.name === filters.state)?.cities || [];
    const seen = new Map();
    locations.states.forEach((s) => (s.cities || []).forEach((c) => {
      seen.set(c.name, (seen.get(c.name) || 0) + c.count);
    }));
    return [...seen.entries()].map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [locations, filters.state]);

  const stateOption = (name) => {
    const n = locations?.states?.find((s) => s.name === name)?.count;
    return (
      <option key={name} value={name}>
        {name}
        {n ? ` (${n})` : ""}
      </option>
    );
  };

  const bedKey = BEDROOM_OPTIONS.find(
    (o) => o.min === filters.min_bedrooms && o.max === filters.max_bedrooms
  )?.key ?? "";

  const count = activeFilterCount(filters);
  const details = detailKeysFor(filters);
  const has = (key) => details.includes(key);
  const selectedAmenities = filters.amenities ? filters.amenities.split(",") : [];
  const amenityGroup = amenityGroupFor(filters);
  const amenityOptions = AMENITIES.filter(
    (a) => a.groups.includes(amenityGroup) || selectedAmenities.includes(a.key)
  );
  const toggleAmenity = (key) => {
    const next = selectedAmenities.includes(key)
      ? selectedAmenities.filter((k) => k !== key)
      : [...selectedAmenities, key].slice(0, 10);
    update({ amenities: next.sort().join(",") });
  };
  const detailCount = details.filter((k) => filters[k]).length;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="ff" role="group" aria-label="Property filters">
      {profile.purpose && (
        <fieldset className="ff__set">
          <legend className="hm-label">Looking to</legend>
          <div className="pr-chips">
            {[{ key: "", label: "Any" }, ...PURPOSE_OPTIONS].map((o) => (
              <button
                key={o.key || "any"}
                type="button"
                className={`pr-chip${filters.purpose === o.key ? " is-active" : ""}`}
                aria-pressed={filters.purpose === o.key}
                onClick={() => update({ purpose: o.key, min_price: "", max_price: "" })}
              >
                {o.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="ff__grid">
        <div className="hm-field">
          <label className="hm-label" htmlFor={id("type")}>Property type</label>
          <select id={id("type")} className="hm-input" value={filters.property_type} onChange={set("property_type")}>
            <option value="">Any type</option>
            {typeGroups.length === 1
              ? typeGroups[0][1].map((t) => <option key={t.key} value={t.key}>{t.label}</option>)
              : typeGroups.map(([group, types]) => (
                  <optgroup key={group} label={TYPE_GROUP_LABELS[group]}>
                    {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </optgroup>
                ))}
          </select>
        </div>

        <div className="hm-field">
          <label className="hm-label" htmlFor={id("state")}>State / UT</label>
          <select
            id={id("state")}
            className="hm-input"
            value={filters.state}
            onChange={(e) => update({ state: e.target.value, city: "" })}
          >
            <option value="">All of India</option>
            <optgroup label="States">{INDIAN_STATES.map(stateOption)}</optgroup>
            <optgroup label="Union territories">{UNION_TERRITORIES.map(stateOption)}</optgroup>
          </select>
        </div>

        <div className="hm-field">
          <label className="hm-label" htmlFor={id("city")}>City</label>
          <select
            id={id("city")}
            className="hm-input"
            value={filters.city}
            onChange={set("city")}
            disabled={!cities.length && !filters.city}
          >
            <option value="">{cities.length ? "Any city" : "No cities yet"}</option>
            {filters.city && !cities.some((c) => c.name === filters.city) && (
              <option value={filters.city}>{filters.city}</option>
            )}
            {cities.map((c) => (
              <option key={c.name} value={c.name}>{c.name} ({c.count})</option>
            ))}
          </select>
        </div>

        <div className="hm-field">
          <label className="hm-label" htmlFor={id("locality")}>Locality / area</label>
          <input
            id={id("locality")}
            className="hm-input"
            value={filters.locality}
            onChange={set("locality")}
            maxLength={100}
            placeholder="e.g. Indiranagar"
          />
        </div>

        <div className="hm-field">
          <label className="hm-label" htmlFor={id("pin")}>PIN code</label>
          <input
            id={id("pin")}
            className="hm-input"
            inputMode="numeric"
            value={filters.pincode}
            onChange={digits("pincode", 6)}
            placeholder="560038 or 560"
            aria-invalid={Boolean(errors.pincode)}
            aria-describedby={id("pin-msg")}
          />
          <span id={id("pin-msg")} className={errors.pincode ? "ff__error" : "ff__help"} role={errors.pincode ? "alert" : undefined}>
            {errors.pincode || "Full 6-digit PIN, or the first 3 digits for a region."}
          </span>
        </div>

        {profile.projectLabel && (
          <div className="hm-field">
            <label className="hm-label" htmlFor={id("project")}>{profile.projectLabel}</label>
            <input
              id={id("project")}
              className="hm-input"
              value={filters.project}
              onChange={set("project")}
              maxLength={100}
              placeholder="e.g. Palm Meadows"
            />
          </div>
        )}
      </div>

      <fieldset className="ff__set">
        <legend className="hm-label">
          Budget{mode === "rent" ? " (per month)" : ""}
        </legend>
        <div className="ff__range">
          <label className="hm-visually-hidden" htmlFor={id("min-price")}>Minimum budget</label>
          <select
            id={id("min-price")}
            className="hm-input"
            value={filters.min_price}
            onChange={set("min_price")}
            aria-invalid={Boolean(errors.price)}
            aria-describedby={errors.price ? id("price-msg") : undefined}
          >
            <option value="">No minimum</option>
            {BUDGET_PRESETS[mode].map((v) => <option key={v} value={String(v)}>{budgetLabel(v, mode)}</option>)}
            {filters.min_price && !BUDGET_PRESETS[mode].includes(Number(filters.min_price)) && (
              <option value={filters.min_price}>{budgetLabel(filters.min_price, mode)}</option>
            )}
          </select>
          <span aria-hidden="true">to</span>
          <label className="hm-visually-hidden" htmlFor={id("max-price")}>Maximum budget</label>
          <select
            id={id("max-price")}
            className="hm-input"
            value={filters.max_price}
            onChange={set("max_price")}
            aria-invalid={Boolean(errors.price)}
            aria-describedby={errors.price ? id("price-msg") : undefined}
          >
            <option value="">No maximum</option>
            {BUDGET_PRESETS[mode].map((v) => <option key={v} value={String(v)}>{budgetLabel(v, mode)}</option>)}
            {filters.max_price && !BUDGET_PRESETS[mode].includes(Number(filters.max_price)) && (
              <option value={filters.max_price}>{budgetLabel(filters.max_price, mode)}</option>
            )}
          </select>
        </div>
        {errors.price && <p id={id("price-msg")} className="ff__error" role="alert">{errors.price}</p>}
      </fieldset>

      <fieldset className="ff__set">
        <legend className="hm-label">{profile.areaLabel}</legend>
        <div className="ff__range">
          <label className="hm-visually-hidden" htmlFor={id("min-area")}>Minimum area in square feet</label>
          <input
            id={id("min-area")}
            className="hm-input"
            inputMode="numeric"
            placeholder="Min"
            value={filters.min_area}
            onChange={digits("min_area", 9)}
            aria-invalid={Boolean(errors.area)}
            aria-describedby={errors.area ? id("area-msg") : undefined}
          />
          <span aria-hidden="true">to</span>
          <label className="hm-visually-hidden" htmlFor={id("max-area")}>Maximum area in square feet</label>
          <input
            id={id("max-area")}
            className="hm-input"
            inputMode="numeric"
            placeholder="Max"
            value={filters.max_area}
            onChange={digits("max_area", 9)}
            aria-invalid={Boolean(errors.area)}
            aria-describedby={errors.area ? id("area-msg") : undefined}
          />
        </div>
        {errors.area && <p id={id("area-msg")} className="ff__error" role="alert">{errors.area}</p>}
      </fieldset>

      {rooms && (
        <div className="ff__rooms">
          <fieldset className="ff__set">
            <legend className="hm-label">Bedrooms</legend>
            <div className="pr-chips">
              {BEDROOM_OPTIONS.map((o) => (
                <button
                  key={o.key || "any"}
                  type="button"
                  className={`pr-chip${bedKey === o.key ? " is-active" : ""}`}
                  aria-pressed={bedKey === o.key}
                  onClick={() => update({ min_bedrooms: o.min, max_bedrooms: o.max })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="hm-field">
            <label className="hm-label" htmlFor={id("baths")}>Bathrooms</label>
            <select id={id("baths")} className="hm-input" value={filters.min_bathrooms} onChange={set("min_bathrooms")}>
              {BATHROOM_OPTIONS.map((v) => (
                <option key={v || "any"} value={v}>{v ? `${v}+` : "Any"}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      <details className="ff__more" open={detailCount > 0 || undefined}>
        <summary>
          <SlidersHorizontal size={15} aria-hidden="true" /> More filters
          {detailCount > 0 && <span className="ff__more-count">{detailCount}</span>}
        </summary>
        <div className="ff__grid">
          {has("furnishing") && (
            <div className="hm-field">
              <label className="hm-label" htmlFor={id("furnishing")}>Furnishing</label>
              <select id={id("furnishing")} className="hm-input" value={filters.furnishing} onChange={set("furnishing")}>
                <option value="">Any</option>
                {FURNISHING_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
          )}
          {has("availability") && (
            <div className="hm-field">
              <label className="hm-label" htmlFor={id("availability")}>Availability</label>
              <select
                id={id("availability")}
                className="hm-input"
                value={filters.availability}
                onChange={(e) => update({
                  availability: e.target.value,
                  ...(e.target.value === "ready" ? { possession_by: "" } : {}),
                })}
              >
                <option value="">Any</option>
                {AVAILABILITY_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
          )}
          {has("possession_by") && filters.availability !== "ready" && (
            <div className="hm-field">
              <label className="hm-label" htmlFor={id("possession")}>Possession by</label>
              <input
                id={id("possession")}
                type="date"
                className="hm-input"
                min={today}
                value={filters.possession_by}
                onChange={set("possession_by")}
                aria-describedby={id("possession-msg")}
              />
              <span id={id("possession-msg")} className="ff__help">Ready to move, or available by this date.</span>
            </div>
          )}
          {has("facing") && (
            <div className="hm-field">
              <label className="hm-label" htmlFor={id("facing")}>Facing</label>
              <select id={id("facing")} className="hm-input" value={filters.facing} onChange={set("facing")}>
                <option value="">Any direction</option>
                {FACING_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
          )}
          {has("min_parking") && (
            <div className="hm-field">
              <label className="hm-label" htmlFor={id("parking")}>Parking</label>
              <select id={id("parking")} className="hm-input" value={filters.min_parking} onChange={set("min_parking")}>
                {PARKING_OPTIONS.map((v) => (
                  <option key={v || "any"} value={v}>{v ? `${v}+ spaces` : "Any"}</option>
                ))}
              </select>
            </div>
          )}
          {has("listed_by") && (
            <div className="hm-field">
              <label className="hm-label" htmlFor={id("listed-by")}>Listed by</label>
              <select id={id("listed-by")} className="hm-input" value={filters.listed_by} onChange={set("listed_by")}>
                <option value="">Owner or agent</option>
                <option value="owner">Owner</option>
                <option value="agent">Agent</option>
              </select>
            </div>
          )}
        </div>
        {has("amenities") && (
          <fieldset className="ff__set">
            <legend className="hm-label">Amenities (all of)</legend>
            <div className="pr-chips">
              {amenityOptions.map((a) => {
                const on = selectedAmenities.includes(a.key);
                return (
                  <button
                    key={a.key}
                    type="button"
                    className={`pr-chip${on ? " is-active" : ""}`}
                    aria-pressed={on}
                    onClick={() => toggleAmenity(a.key)}
                  >
                    {a.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        {has("negotiable") && (
          <label className="ff__check">
            <input
              type="checkbox"
              checked={filters.negotiable === "1"}
              onChange={(e) => update({ negotiable: e.target.checked ? "1" : "" })}
            />
            Price negotiable only
          </label>
        )}
      </details>

      <div className="ff__foot">
        <label className="ff__check">
          <input
            type="checkbox"
            checked={filters.status === "available"}
            onChange={(e) => update({ status: e.target.checked ? "available" : "" })}
          />
          Only show available (not sold or rented)
        </label>
        {count > 0 && (
          <button type="button" className="hm-btn hm-btn--ghost" onClick={onClear}>
            <X size={14} aria-hidden="true" /> Clear filters ({count})
          </button>
        )}
      </div>
    </div>
  );
}
