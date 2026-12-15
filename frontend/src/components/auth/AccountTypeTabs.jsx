import { Briefcase, Home } from "lucide-react";

import { AGENT, MEMBER, rememberAuthRole } from "./authRole";

const OPTIONS = [
  { key: MEMBER, label: "Buyer / owner", note: "Search, list, verify", icon: Home },
  { key: AGENT, label: "Agent / builder", note: "Professional account", icon: Briefcase },
];

/** Segmented choice between a regular account and an agent / builder one. */
export default function AccountTypeTabs({ value, onChange, idPrefix = "au-role" }) {
  return (
    <div className="au-role" role="radiogroup" aria-label="Account type">
      <span className={`au-role__thumb${value === AGENT ? " is-right" : ""}`} aria-hidden="true" />
      {OPTIONS.map(({ key, label, note, icon: Icon }) => (
        <button
          key={key}
          id={`${idPrefix}-${key}`}
          type="button"
          role="radio"
          aria-checked={value === key}
          className={`au-role__opt${value === key ? " is-active" : ""}`}
          onClick={() => {
            rememberAuthRole(key);
            onChange(key);
          }}
        >
          <Icon size={17} aria-hidden="true" />
          <span>
            <strong>{label}</strong>
            <small>{note}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

/** What happens after an agent / builder creates an account. */
export function AgentSteps() {
  return (
    <ol className="au-agent-steps" aria-label="How agent and builder registration works">
      <li><strong>Create your account</strong> and confirm the code sent to your e-mail.</li>
      <li><strong>Complete your professional profile</strong>: agency or company name, RERA registration number, cities you work in.</li>
      <li><strong>Upload your RERA certificate.</strong> HOMLYO admins review it; once approved your listings show “Verified agent” or “Verified builder”.</li>
    </ol>
  );
}
