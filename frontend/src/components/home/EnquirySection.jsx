import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { submitEnquiry } from "../../api/contactApi";
import CallHomlyo from "../common/CallHomlyo";
import WhatsAppButton from "../common/WhatsAppButton";
import { HOMLYO_WHATSAPP, SUPPORT_WHATSAPP_MESSAGE } from "../../utils/whatsappLink";
import { useScrollReveal } from "../../hooks/useScrollReveal";
import { IconCheckCircle } from "./icons";
import FaqSection from "./FaqSection";

const PROPERTY_TYPES = [
  { value: "property_security", label: "Property Protection plan" },
  { value: "legal_verification", label: "Property Verification" },
  { value: "residential", label: "Residential house / apartment" },
  { value: "commercial", label: "Commercial space" },
  { value: "land", label: "Land / Plot" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The international phone input (same component and validation as
// registration) carries libphonenumber metadata - too heavy for the Home
// Page's first load, so it is fetched only as the form nears the screen.
const PhoneInput = lazy(() => import("../ui/PhoneInput/PhoneInput"));

const EMPTY_PHONE = { country: "IN", national: "", e164: "", valid: false };

/**
 * What goes in the `phone` field. The API keeps digits only (7-15, the
 * E.164 range). Indian numbers are sent exactly as before - the 10-digit
 * national number - so existing enquiries and the team's workflow are
 * unchanged; other countries are sent in full international form, which
 * the API stores as country code + number.
 */
const enquiryPhoneValue = ({ country, e164 }) =>
  country === "IN" ? e164.replace(/^\+91/, "") : e164;

function PhoneFieldPlaceholder() {
  return (
    <div className="hm-field">
      <label className="hm-label" htmlFor="enq-phone">
        Phone number <span aria-hidden="true">*</span>
      </label>
      <input id="enq-phone" className="hm-input" type="tel" disabled placeholder="Loading…" />
    </div>
  );
}

/**
 * FAQ + enquiry form (plus the official HOMLYO phone line, constants/contact.js).
 * The form, its validation and the API call are
 * unchanged. No e-mail address is shown: the placeholders
 * that were here were not real contact details.
 *
 * Enquiry form — converted from the reference (2-column layout, validated
 * fields, spinner on submit, success alert that auto-hides).
 * Unlike the reference it POSTs to a REAL, rate-limited, server-validated
 * endpoint (`/api/dashboard/enquiries/`) which stores the enquiry and
 * emails the support inbox via the centralised email system.
 */
export default function EnquirySection() {
  const ref = useScrollReveal();
  const formRef = useRef(null);

  const [form, setForm] = useState({
    full_name: "",
    email: "",
    interest: "",
    message: "",
  });
  const [phone, setPhone] = useState(EMPTY_PHONE);
  const [phoneReady, setPhoneReady] = useState(false);

  // Start loading the phone input once the form is within ~1 screen.
  useEffect(() => {
    if (phoneReady) return undefined;
    const node = formRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setPhoneReady(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setPhoneReady(true),
      { rootMargin: "800px 0px" }
    );
    io.observe(node);
    return () => io.disconnect();
  }, [phoneReady]);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | sending | sent | error
  const [serverError, setServerError] = useState("");

  const update = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const validate = () => {
    const next = {};
    if (form.full_name.trim().length < 2) next.full_name = "Please enter your full name.";
    // Same checks and wording as registration's phone field.
    if (!phone.national.trim()) next.phone = "Enter your phone number.";
    else if (!phone.valid) next.phone = "This number doesn't look right for the selected country.";
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim()))
      next.email = "Enter a valid email address.";
    if (!form.interest) next.interest = "Please select an option.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setServerError("");
    if (!validate()) return;

    setStatus("sending");
    try {
      await submitEnquiry({
        full_name: form.full_name.trim(),
        phone: enquiryPhoneValue(phone),
        email: form.email.trim(),
        interest: form.interest,
        message: form.message.trim(),
      });
      setStatus("sent");
      setForm({ full_name: "", email: "", interest: "", message: "" });
      setPhone((p) => ({ ...EMPTY_PHONE, country: p.country }));
      setTimeout(() => setStatus("idle"), 6000);
    } catch (err) {
      setStatus("error");
      setServerError(
        err?.message || "We couldn't send your enquiry. Please try again."
      );
    }
  };

  return (
    <section id="faq" className="hm-section hm-band--white hm-enquiry" ref={ref}>
      <div className="hm-container">
        <div className="hm-enquiry__grid">
          <div className="hm-reveal">
            <FaqSection />
          </div>

          <div id="enquiry" className="hm-form-card hm-reveal hm-reveal-2">
            <span className="hm-eyebrow">Contact</span>
            <h2 className="hm-serif hm-form-card__title">Talk to HOMLYO</h2>
            <p className="hm-form-card__lead">
              Send a question about verification, protection or a property.
              We reply using the contact details you give.
            </p>
            <p className="hm-form-card__call">
              Prefer to talk? <CallHomlyo label="Call us on" />{" "}
              or{" "}
              <WhatsAppButton
                phone={`+${HOMLYO_WHATSAPP.number}`}
                message={SUPPORT_WHATSAPP_MESSAGE}
                label="message us on WhatsApp"
              />
            </p>
            <form className="hm-form-grid" onSubmit={onSubmit} noValidate ref={formRef}>
              <div className="hm-field">
                <label className="hm-label" htmlFor="enq-name">
                  Full name <span aria-hidden="true">*</span>
                </label>
                <input
                  id="enq-name"
                  className="hm-input"
                  value={form.full_name}
                  onChange={update("full_name")}
                  aria-invalid={Boolean(errors.full_name)}
                  aria-describedby={errors.full_name ? "enq-name-err" : undefined}
                  autoComplete="name"
                  required
                />
                {errors.full_name && (
                  <span className="hm-error-text" id="enq-name-err">
                    {errors.full_name}
                  </span>
                )}
              </div>

              <div className="hm-field">
                <label className="hm-label" htmlFor="enq-email">
                  Email address
                </label>
                <input
                  id="enq-email"
                  className="hm-input"
                  type="email"
                  value={form.email}
                  onChange={update("email")}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? "enq-email-err" : undefined}
                  autoComplete="email"
                />
                {errors.email && (
                  <span className="hm-error-text" id="enq-email-err">
                    {errors.email}
                  </span>
                )}
              </div>

              <div className="hm-col-2">
                {phoneReady ? (
                  <Suspense fallback={<PhoneFieldPlaceholder />}>
                    <PhoneInput
                      id="enq-phone"
                      label={
                        <>
                          Phone number <span aria-hidden="true">*</span>
                        </>
                      }
                      country={phone.country}
                      value={phone.national}
                      onChange={(next) => {
                        setPhone(next);
                        setErrors((prev) => ({ ...prev, phone: undefined }));
                      }}
                      error={errors.phone}
                      placeholder={phone.country === "IN" ? "98765 43210" : "Phone number"}
                      hint="Pick your country code. We'll call you back on this number."
                      required
                    />
                  </Suspense>
                ) : (
                  <PhoneFieldPlaceholder />
                )}
              </div>

              <div className="hm-field hm-col-2">
                <label className="hm-label" htmlFor="enq-interest">
                  Interested in <span aria-hidden="true">*</span>
                </label>
                <select
                  id="enq-interest"
                  className="hm-select"
                  value={form.interest}
                  onChange={update("interest")}
                  aria-invalid={Boolean(errors.interest)}
                  aria-describedby={errors.interest ? "enq-interest-err" : undefined}
                  required
                >
                  <option value="" disabled>
                    Select an option
                  </option>
                  {PROPERTY_TYPES.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {errors.interest && (
                  <span className="hm-error-text" id="enq-interest-err">
                    {errors.interest}
                  </span>
                )}
              </div>

              <div className="hm-field hm-col-2">
                <label className="hm-label" htmlFor="enq-message">
                  Your message
                </label>
                <textarea
                  id="enq-message"
                  className="hm-textarea"
                  rows={4}
                  value={form.message}
                  onChange={update("message")}
                  placeholder="Tell us about your requirements…"
                />
              </div>

              <div className="hm-col-2">
                <button
                  type="submit"
                  className="hm-btn hm-btn--lg hm-btn--block"
                  disabled={status === "sending"}
                >
                  {status === "sending" ? (
                    <>
                      <span className="hm-spinner" /> Sending…
                    </>
                  ) : (
                    "Send enquiry"
                  )}
                </button>
              </div>

              {status === "sent" && (
                <div className="hm-col-2">
                  <div className="hm-alert hm-alert--success" role="status">
                    <IconCheckCircle width={18} height={18} />
                    <div>Thank you! Your enquiry has been submitted successfully.</div>
                  </div>
                </div>
              )}
              {status === "error" && (
                <div className="hm-col-2">
                  <div className="hm-alert hm-alert--error" role="alert">
                    <div>{serverError}</div>
                  </div>
                </div>
              )}
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
