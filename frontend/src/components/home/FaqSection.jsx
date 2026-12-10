import { ChevronDown } from "lucide-react";
import { FREE_LISTING_LIMIT } from "../../constants/serviceNames";

/**
 * Frequently asked questions. Every answer was checked against the code
 * (Phase 1 proposal §0.2). No payments question: the payments config
 * endpoint needs a session, so a guest page cannot know its state.
 */
export default function FaqSection() {
  const faqs = [
    {
      q: "Is posting a property free?",
      a: `Your first ${FREE_LISTING_LIMIT} listings are free. After that, a membership lets you post more.`,
    },
    {
      q: "Who can see my verification documents?",
      a: "Only you and HOMLYO's legal team. Documents are stored privately and are never shown on your listing.",
    },
    {
      q: "Will buyers see my phone number?",
      a: "No. Your phone number and e-mail are never shown on your listing. When a signed-in user contacts you, HOMLYO sends you a notification and an e-mail with their name and message; their contact details are not included.",
    },
    {
      q: "Which locations are covered?",
      a: "Property listings are for India, and prices are shown in Indian rupees. You can use HOMLYO from anywhere.",
    },
  ];

  return (
    <div className="hm-faq">
      <span className="hm-eyebrow">Questions</span>
      <h2 className="hm-serif">Frequently asked</h2>
      {faqs.map((f, i) => (
        <details key={f.q} open={i === 0}>
          <summary>
            {f.q}
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <p>{f.a}</p>
        </details>
      ))}
    </div>
  );
}
