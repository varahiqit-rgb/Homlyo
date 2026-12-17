import { useState } from "react";
import { Building2, Send } from "lucide-react";

import { MESSAGE_MAX_LENGTH, notifyChatChanged, startConversation } from "../../api/chatApi";
import { errorMessageFrom } from "../../utils/apiErrors";

const TOPICS = [
  "Buying or renting a property",
  "Listing my property",
  "Property verification",
  "Property protection",
  "My account",
  "Something else",
];

/**
 * Start a conversation with the support team (optionally about a listing),
 * or - `withLister` - with the person who listed `property`.
 */
export default function NewConversation({ property, withLister = false, onCreated, onCancel }) {
  const [subject, setSubject] = useState(property ? "" : TOPICS[0]);
  const [message, setMessage] = useState(withLister ? "Hi, is this property still available?" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (!message.trim()) {
      setError("Write a message first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const conv = await startConversation({
        message: message.trim(),
        subject: property ? undefined : subject,
        property: property?.id,
        ...(withLister && property ? { withLister: true } : {}),
      });
      notifyChatChanged();
      onCreated(conv);
    } catch (err) {
      setError(errorMessageFrom(err, "Couldn't start the conversation. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="nc" onSubmit={submit} noValidate>
      {property ? (
        <p className="nc__prop">
          <Building2 size={14} aria-hidden="true" /> {withLister ? "Message the lister of" : "About"}{" "}
          <strong>{property.title}</strong>
        </p>
      ) : (
        <>
          <label htmlFor="nc-topic">Topic</label>
          <select id="nc-topic" value={subject} onChange={(e) => setSubject(e.target.value)}>
            {TOPICS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </>
      )}
      <label htmlFor="nc-message">Your message</label>
      <textarea
        id="nc-message"
        rows={4}
        maxLength={MESSAGE_MAX_LENGTH}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder={property ? "What would you like to know about this property?" : "How can we help?"}
        aria-invalid={Boolean(error) || undefined}
      />
      <p className="nc__hint">
        {withLister
          ? "Your phone number and e-mail stay private: the lister sees only your name. You can also voice-call each other from this chat. Never pay a token amount before visiting and checking documents."
          : `${property ? "This goes to the HOMLYO support team, not the owner, agent or builder. To reach them, use “Live chat & voice call” on the listing. " : ""}The HOMLYO support team usually replies within working hours (Mon–Sat, 9:00–19:00 IST). Please don't share passwords or OTP codes.`}
      </p>
      {error && <p className="ct__error" role="alert">{error}</p>}
      <div className="nc__actions">
        {onCancel && (
          <button type="button" className="nc__cancel" onClick={onCancel}>Cancel</button>
        )}
        <button type="submit" className="ct__send" disabled={busy}>
          <Send size={15} aria-hidden="true" /> {busy ? "Sending…" : withLister ? "Send message" : "Start conversation"}
        </button>
      </div>
    </form>
  );
}
