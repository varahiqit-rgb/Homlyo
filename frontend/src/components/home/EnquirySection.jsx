import { useState } from "react";
import { submitEnquiry } from "../../api/contactApi";
import { useScrollReveal } from "../../hooks/useScrollReveal";
import { IconPhone, IconMail, IconCheckCircle } from "./icons";

const PROPERTY_TYPES = [
  { value: "property_security", label: "Property Protection Plan" },
  { value: "legal_verification", label: "Property Verification" },
  { value: "residential", label: "Residential House / Apartment" },
  { value: "commercial", label: "Commercial Space" },
  { value: "land", label: "Land / Plot" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9]{10}$/;

/**
 * Enquiry form — converted from the reference (2-column layout, validated
 * fields, spinner on submit, success alert that auto-hides).
 * Unlike the reference it POSTs to a REAL, rate-limited, server-validated
 * endpoint (`/api/dashboard/enquiries/`) which stores the enquiry and
 * emails the support inbox via the centralised email system.
 */
export default function EnquirySection() {
  const ref = useScrollReveal();

  const [form, setForm] = useState({
    full_name: "",
    phone: "",
    email: "",
    interest: "",
    message: "",
  });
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
    if (!PHONE_RE.test(form.phone.trim()))
      next.phone = "Enter a valid 10-digit phone number.";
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
        phone: form.phone.trim(),
        email: form.email.trim(),
        interest: form.interest,
        message: form.message.trim(),
      });
      setStatus("sent");
      setForm({ full_name: "", phone: "", email: "", interest: "", message: "" });
      setTimeout(() => setStatus("idle"), 6000);
    } catch (err) {
      setStatus("error");
      setServerError(
        err?.message || "We couldn't send your enquiry. Please try again."
      );
    }
  };

  return (
    <section id="enquiry" className="hm-section hm-enquiry" ref={ref}>
      <div className="hm-container">
        <div className="hm-enquiry__grid">
          <div className="hm-enquiry__intro hm-reveal">
            <span className="hm-eyebrow">Get in touch</span>
            <h2>Let&apos;s secure your next property</h2>
            <p>
              Share a few details and our property-security and legal
              verification experts will get back to you shortly.
            </p>

            <div className="hm-contact-row">
              <span className="hm-contact-row__icon">
                <IconPhone width={18} height={18} />
              </span>
              <div>
                <strong>Call us anytime</strong>
                <span>+91 98765 43210</span>
              </div>
            </div>
            <div className="hm-contact-row">
              <span className="hm-contact-row__icon">
                <IconMail width={18} height={18} />
              </span>
              <div>
                <strong>Email support</strong>
                <span>support@homlyo.local</span>
              </div>
            </div>
          </div>

          <div className="hm-card hm-form-card hm-reveal hm-reveal-2">
            <form className="hm-form-grid" onSubmit={onSubmit} noValidate>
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
                <label className="hm-label" htmlFor="enq-phone">
                  Phone number <span aria-hidden="true">*</span>
                </label>
                <input
                  id="enq-phone"
                  className="hm-input"
                  type="tel"
                  inputMode="numeric"
                  value={form.phone}
                  onChange={update("phone")}
                  aria-invalid={Boolean(errors.phone)}
                  aria-describedby={errors.phone ? "enq-phone-err" : undefined}
                  autoComplete="tel"
                  placeholder="10-digit number"
                  required
                />
                {errors.phone && (
                  <span className="hm-error-text" id="enq-phone-err">
                    {errors.phone}
                  </span>
                )}
              </div>

              <div className="hm-field hm-col-2">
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
