import { useRef, useState } from "react";
import { FileCheck2, Search, ShieldCheck, House } from "lucide-react";

import HeroIllustration from "./HeroIllustration";
import { IconArrowRight } from "./icons";
import { HOMLYO_VALUES } from "./homeValues";
import {
  SEARCH_MAX_LENGTH,
  normalizeSearchQuery,
  searchQueryError,
  stashPendingSearch,
} from "../../utils/propertySearch";

/**
 * Hero (midnight band): Discover · Verify · Secure, headline, a factual
 * lead, the property search and the original illustration.
 *
 * Search behaviour is unchanged: the query is validated, kept, and handed
 * to the Properties page (which filters server-side with it). Browsing
 * listings needs a session today, so a guest goes through the shared
 * sign-in prompt first and lands on the results afterwards - see
 * utils/propertySearch.js. The copy says so; nothing here claims guest
 * browsing.
 *
 * The three trust cards are plain text: no counts are shown because no
 * public data source for them exists.
 */
const VALUE_CLASS = { discover: "is-discover", verify: "is-verify", secure: "is-secure" };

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
      <div className="hm-container hm-hero__grid">
        <div className="hm-hero__copy">
          <ul className="hm-vdot hm-vdot--on-dark hm-slide-up" aria-label="HOMLYO values">
            {HOMLYO_VALUES.map(({ key, label }) => (
              <li key={key} className={VALUE_CLASS[key]}>
                {" "}{label}{" "}
              </li>
            ))}
          </ul>

          <h1 className="hm-serif hm-slide-up hm-delay-1">
            Find a home you can <em>trust.</em>
          </h1>

          <p className="hm-hero__lead hm-slide-up hm-delay-2">
            Search property listings across India, have the ownership papers
            reviewed by HOMLYO&apos;s legal team, and arrange protection for a
            property you own: all in one place.
          </p>

          <form
            className={`hm-hero__search hm-slide-up hm-delay-2${error ? " has-error" : ""}`}
            onSubmit={onSearch}
            role="search"
            aria-label="Property Finder"
            noValidate
          >
            <label htmlFor="hm-hero-search" className="hm-hero__search-label">
              <small>Location or keyword</small>
              <span className="hm-visually-hidden">Search properties by city, area or keyword</span>
            </label>
            <div className="hm-hero__search-row">
              <input
                ref={inputRef}
                id="hm-hero-search"
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (error) setError("");
                }}
                placeholder="City, locality, PIN code or keyword"
                autoComplete="off"
                enterKeyHint="search"
                maxLength={SEARCH_MAX_LENGTH}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "hm-hero-search-error" : "hm-hero-search-note"}
              />
              <button type="submit" className="hm-btn">
                <Search size={18} aria-hidden="true" /> Search
              </button>
            </div>
          </form>
          {error ? (
            <p id="hm-hero-search-error" className="hm-hero__search-error" role="alert">
              {error}
            </p>
          ) : (
            <p id="hm-hero-search-note" className="hm-hero__note hm-slide-up hm-delay-3">
              A free account is needed to view listings; your search is kept
              while you sign in.
            </p>
          )}

          <div className="hm-hero__ctas hm-slide-up hm-delay-3">
            <button
              type="button"
              className="hm-btn hm-btn--lg"
              onClick={() => navigateTo("register")}
            >
              Create free account <IconArrowRight width={18} height={18} />
            </button>
            <button
              type="button"
              className="hm-btn hm-btn--lg hm-btn--on-dark"
              onClick={() => navigateTo("login")}
            >
              Sign in
            </button>
          </div>
        </div>

        <div className="hm-hero__art hm-slide-up hm-delay-2">
          <HeroIllustration className="hm-hero__img" />
          <div className="hm-trustcard hm-trustcard--1">
            <span className="hm-ic hm-ic--verify" aria-hidden="true"><FileCheck2 size={18} /></span>
            <span>
              <b>Legal verification</b>
              <small>Ownership papers reviewed by our legal team</small>
            </span>
          </div>
          <div className="hm-trustcard hm-trustcard--2">
            <span className="hm-ic hm-ic--discover" aria-hidden="true"><House size={18} /></span>
            <span>
              <b>Listings across India</b>
              <small>Prices shown in Indian rupees</small>
            </span>
          </div>
          <div className="hm-trustcard hm-trustcard--3">
            <span className="hm-ic hm-ic--secure" aria-hidden="true"><ShieldCheck size={18} /></span>
            <span>
              <b>Protection plans</b>
              <small>Basic, Standard and Premium</small>
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
