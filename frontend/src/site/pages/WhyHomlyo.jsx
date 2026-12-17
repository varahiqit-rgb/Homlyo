import {
  BadgeCheck, BellRing, Calculator, CalendarDays, Check, EyeOff, Flag, Lock, MessagesSquare, ShieldCheck,
  UserCheck, X,
} from "lucide-react";

import { FREE_LISTING_LIMIT } from "../../constants/serviceNames";
import SiteLayout, { PageHero } from "../SiteLayout";
import Visual from "../media/Visual";
import "./pages.css";
import "./why.css";

// Every statement here describes how the product works today. No figures,
// rankings or comparisons with named competitors.
const REASONS = [
  {
    icon: EyeOff, tone: "discover", title: "Your number stays yours", art: ["phone", 1],
    text: "Buyers and owners talk through HOMLYO enquiries and messages. Neither side’s phone number or e-mail is shown, so you decide when to share it.",
  },
  {
    icon: BadgeCheck, tone: "verify", title: "Badges that mean one thing", art: ["documents", 1],
    text: "“Legally verified” appears only after HOMLYO’s legal team approves the owner’s documents. A listing with no badge is simply not checked, and we say so.",
  },
  {
    icon: UserCheck, tone: "verify", title: "Agents and builders checked", art: ["documents", 3],
    text: "Professionals upload their RERA and company documents. An admin reviews them before the “Verified agent” or “Verified builder” badge appears.",
  },
  {
    icon: CalendarDays, tone: "discover", title: "Visits on your terms", art: ["phone", 2],
    text: "Request a site visit for a date and time of day. The owner confirms with an exact time or declines, and both of you are notified at each step.",
  },
  {
    icon: Flag, tone: "secure", title: "Something wrong? Report it", art: ["caution", 1],
    text: "Any signed-in member can report a suspicious listing. The team reviews every report and tells you the outcome; the lister never sees who reported.",
  },
  {
    icon: ShieldCheck, tone: "secure", title: "Care after you buy", art: ["keys", 1],
    text: "Protection plans with scheduled inspections and visit reports from HOMLYO’s security team, for properties you already own.",
  },
  {
    icon: Calculator, tone: "discover", title: "Numbers you can check", art: ["measure", 1],
    text: "Price per sq.ft, rental yield, area and stamp-duty calculators run in your browser. Nothing you type is stored or sent.",
  },
  {
    icon: BellRing, tone: "discover", title: "Alerts without the noise", art: ["phone", 3],
    text: "Save a search and switch alerts on. You get one notification per search when new listings match, never a stream of calls.",
  },
];

const PROMISES = [
  [true, `Listing is free for your first ${FREE_LISTING_LIMIT} properties`],
  [true, "Owners, agents and builders all list in the same marketplace"],
  [true, "Verification and protection are optional and clearly separate"],
  [false, "We don’t show your phone number on listings"],
  [false, "We don’t call a listing verified unless our legal team checked it"],
  [false, "We don’t publish ratings, reviews or figures we can’t back up"],
];

/** Homepage block: eight reasons plus the plain-language promises. */
export function WhySection({ navigateTo, compact = false }) {
  const reasons = compact ? REASONS.slice(0, 6) : REASONS;
  return (
    <section className="st-section wy" aria-labelledby="wy-title">
      <div className="st-wrap">
        <div className="st-sechead">
          <div>
            <p className="st-eyebrow">Why HOMLYO</p>
            <h2 className="st-h2" id="wy-title">Built for the moments that usually go wrong</h2>
            <p className="st-muted">Leaked phone numbers, “verified” labels nobody checked, and visits that never get confirmed. Here’s what HOMLYO does instead.</p>
          </div>
          {compact && (
            <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("why-homlyo")}>All reasons</button>
          )}
        </div>
        <div className="wy-grid">
          {reasons.map(({ icon: Icon, tone, title, text, art }) => (
            <article key={title} className={`wy-card wy-card--${tone}`}>
              {art && <Visual category={art[0]} seed={art[1]} className="wy-card__art" sizes="(max-width: 760px) 100vw, 25vw" />}
              <span className="wy-card__icon"><Icon size={20} aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
        <div className="wy-promise">
          <div>
            <p className="st-eyebrow">In plain words</p>
            <h3 className="wy-promise__title">What we do, and what we never do</h3>
          </div>
          {/* Do's and don'ts as two separate groups, each with its heading. */}
          <div className="wy-promise__cols">
            {[[true, "What we do", "wy-do"], [false, "What we never do", "wy-dont"]].map(([yes, heading, id]) => (
              <div key={id} className={`wy-promise__col ${yes ? "is-yes" : "is-no"}`}>
                <h4 className="wy-promise__head" id={id}>{heading}</h4>
                <ul aria-labelledby={id}>
                  {PROMISES.filter(([y]) => y === yes).map(([, text]) => (
                    <li key={text} className={yes ? "is-yes" : "is-no"}>
                      <span aria-hidden="true">{yes ? <Check size={15} /> : <X size={15} />}</span>
                      {text}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** /why-homlyo */
export default function WhyPage({ navigateTo }) {
  return (
    <SiteLayout navigateTo={navigateTo} active="why">
      <PageHero
        tone="discover"
        eyebrow="Why HOMLYO"
        title="A property platform that earns trust step by step"
        lede="Discover homes, ask for an independent document check, and protect what you own, without giving your number to everyone who asks."
        crumbs={[{ label: "Home", to: "home" }, { label: "Why HOMLYO" }]}
        navigateTo={navigateTo}
      >
        <div className="pg-ctas">
          <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("search")}>Start searching</button>
          <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("add-property")}>List a property</button>
        </div>
      </PageHero>
      <WhySection navigateTo={navigateTo} />
      <section className="st-section st-section--paper">
        <div className="st-wrap pg-split">
          <div>
            <p className="st-eyebrow">How it fits together</p>
            <h2 className="st-h2">Discover, Verify, Secure: separate on purpose</h2>
            <ol className="pg-steps">
              <li><strong>Discover.</strong> Every listing goes live as soon as it’s submitted. Search, compare, save and message without sharing contact details.</li>
              <li><strong>Verify.</strong> An owner can ask HOMLYO’s legal team to review the documents. Progress is tracked in five steps; the badge appears only on approval.</li>
              <li><strong>Secure.</strong> After you own a property, a protection plan adds scheduled inspections and visit reports.</li>
            </ol>
            <p className="st-muted">Because the three are separate, a badge never claims more than it should: a listing can be live without being verified, and verified without being protected.</p>
            <div className="pg-ctas">
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("verify")}>How verification works</button>
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("secure")}>Protection plans</button>
            </div>
          </div>
          <Visual category="exteriors" mood="dusk" seed={77} className="pg-art" alt="Homes at dusk" />
        </div>
      </section>
      <section className="st-section">
        <div className="st-wrap wy-cta">
          <div>
            <h2 className="st-h2"><Lock size={26} aria-hidden="true" /> Questions before you start?</h2>
            <p className="st-muted">Ask in live chat, or request a callback at a time that suits you.</p>
          </div>
          <div className="pg-ctas">
            <button type="button" className="st-btn st-btn--ink" onClick={() => navigateTo("support")}><MessagesSquare size={16} /> Support & callbacks</button>
            <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("guides")}>Read the guides</button>
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}
