import { useRef, useState } from "react";
import HeroPicture from "../common/HeroPicture";
import { IconArrowRight, IconSearch } from "./icons";
import { HOMLYO_VALUES } from "./homeValues";
import {
  SEARCH_MAX_LENGTH,
  normalizeSearchQuery,
  searchQueryError,
  stashPendingSearch,
} from "../../utils/propertySearch";

/**
 * Hero — full-bleed image + 135deg navy→blue overlay + centred headline,
 * staggered `slide-up` entrance, pill search bar.
 *
 * Search: the query is validated, kept, and handed to the Properties page
 * (which filters server-side with it). Browsing listings needs a session,
 * so a guest goes through the shared sign-in prompt first and lands on the
 * results afterwards - see utils/propertySearch.js.
 */
export default function HeroSection({ navigateTo, requireAuth, onGuestSearch }) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  const onSearch = (e) => {
    e.preventDefault();
    const cleaned = normalizeSearchQuery(query);
    const problem = searchQueryError(cleaned);
    if (problem) {
      setError(problem);
      inputRef.current?.focus();
      return;
    }
    setQuery(cleaned);
    stashPendingSearch(cleaned);
    onGuestSearch?.(cleaned);
    requireAuth(() => navigateTo("properties"), "properties");
  };

  return (
    <header id="home" className="hm-hero">
      <div className="hm-hero__bg" aria-hidden="true">
        <HeroPicture priority />
        <div className="hm-hero__overlay" />
      </div>

      <div className="hm-container">
        <div className="hm-hero__inner">
          <ul className="hm-values hm-slide-up" aria-label="HOMLYO values">
            {HOMLYO_VALUES.map(({ key, label, Icon }) => (
              <li className="hm-value" key={key}>
                <Icon width={20} height={20} aria-hidden="true" /> {label}
              </li>
            ))}
          </ul>

          <h1 className="hm-slide-up hm-delay-1">
            Discover, Verify and Secure Property with Confidence
          </h1>

          <p className="hm-hero__lead hm-slide-up hm-delay-2">
            HOMLYO brings trusted property search, expert legal document
            verification and 24/7 property protection together in one
            platform — backed by transparent, secure payments.
          </p>

          <form
            className={`hm-hero__search hm-slide-up hm-delay-2${error ? " has-error" : ""}`}
            onSubmit={onSearch}
            role="search"
            aria-label="Property Finder"
            noValidate
          >
            <label htmlFor="hm-hero-search" className="hm-visually-hidden">
              Search properties by city, area or keyword
            </label>
            <input
              ref={inputRef}
              id="hm-hero-search"
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (error) setError("");
              }}
              placeholder="Search by city, area or keyword…"
              autoComplete="off"
              enterKeyHint="search"
              maxLength={SEARCH_MAX_LENGTH}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "hm-hero-search-error" : undefined}
            />
            <button type="submit" className="hm-btn">
              <IconSearch width={18} height={18} /> Search
            </button>
          </form>
          {error && (
            <p id="hm-hero-search-error" className="hm-hero__search-error" role="alert">
              {error}
            </p>
          )}

          <div className="hm-hero__ctas hm-slide-up hm-delay-3">
            <button
              type="button"
              className="hm-btn hm-btn--lg"
              onClick={() => navigateTo("register")}
            >
              Get Started Free <IconArrowRight width={18} height={18} />
            </button>
            <button
              type="button"
              className="hm-btn hm-btn--lg hm-btn--white"
              onClick={() => navigateTo("login")}
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
