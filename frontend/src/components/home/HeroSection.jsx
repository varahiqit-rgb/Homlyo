import { useState } from "react";
import HeroPicture from "../common/HeroPicture";
import { IconArrowRight, IconSearch, IconShield } from "./icons";

/**
 * Hero — converted from the reference:
 *  full-bleed image + 135deg navy→blue overlay + centred headline,
 *  staggered `slide-up` entrance, pill search bar.
 *  Adapted copy for SecureMyProperty (property security + verification).
 *  The search + CTAs route into the real app (guests are sent to sign in).
 */
export default function HeroSection({ navigateTo }) {
  const [query, setQuery] = useState("");

  const onSearch = (e) => {
    e.preventDefault();
    // Property browsing requires a session; take guests through sign in.
    navigateTo("login");
  };

  return (
    <header id="home" className="hm-hero">
      <div className="hm-hero__bg" aria-hidden="true">
        <HeroPicture priority />
        <div className="hm-hero__overlay" />
      </div>

      <div className="hm-container">
        <div className="hm-hero__inner">
          <span className="hm-hero__badge hm-slide-up">
            <IconShield width={16} height={16} /> Secure. Verify. Discover.
          </span>

          <h1 className="hm-slide-up hm-delay-1">
            Protect &amp; Verify Your Property with Confidence
          </h1>

          <p className="hm-hero__lead hm-slide-up hm-delay-2">
            HOMLYO is your one-stop platform for 24/7 property security,
            expert legal document verification, and trusted real-estate
            listings — all backed by transparent, secure transactions.
          </p>

          <form
            className="hm-hero__search hm-slide-up hm-delay-2"
            onSubmit={onSearch}
            role="search"
          >
            <label htmlFor="hm-hero-search" className="hm-visually-hidden">
              Search properties by location or type
            </label>
            <input
              id="hm-hero-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by location, property type…"
              autoComplete="off"
            />
            <button type="submit" className="hm-btn">
              <IconSearch width={18} height={18} /> Search
            </button>
          </form>

          <div className="hm-hero__ctas hm-slide-up hm-delay-3">
            <button
              type="button"
              className="hm-btn hm-btn--lg"
              onClick={() => navigateTo("register")}
            >
              Get started free <IconArrowRight width={18} height={18} />
            </button>
            <button
              type="button"
              className="hm-btn hm-btn--lg hm-btn--white"
              onClick={() => navigateTo("login")}
            >
              Sign in
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
