import {
  ArrowRight, BadgeCheck, Ban, Briefcase, CircleCheck, ClipboardCheck, CircleX, FileCheck2, FileSearch, FileText,
  FileUp, Info, Landmark, Lock, MapPin, ReceiptText, Scale, Send, UserRound,
} from "lucide-react";

import useGate from "../useGate";
import { DOC_UPLOAD_RULES } from "../../utils/verificationStatus";
import "./verification-showcase.css";

/*
 * Home page - Property Verification feature section.
 *
 * Every statement here describes what the product actually does today:
 *   - verification is optional and requested by the owner;
 *   - HOMLYO's legal team (people, not an automated integration) reviews the
 *     documents the owner uploads;
 *   - the request moves through the same states the owner's dashboard shows
 *     (utils/verificationStatus): uploaded -> requested -> documents received
 *     -> legal review -> approved / not approved;
 *   - the "Legally verified" badge appears only after approval.
 * Nothing here claims government-record, land-title or RERA lookups, and
 * nothing suggests that every listing is verified.
 */

const WHY = [
  {
    Icon: BadgeCheck,
    title: "Buyers can see what was checked",
    text: "The “Legally verified” badge appears only after HOMLYO’s legal team approves the documents.",
  },
  {
    Icon: FileSearch,
    title: "Owners find gaps early",
    text: "If a document is missing or unclear, the reviewer says what to correct, and you upload it again.",
  },
  {
    Icon: Lock,
    title: "Documents stay private",
    text: "Only you and the legal team can open them. They are never shown on the listing.",
  },
];

// The journey, in the same words the owner's dashboard uses.
const JOURNEY = [
  { Icon: FileUp, who: "You", title: "Documents uploaded", text: "Ownership and address proof, added to your listing." },
  { Icon: Send, who: "You", title: "Verification requested", text: "You confirm the request. Your listing stays live." },
  { Icon: FileCheck2, who: "Legal team", title: "Documents received", text: "HOMLYO confirms the required documents are present." },
  { Icon: Scale, who: "Legal team", title: "Legal review in progress", text: "Each document is checked for consistency and completeness." },
];

const DOCS = [
  { Icon: Landmark, title: "Proof of ownership", note: "Sale deed, gift or partition deed, or allotment letter", required: true },
  { Icon: MapPin, title: "Property address proof", note: "Recent electricity or water bill, or a municipal document", required: true },
  { Icon: UserRound, title: "Owner identity proof", note: "PAN, passport or a masked Aadhaar (first 8 digits hidden)" },
  { Icon: ReceiptText, title: "Property tax receipt", note: "The most recent receipt" },
  { Icon: FileText, title: "Additional document", note: "Anything the legal team asks for" },
];

export default function VerificationShowcase({ navigateTo }) {
  const [requireAuth, gateModal] = useGate(navigateTo, {
    title: "Sign in to request verification",
    message: "Sign in or create a free HOMLYO account. You’ll go straight to Property Verification, where you can upload documents for your listing.",
  });
  const startVerification = () => requireAuth(() => navigateTo("verification"), "verification");

  return (
    <section className="st-section hvs" aria-labelledby="hvs-title">
      <div className="st-wrap">
        {/* ------------------------------------------------ feature panel */}
        <div className="hvs-panel">
          <div className="hvs-panel__intro">
            <p className="hvs-eyebrow">
              <BadgeCheck size={15} aria-hidden="true" /> Property Verification
              <span className="hvs-eyebrow__tag">Optional</span>
            </p>
            <h2 className="hvs-title" id="hvs-title">
              A legal review of the papers, <em>before anyone pays.</em>
            </h2>
            <p className="hvs-lede">
              Owners can ask HOMLYO’s legal team to review their property documents. Buyers see the result as a
              “Legally verified” badge, and only on listings that passed.
            </p>

            <ul className="hvs-why">
              {WHY.map(({ Icon, title, text }) => (
                <li key={title}>
                  <span className="hvs-why__icon" aria-hidden="true"><Icon size={18} /></span>
                  <span>
                    <strong>{title}</strong>
                    <span>{text}</span>
                  </span>
                </li>
              ))}
            </ul>

            <div className="hvs-ctas">
              <button type="button" className="st-btn hvs-btn-primary" onClick={startVerification}>
                <BadgeCheck size={17} aria-hidden="true" /> Request verification
              </button>
              <button type="button" className="st-btn hvs-btn-ghost" onClick={() => navigateTo("verify")}>
                How verification works <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Illustrated journey: the states a request moves through */}
          <figure className="hvs-track" aria-labelledby="hvs-track-cap">
            <figcaption className="hvs-track__head">
              <span id="hvs-track-cap">How a request moves</span>
              <small>Each state appears in your dashboard</small>
            </figcaption>
            <ol className="hvs-track__list">
              {JOURNEY.map(({ Icon, who, title, text }, i) => (
                <li key={title} className={`hvs-step hvs-step--${who === "You" ? "owner" : "legal"}`}>
                  <span className="hvs-step__dot" aria-hidden="true"><Icon size={16} /></span>
                  <span className="hvs-step__body">
                    <span className="hvs-step__row">
                      <strong><span className="hvs-visually-hidden">Step {i + 1}: </span>{title}</strong>
                      <span className="hvs-who">{who}</span>
                    </span>
                    <span className="hvs-step__text">{text}</span>
                  </span>
                </li>
              ))}
              <li className="hvs-step hvs-step--decision">
                <span className="hvs-step__dot" aria-hidden="true"><ClipboardCheck size={16} /></span>
                <span className="hvs-step__body">
                  <span className="hvs-step__row">
                    <strong><span className="hvs-visually-hidden">Step 5: </span>Decision</strong>
                    <span className="hvs-who">Legal team</span>
                  </span>
                  <span className="hvs-outcomes">
                    <span className="hvs-outcome hvs-outcome--ok">
                      <CircleCheck size={15} aria-hidden="true" />
                      <span><strong>Approved</strong> The listing shows “Legally verified”.</span>
                    </span>
                    <span className="hvs-outcome hvs-outcome--no">
                      <CircleX size={15} aria-hidden="true" />
                      <span><strong>Not approved</strong> You see the reason and can upload new documents.</span>
                    </span>
                  </span>
                </span>
              </li>
            </ol>
          </figure>
        </div>

        {/* ------------------------------------------------ detail cards */}
        <div className="hvs-cards">
          <article className="hvs-card" aria-labelledby="hvs-checks">
            <span className="hvs-card__icon" aria-hidden="true"><FileSearch size={20} /></span>
            <h3 className="hvs-card__title" id="hvs-checks">What HOMLYO reviews</h3>
            <ul className="hvs-checklist">
              <li>
                <CircleCheck size={16} aria-hidden="true" />
                <span><strong>Property documents.</strong> The legal team reviews the documents you upload for consistency and completeness.</span>
              </li>
              <li>
                <Briefcase size={16} aria-hidden="true" />
                <span><strong>Agent and builder profiles.</strong> Professionals can get a verified profile once their registration documents are checked.</span>
              </li>
            </ul>
            <div className="hvs-limits">
              <p className="hvs-limits__title"><Ban size={15} aria-hidden="true" /> What it isn’t</p>
              <p>
                It is not automatic and does not search government or land records. It is not a title guarantee,
                so take your own legal advice before paying. A listing without the badge has not been reviewed.
              </p>
            </div>
          </article>

          <article className="hvs-card" aria-labelledby="hvs-prepare">
            <span className="hvs-card__icon" aria-hidden="true"><FileText size={20} /></span>
            <h3 className="hvs-card__title" id="hvs-prepare">What to prepare</h3>
            <ul className="hvs-docs">
              {DOCS.map(({ Icon, title, note, required }) => (
                <li key={title}>
                  <span className="hvs-docs__icon" aria-hidden="true"><Icon size={16} /></span>
                  <span className="hvs-docs__body">
                    <span className="hvs-docs__row">
                      <strong>{title}</strong>
                      <span className={`hvs-tag${required ? " hvs-tag--req" : ""}`}>{required ? "Required" : "Optional"}</span>
                    </span>
                    <span className="hvs-docs__note">{note}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="hvs-rules"><Info size={14} aria-hidden="true" /> {DOC_UPLOAD_RULES}</p>
          </article>

          <article className="hvs-card hvs-card--request" aria-labelledby="hvs-request">
            <span className="hvs-card__icon" aria-hidden="true"><Send size={20} /></span>
            <h3 className="hvs-card__title" id="hvs-request">How to request it</h3>
            <ol className="hvs-howto">
              <li>
                <span className="hvs-howto__n" aria-hidden="true">1</span>
                <span><strong>List your property</strong> on HOMLYO, or pick one you’ve already listed.</span>
              </li>
              <li>
                <span className="hvs-howto__n" aria-hidden="true">2</span>
                <span><strong>Open Property Verification</strong> and upload the two required documents.</span>
              </li>
              <li>
                <span className="hvs-howto__n" aria-hidden="true">3</span>
                <span><strong>Request verification.</strong> Follow each state in your dashboard. We notify you when the review starts, if a correction is needed, and when there’s a decision.</span>
              </li>
            </ol>
            <div className="hvs-card__actions">
              <button type="button" className="st-btn st-btn--neem st-btn--block" onClick={startVerification}>
                Start verification <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="st-btn st-btn--ghost st-btn--block"
                onClick={() => requireAuth(() => navigateTo("add-property"), "add-property")}
              >
                List a property first
              </button>
            </div>
          </article>
        </div>
      </div>
      {gateModal}
    </section>
  );
}
