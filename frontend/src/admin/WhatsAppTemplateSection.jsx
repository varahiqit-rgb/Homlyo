import { useId, useState } from "react";

import WhatsAppButton from "../components/common/WhatsAppButton";
import {
  FOLLOWUP_TEMPLATE_KEYS,
  HOMLYO_WHATSAPP,
  WHATSAPP_FOLLOWUP_TEMPLATES,
  buildFollowupMessage,
  detectLeftoverStep,
  formatWhatsAppNumber,
  normalizeWhatsAppNumber,
} from "../utils/whatsapp";
import { Alert, KeyValues } from "./components";

export const WHATSAPP_WEB_NOTICE =
  "WhatsApp Web opens using the browser's logged-in WhatsApp account. The administrator must review and manually send the message. Automatic background sending requires Meta Cloud API credentials.";

/**
 * Admin drawer section: a suggested follow-up message for the customer's
 * leftover step, editable, opened in WhatsApp Web through a wa.me link.
 * Nothing is sent from here. Give it `key={suggestedKey}` so a changed
 * suggestion (after a reload) starts a fresh draft.
 *
 * Props: name, phone, phoneCountry, suggestedKey, propertyTitle, city, reason.
 */
export default function WhatsAppTemplateSection({
  name,
  phone,
  phoneCountry,
  suggestedKey = "agent_followup",
  propertyTitle,
  city,
  reason,
}) {
  const uid = useId();
  const initialKey = WHATSAPP_FOLLOWUP_TEMPLATES[suggestedKey] ? suggestedKey : "agent_followup";
  const details = { name, propertyTitle, city, reason };
  const [templateKey, setTemplateKey] = useState(initialKey);
  const [message, setMessage] = useState(() => buildFollowupMessage(initialKey, details));

  const digits = normalizeWhatsAppNumber(phone, phoneCountry || undefined);
  const recipient = digits ? formatWhatsAppNumber(`+${digits}`) : "";
  const template = WHATSAPP_FOLLOWUP_TEMPLATES[templateKey];
  const suggested = WHATSAPP_FOLLOWUP_TEMPLATES[initialKey];

  const chooseTemplate = (key) => {
    setTemplateKey(key);
    setMessage(buildFollowupMessage(key, details));
  };

  return (
    <section aria-labelledby={`${uid}-title`}>
      <h3 className="adm-section-title" id={`${uid}-title`}>WhatsApp follow-up</h3>
      <p className="adm-note" style={{ marginTop: 0 }}>
        Suggested: <strong>{suggested.label}</strong>. {suggested.description}
      </p>

      <label className="hm-label" htmlFor={`${uid}-template`}>Template</label>
      <select
        id={`${uid}-template`}
        className="hm-select"
        value={templateKey}
        onChange={(e) => chooseTemplate(e.target.value)}
      >
        {FOLLOWUP_TEMPLATE_KEYS.map((key) => (
          <option key={key} value={key}>
            {WHATSAPP_FOLLOWUP_TEMPLATES[key].label}
            {key === initialKey ? " (suggested)" : ""}
          </option>
        ))}
      </select>

      <label className="hm-label" htmlFor={`${uid}-message`} style={{ marginTop: 10 }}>
        Message preview (editable)
      </label>
      <textarea
        id={`${uid}-message`}
        className="hm-input"
        rows={10}
        maxLength={2000}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <div className="adm-actions" style={{ marginTop: 6 }}>
        <button
          type="button"
          className="hm-btn hm-btn--ghost hm-btn--sm"
          onClick={() => setMessage(buildFollowupMessage(templateKey, details))}
        >
          Reset to the “{template.label}” template
        </button>
      </div>

      <KeyValues
        items={[
          ["From", `HOMLYO WhatsApp ${HOMLYO_WHATSAPP.display}`],
          ["To", recipient ? <span key="to" className="adm-mono">{recipient}</span> : "No valid number on file"],
        ]}
      />

      {digits ? (
        <div className="adm-actions" style={{ marginTop: 10 }}>
          <WhatsAppButton
            phone={`+${digits}`}
            message={message}
            className="hm-btn hm-btn--success"
            label="Open in WhatsApp Web"
            ariaLabel={`Open a WhatsApp Web chat with ${recipient} (new tab)`}
            disabled={!message.trim()}
          />
        </div>
      ) : (
        <Alert tone="warning">
          No valid international mobile number is on file for this customer, so a WhatsApp chat cannot be
          opened. Contact them by e-mail instead, or ask them to add their mobile number to their profile.
        </Alert>
      )}
      <p className="adm-note">{WHATSAPP_WEB_NOTICE}</p>
    </section>
  );
}

/** Follow-up for an admin user record (GET /api/admin/users/{id}/). */
export function UserWhatsAppFollowup({ user }) {
  const latest = user.recent_properties?.[0];
  const suggested = detectLeftoverStep({ user, property: latest });
  return (
    <WhatsAppTemplateSection
      key={`${user.id}-${suggested}`}
      name={user.name}
      phone={user.mobile}
      phoneCountry={user.phone_country}
      suggestedKey={suggested}
      propertyTitle={latest?.title}
      city={latest?.city}
    />
  );
}

/** Follow-up for an admin property record (GET /api/admin/properties/{id}/). */
export function PropertyWhatsAppFollowup({ property }) {
  const owner = property.owner;
  if (!owner) return null;
  const suggested = detectLeftoverStep({ user: owner, property, documents: property.documents });
  return (
    <WhatsAppTemplateSection
      key={`${property.id}-${suggested}`}
      name={owner.name}
      phone={owner.mobile}
      phoneCountry={owner.phone_country}
      suggestedKey={suggested}
      propertyTitle={property.title}
      city={property.city}
      reason={property.rejection_reason}
    />
  );
}
