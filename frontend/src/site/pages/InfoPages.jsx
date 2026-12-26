import { useEffect, useState } from "react";
import {
  BadgeCheck, Briefcase, CalendarDays, CheckCircle2, ClipboardCheck, FileText, Flag, Home, Lock,
  MessagesSquare, PhoneCall, Search, ShieldCheck, UserCheck,
} from "lucide-react";

import { useAuth } from "../../auth/AuthContext";
import { getCallbacks, requestCallback } from "../../api/platformApi";
import { asList } from "../../utils/format";
import SiteLayout, { PageHero } from "../SiteLayout";
import useGate from "../useGate";
import Visual from "../media/Visual";
import CallHomlyo from "../../components/common/CallHomlyo";
import { HOMLYO_PHONE } from "../../constants/contact";
import WhatsAppButton from "../../components/common/WhatsAppButton";
import { HOMLYO_WHATSAPP, SUPPORT_WHATSAPP_MESSAGE } from "../../utils/whatsappLink";
import "./pages.css";
import { displayLabel } from "../../utils/displayLabel";

// ---------------------------------------------------------------- Verify
export function VerifyPage({ navigateTo }) {
  const [requireAuth, modal] = useGate(navigateTo);
  return (
    <SiteLayout navigateTo={navigateTo} active="verify">
      <PageHero
        tone="verify"
        eyebrow="Verify"
        title="Independent checks you can see"
        lede="Property Verification is an optional legal review of a listing’s documents. Verified professional profiles confirm an agent’s or builder’s registration. Neither is automatic, and neither is implied by being listed."
        crumbs={[{ label: "Home", to: "home" }, { label: "Verify" }]}
        navigateTo={navigateTo}
      >
        <div className="pg-ctas">
          <button type="button" className="st-btn st-btn--neem" onClick={() => requireAuth(() => navigateTo("verification"), "verification")}>
            <BadgeCheck size={17} aria-hidden="true" /> Verify my listing
          </button>
          <button type="button" className="st-btn st-btn--ghost" onClick={() => requireAuth(() => navigateTo("professional"), "professional")}>
            <Briefcase size={17} aria-hidden="true" /> Agent / builder profile
          </button>
        </div>
      </PageHero>

      <section className="st-section" aria-labelledby="vf-who">
        <div className="st-wrap">
          <div className="st-sechead">
            <div>
              <p className="st-eyebrow" style={{ color: "var(--hm-verify-text)" }}>Who it’s for</p>
              <h2 className="st-h2" id="vf-who">Verification helps owners and buyers</h2>
              <p className="st-muted">The owner asks for it and shares the documents; every buyer who views the listing sees the result.</p>
            </div>
          </div>
          <div className="st-grid st-grid--2 vf-who">
            <div className="st-card vf-who__card vf-who__card--owner">
              <span className="st-icon st-icon--verify"><Home size={20} aria-hidden="true" /></span>
              <h3 className="st-h3">For owners and sellers</h3>
              <ul className="vf-who__list">
                <li><CheckCircle2 size={15} aria-hidden="true" /><span>Prove your listing is genuine with the <strong>Legally verified</strong> badge.</span></li>
                <li><CheckCircle2 size={15} aria-hidden="true" /><span>Answer buyers’ first question (“are the papers in order?”) before they ask.</span></li>
                <li><CheckCircle2 size={15} aria-hidden="true" /><span>Find gaps in your paperwork early, with a reviewer note on what to fix.</span></li>
                <li><CheckCircle2 size={15} aria-hidden="true" /><span>Bought a home? Add it to your account and verify it as its new owner.</span></li>
              </ul>
              <button type="button" className="st-btn st-btn--neem st-btn--sm" onClick={() => requireAuth(() => navigateTo("verification"), "verification")}>
                <BadgeCheck size={15} aria-hidden="true" /> Verify my property
              </button>
            </div>
            <div className="st-card vf-who__card vf-who__card--buyer">
              <span className="st-icon"><Search size={20} aria-hidden="true" /></span>
              <h3 className="st-h3">For buyers and tenants</h3>
              <ul className="vf-who__list">
                <li><CheckCircle2 size={15} aria-hidden="true" /><span>Look for <strong>Legally verified</strong> on cards and property pages: the ownership and address documents were reviewed by HOMLYO’s legal team.</span></li>
                <li><CheckCircle2 size={15} aria-hidden="true" /><span>Your own documents are never needed: buyers don’t upload anything to see the result.</span></li>
                <li><CheckCircle2 size={15} aria-hidden="true" /><span>Listing not verified yet? Ask the owner, in your message, to request verification.</span></li>
                <li><CheckCircle2 size={15} aria-hidden="true" /><span>The badge reduces risk but isn’t a title guarantee: still take your own legal advice before paying.</span></li>
              </ul>
              <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={() => navigateTo("search")}>
                <Search size={15} aria-hidden="true" /> Browse properties
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="st-section">
        <div className="st-wrap pg-split">
          <div>
            <p className="st-eyebrow" style={{ color: "var(--hm-verify-text)" }}>Property Verification</p>
            <h2 className="st-h2">How it works</h2>
            <ol className="pg-steps">
              <li><strong>The owner opts in.</strong> From My properties, the owner uploads an ownership document (sale deed, title) and an address proof (tax receipt, utility bill), and requests verification. Identity proof is optional; only the last four Aadhaar digits are ever accepted.</li>
              <li><strong>Documents received.</strong> HOMLYO confirms the required documents are present.</li>
              <li><strong>Legal review.</strong> HOMLYO’s legal team checks the documents for consistency and completeness. Members with a Verification membership are reviewed first.</li>
              <li><strong>Correction, if needed.</strong> If something is missing or unclear, the owner sees exactly what and why, uploads a correction and resubmits.</li>
              <li><strong>Decision.</strong> On approval the listing shows <span className="st-pill st-pill--verify"><BadgeCheck size={12} /> Legally verified</span>. If it can’t be approved, the reason is shown to the owner.</li>
            </ol>
            <p className="st-note">
              The listing stays live throughout. Verification reviews the documents provided to HOMLYO; it is
              not a title guarantee or title insurance, and buyers should still take their own legal advice.
            </p>
          </div>
          <div className="pg-stack">
            <Visual category="documents" seed={2} className="pg-art" alt="Someone signing property paperwork" />
            <div className="st-card">
              <h3 className="st-h3"><Lock size={16} aria-hidden="true" /> Your documents stay private</h3>
              <p className="st-muted">Verification documents are never public. Only the owner and HOMLYO’s legal reviewers can open them, through a signed-in download.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="st-section st-section--sand">
        <div className="st-wrap st-grid st-grid--3">
          <div className="st-card">
            <span className="st-icon st-icon--verify"><UserCheck size={20} /></span>
            <h3 className="st-h3">Verified agents & builders</h3>
            <p className="st-muted">Agents and builders apply with their RERA registration and company documents. HOMLYO admins review them; only approved profiles show “Verified agent” or “Verified builder” on their listings.</p>
            <button type="button" className="st-link" onClick={() => requireAuth(() => navigateTo("professional"), "professional")}>Apply for a profile →</button>
          </div>
          <div className="st-card">
            <span className="st-icon st-icon--verify"><ClipboardCheck size={20} /></span>
            <h3 className="st-h3">Track every step</h3>
            <p className="st-muted">Owners see the current step, each document’s status and any reviewer note in Property Verification, with notifications when anything changes.</p>
            <button type="button" className="st-link" onClick={() => requireAuth(() => navigateTo("verification"), "verification")}>Open my verifications →</button>
          </div>
          <div className="st-card">
            <span className="st-icon st-icon--verify"><Flag size={20} /></span>
            <h3 className="st-h3">Report a suspicious listing</h3>
            <p className="st-muted">Every listing page has “Report this listing”. Admins review each report and tell you the outcome; the lister never learns who reported them.</p>
            <button type="button" className="st-link" onClick={() => navigateTo("guides/safety")}>Warning signs to look for →</button>
          </div>
        </div>
      </section>
      {modal}
    </SiteLayout>
  );
}

// ---------------------------------------------------------------- Secure
export function SecurePage({ navigateTo }) {
  const [requireAuth, modal] = useGate(navigateTo);
  return (
    <SiteLayout navigateTo={navigateTo} active="secure">
      <PageHero
        tone="secure"
        eyebrow="Secure"
        title="Protection for the property you own"
        lede="Choose a protection plan for a property in your account. HOMLYO’s security team assesses it, schedules inspections and shares visit reports in your dashboard."
        crumbs={[{ label: "Home", to: "home" }, { label: "Secure" }]}
        navigateTo={navigateTo}
      >
        <div className="pg-ctas">
          <button type="button" className="st-btn st-btn--brass" onClick={() => requireAuth(() => navigateTo("security-plans"), "security-plans")}>
            <ShieldCheck size={17} aria-hidden="true" /> Compare protection plans
          </button>
          <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("support")}>
            <PhoneCall size={17} aria-hidden="true" /> Ask for a callback
          </button>
        </div>
      </PageHero>
      <section className="st-section">
        <div className="st-wrap pg-split">
          <div>
            <h2 className="st-h2">From plan to inspection</h2>
            <ol className="pg-steps">
              <li><strong>Add the property</strong> to your account (it can be listed or private to you).</li>
              <li><strong>Compare plans</strong> side by side and choose one. Plan details and prices are shown after you sign in.</li>
              <li><strong>Assessment.</strong> The security team reviews the property and confirms the arrangement.</li>
              <li><strong>Inspections.</strong> Scheduled visits appear in Inspections with their date and time; reports and photos are added after each visit.</li>
              <li><strong>Protection active.</strong> While a plan is active the property shows “Protection active” to you.</li>
            </ol>
          </div>
          <div className="pg-stack">
            <Visual category="keys" seed={1} className="pg-art" alt="A key in a front-door lock" />
            <div className="st-card">
              <h3 className="st-h3">Payments & receipts</h3>
              <p className="st-muted">Orders, payments and receipts are listed in your account. If online payment is unavailable at the moment, the order page says so clearly and nothing is charged.</p>
              <button type="button" className="st-link" onClick={() => requireAuth(() => navigateTo("payments"), "payments")}>My payments →</button>
            </div>
          </div>
        </div>
      </section>
      {modal}
    </SiteLayout>
  );
}

// ---------------------------------------------------------------- Support
const TOPICS = [
  ["buying", "Buying a property"], ["selling", "Selling or listing a property"], ["renting", "Renting or leasing"],
  ["verification", "Property Verification"], ["protection", "Property Protection plans"], ["account", "My account"],
  ["other", "Something else"],
];
const SLOTS = [["morning", "Morning (9 am – 12 pm)"], ["afternoon", "Afternoon (12 – 4 pm)"], ["evening", "Evening (4 – 7 pm)"]];
const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
};

export function SupportPage({ navigateTo }) {
  const { isAuthenticated, user } = useAuth();
  const [requireAuth, modal] = useGate(navigateTo);
  const [form, setForm] = useState({ topic: "buying", phone: "", preferred_date: tomorrow(), preferred_slot: "morning", note: "" });
  const [state, setState] = useState({ busy: false, error: "", done: null });
  const [mine, setMine] = useState([]);

  useEffect(() => {
    if (!isAuthenticated) return;
    setForm((f) => (f.phone ? f : { ...f, phone: user?.mobile || user?.phone || "" }));
    getCallbacks().then((d) => setMine(asList(d))).catch(() => {});
  }, [isAuthenticated, user]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      requireAuth(null, "support");
      return;
    }
    setState({ busy: true, error: "", done: null });
    try {
      const cb = await requestCallback(form);
      setState({ busy: false, error: "", done: cb });
      setMine((m) => [cb, ...m]);
    } catch (err) {
      const fields = err?.data?.errors || err?.data || {};
      const first = typeof fields === "object" ? Object.values(fields).flat()[0] : "";
      setState({ busy: false, error: (typeof first === "string" && first) || err?.message || "Couldn’t send your request.", done: null });
    }
  };
  const max = new Date();
  max.setDate(max.getDate() + 30);

  return (
    <SiteLayout navigateTo={navigateTo}>
      <PageHero
        eyebrow="Help"
        title="Talk to HOMLYO"
        lede="Chat with the team, ask for a callback at a time that suits you, or send a message. Signed-in requests are tracked in your account."
        crumbs={[{ label: "Home", to: "home" }, { label: "Support" }]}
        navigateTo={navigateTo}
      />
      <section className="st-section">
        <div className="st-wrap pg-split">
          <div className="st-card">
            <h2 className="st-h3"><PhoneCall size={18} aria-hidden="true" /> Request a callback</h2>
            <p className="st-muted st-small">A member of the HOMLYO team calls the number you give, in the slot you choose. We use it only for this call.</p>
            {state.done ? (
              <div className="pg-success" role="status">
                <CheckCircle2 size={22} aria-hidden="true" />
                <div>
                  <strong>Request received</strong>
                  <p>We’ll call {state.done.phone} on {state.done.preferred_date} ({state.done.slot_display}). You’ll get a notification when it’s scheduled.</p>
                  <button type="button" className="st-link" onClick={() => setState({ busy: false, error: "", done: null })}>Make another request</button>
                </div>
              </div>
            ) : (
              <form className="st-form" onSubmit={submit} noValidate>
                <div className="st-field">
                  <label htmlFor="cb-topic">What is it about?</label>
                  <select id="cb-topic" className="st-select" value={form.topic} onChange={set("topic")}>
                    {TOPICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </div>
                <div className="st-field">
                  <label htmlFor="cb-phone">Phone number</label>
                  <input id="cb-phone" className="st-input" type="tel" inputMode="tel" autoComplete="tel" required
                    value={form.phone} onChange={set("phone")} placeholder="+91 98xxxxxxxx" />
                </div>
                <div className="st-form-row">
                  <div className="st-field">
                    <label htmlFor="cb-date">Day</label>
                    <input id="cb-date" className="st-input" type="date" min={new Date().toISOString().slice(0, 10)}
                      max={max.toISOString().slice(0, 10)} value={form.preferred_date} onChange={set("preferred_date")} />
                  </div>
                  <div className="st-field">
                    <label htmlFor="cb-slot">Time</label>
                    <select id="cb-slot" className="st-select" value={form.preferred_slot} onChange={set("preferred_slot")}>
                      {SLOTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </div>
                </div>
                <div className="st-field">
                  <label htmlFor="cb-note">Anything we should know? (optional)</label>
                  <textarea id="cb-note" className="st-textarea" maxLength={500} value={form.note} onChange={set("note")} />
                </div>
                {state.error && <p className="st-error" role="alert">{state.error}</p>}
                <button type="submit" className="st-btn st-btn--violet" disabled={state.busy}>
                  {state.busy ? "Sending…" : isAuthenticated ? "Request callback" : "Sign in to request a callback"}
                </button>
              </form>
            )}
          </div>
          <div className="pg-stack">
            <div className="st-card pg-callus">
              <h2 className="st-h3"><PhoneCall size={18} aria-hidden="true" /> Call HOMLYO</h2>
              <p className="st-muted">Speak to the HOMLYO team about buying, selling, renting, verification or protection.</p>
              <p className="pg-callus__line">
                <CallHomlyo className="pg-callus__link" label="Phone" />
              </p>
              <p className="st-muted st-small">Tap the number to call from your phone, or dial {HOMLYO_PHONE.local} from India.</p>
              <p className="pg-callus__line">
                <WhatsAppButton
                  phone={`+${HOMLYO_WHATSAPP.number}`}
                  message={SUPPORT_WHATSAPP_MESSAGE}
                  label={`WhatsApp ${HOMLYO_WHATSAPP.display}`}
                />
              </p>
              <p className="st-muted st-small">WhatsApp opens with a draft message. Review it and press Send to reach the HOMLYO team.</p>
            </div>
            <div className="st-card">
              <h2 className="st-h3"><MessagesSquare size={18} aria-hidden="true" /> Live chat</h2>
              <p className="st-muted">Message the HOMLYO team from your account. Replies appear in Messages and you’re notified.</p>
              <button type="button" className="st-btn st-btn--ink" onClick={() => requireAuth(() => navigateTo("messages"), "messages")}>Open messages</button>
            </div>
            {isAuthenticated && mine.length > 0 && (
              <div className="st-card">
                <h2 className="st-h3"><CalendarDays size={18} aria-hidden="true" /> Your callback requests</h2>
                <ul className="pg-mini">
                  {mine.slice(0, 5).map((c) => (
                    <li key={c.id}><span>{displayLabel(c.topic_display)} · {c.preferred_date} · {c.slot_display}</span><span className="st-pill">{displayLabel(c.status_display)}</span></li>
                  ))}
                </ul>
                <button type="button" className="st-link" onClick={() => navigateTo("callbacks")}>Manage requests →</button>
              </div>
            )}
            <div className="st-card st-card--flat">
              <h2 className="st-h3"><FileText size={18} aria-hidden="true" /> Before you ask</h2>
              <p className="st-muted">Many questions are answered in the guides.</p>
              <button type="button" className="st-link" onClick={() => navigateTo("guides")}>Browse guides →</button>
            </div>
          </div>
        </div>
      </section>
      {modal}
    </SiteLayout>
  );
}

// ---------------------------------------------------------------- Not found
// Any URL the app doesn't know. Says so plainly (instead of quietly opening
// the homepage) and offers the likely next steps.
export function NotFoundPage({ navigateTo }) {
  const path = typeof window !== "undefined" ? window.location.pathname : "";
  return (
    <SiteLayout navigateTo={navigateTo}>
      <section className="st-section">
        <div className="st-wrap pg-notfound">
          <p className="st-eyebrow">Page not found</p>
          <h1 className="st-h2">We couldn’t find that page</h1>
          <p className="st-muted">
            The link may be old or mistyped
            {path && path !== "/" ? <> (<span className="pg-notfound__path">{path}</span>)</> : null}.
            Try one of these instead.
          </p>
          <div className="pg-ctas">
            <button type="button" className="st-btn st-btn--ink" onClick={() => navigateTo("home")}>
              <Home size={17} aria-hidden="true" /> Go to the homepage
            </button>
            <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("search")}>
              <Search size={17} aria-hidden="true" /> Search properties
            </button>
            <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("support")}>
              <PhoneCall size={17} aria-hidden="true" /> Get help
            </button>
          </div>
          <p className="st-muted st-small">
            Need to talk to someone? <CallHomlyo label="Call HOMLYO" />
          </p>
        </div>
      </section>
    </SiteLayout>
  );
}
