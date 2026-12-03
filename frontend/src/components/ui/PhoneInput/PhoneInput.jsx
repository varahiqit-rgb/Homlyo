// ============================================================
// International phone number input
//
//   [ 🇮🇳 +91 ▾ ][ 98765 43210            ]
//
// * Country picker: searchable listbox (name, ISO code or calling code),
//   full keyboard support, flags loaded on demand.
// * Formats as you type for the selected country (AsYouType).
// * Typing or pasting "+44 7400 123456" switches the country (flag and
//   calling code) as soon as the calling code is typed.
// * The flag always follows the country the parent holds, which is the
//   country reported in onChange - so the flag, the calling code and the
//   submitted number can't drift apart.
// * Calls onChange({ country, national, e164, valid }) - the form sends
//   `e164` + `country`; the backend re-validates authoritatively.
//
// Validation here uses libphonenumber-js "min" metadata (length rules) to
// keep the bundle small; the backend uses the full metadata.
// ============================================================

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AsYouType, parsePhoneNumberFromString } from "libphonenumber-js/min";

import {
  DEFAULT_COUNTRY,
  countryForCallingCode,
  flagUrl,
  getCountryOptions,
  matchesQuery,
  matchRank,
  suggestedCountries,
} from "./countries";
import { describePhone } from "../../../utils/phone";
import "./PhoneInput.css";

const isInternational = (raw) => /^\s*(\+|00)/.test(raw);
// Leading whitespace only - a trailing space is the user typing "+65 ".
const toPlus = (raw) => raw.replace(/^\s+/, "").replace(/^00/, "+");

/**
 * The country an international entry ("+65 9123…") belongs to, from as
 * little as its calling code. Falls back to `current` when no calling code
 * is recognisable yet ("+", "+6").
 */
const countryOfInternational = (raw, current) => {
  const typer = new AsYouType();
  typer.input(toPlus(raw));
  return typer.getCountry() || countryForCallingCode(typer.getCallingCode(), current) || current;
};

/** The subscriber digits of an international entry, without its "+code". */
const nationalDigitsOf = (raw) => {
  const typer = new AsYouType();
  typer.input(toPlus(raw));
  return typer.getNationalNumber();
};

function Flag({ iso }) {
  const src = flagUrl(iso);
  if (!src) return <span className="pi-flag pi-flag--blank" aria-hidden="true" />;
  return (
    <img className="pi-flag" src={src} alt="" width="21" height="14" loading="lazy" decoding="async" />
  );
}

export default function PhoneInput({
  id,
  label = "Mobile number",
  country: countryProp = DEFAULT_COUNTRY,
  value = "",
  onChange,
  error = "",
  hint = "",
  required = false,
  disabled = false,
  autoFocus = false,
  // Optional; by default an Indian sample number or "Mobile number".
  placeholder,
}) {
  const uid = useId();
  const inputId = id || `phone-${uid}`;
  const listId = `${inputId}-list`;
  const hintId = `${inputId}-hint`;

  const [country, setCountry] = useState(countryProp || DEFAULT_COUNTRY);
  // Follow the parent's country. onChange may report a different country
  // than the one picked (a +1 number that turns out to be Canadian), and a
  // form may reset or load a saved country; the flag must show that one.
  const [syncedProp, setSyncedProp] = useState(countryProp);
  if (countryProp !== syncedProp) {
    setSyncedProp(countryProp);
    if (countryProp) setCountry(countryProp);
  }
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  const numberRef = useRef(null);

  const all = getCountryOptions();
  const current = all.find((c) => c.iso === country) || all.find((c) => c.iso === DEFAULT_COUNTRY);

  const options = useMemo(() => {
    const filtered = all.filter((c) => matchesQuery(c, query));
    // Best match first (stable sort keeps the rest alphabetical).
    if (query) return filtered.sort((a, b) => matchRank(a, query) - matchRank(b, query));
    const pinned = suggestedCountries()
      .map((iso) => all.find((c) => c.iso === iso))
      .filter(Boolean);
    return [...pinned, ...filtered.filter((c) => !pinned.includes(c))];
  }, [all, query]);

  const emit = (nextCountry, nextNational) => onChange?.(describePhone(nextCountry, nextNational));

  // close on outside click
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  // keep the highlighted option in view
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [active, open]);

  const choose = (iso) => {
    setCountry(iso);
    setOpen(false);
    setQuery("");
    // A number still carrying another country's "+code" would override the
    // choice, so keep its digits and drop the code; national numbers are
    // kept as typed.
    let next = value;
    if (isInternational(value)) {
      const digits = nationalDigitsOf(value);
      next = digits ? new AsYouType(iso).input(digits) : "";
    }
    emit(iso, next);
    numberRef.current?.focus();
  };

  const onSearchKey = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (options[active]) choose(options[active].iso);
    } else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
      if (e.key === "Escape") buttonRef.current?.focus();
    }
  };

  const onNumberChange = (e) => {
    let raw = e.target.value.replace(/[^\d+\-\s()]/g, "");
    let nextCountry = country;
    // Pasted/typed international form -> adopt its country. A complete
    // number is shown in national form under its country; a partial one
    // keeps its "+code" while the flag already shows that code's country.
    if (isInternational(raw)) {
      raw = toPlus(raw);
      const parsed = parsePhoneNumberFromString(raw);
      if (parsed?.country) {
        nextCountry = parsed.country;
        // National form, leaving out the trunk "0" only where the country's
        // own rules make it optional (India: "98765 43210", as typed by
        // hand); countries that write it keep it (UK "07400 123456").
        raw = parsed.format("NATIONAL", { nationalPrefix: false });
      } else {
        nextCountry = countryOfInternational(raw, country);
      }
      if (nextCountry !== country) setCountry(nextCountry);
    }
    // Format while typing, but not while deleting (keeps the caret sane).
    const deleting = raw.length < value.length;
    const display = deleting || raw.startsWith("+") ? raw : new AsYouType(nextCountry).input(raw);
    emit(nextCountry, display);
  };

  const describedBy = [error ? `${inputId}-error` : "", hint ? hintId : ""].filter(Boolean).join(" ");

  return (
    <div className={`hm-field pi${error ? " pi--error" : ""}`} ref={wrapRef}>
      <label className="hm-label" htmlFor={inputId}>
        {label}
      </label>
      <div className="pi__row">
        <button
          ref={buttonRef}
          type="button"
          className="pi__country"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={`Country calling code: ${current.name} +${current.dial}. Change country`}
          onClick={() => {
            setActive(0);
            setOpen((o) => !o);
          }}
          disabled={disabled}
        >
          <Flag iso={current.iso} />
          <span className="pi__dial">+{current.dial}</span>
          <span className="pi__caret" aria-hidden="true">▾</span>
        </button>
        <input
          ref={numberRef}
          id={inputId}
          className="hm-input pi__number"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={placeholder ?? (country === "IN" ? "98765 43210" : "Mobile number")}
          value={value}
          onChange={onNumberChange}
          required={required}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy || undefined}
        />
      </div>

      {open && (
        <div className="pi__popover">
          <input
            ref={searchRef}
            className="hm-input pi__search"
            type="search"
            placeholder="Search country or code"
            aria-label="Search countries"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={options[active] ? `${listId}-${options[active].iso}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onSearchKey}
          />
          <ul className="pi__list" role="listbox" id={listId} ref={listRef} aria-label="Countries">
            {options.length === 0 && <li className="pi__empty">No matching country</li>}
            {options.map((c, i) => (
              <li
                key={`${c.iso}-${i}`}
                id={`${listId}-${c.iso}`}
                role="option"
                data-index={i}
                aria-selected={c.iso === country}
                className={`pi__option${i === active ? " is-active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(c.iso)}
              >
                <Flag iso={c.iso} />
                <span className="pi__name">{c.name}</span>
                <span className="pi__code">+{c.dial}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hint && !error && (
        <span id={hintId} className="pi__hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${inputId}-error`} className="hm-error-text" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
