import { useScrollReveal } from "../../hooks/useScrollReveal";

/**
 * The five steps of legal verification - the same step names the owner's
 * verification timeline uses (backend Property.verification_timeline:
 * step 4 reads "Additional information required" only when a correction
 * was requested, otherwise "Finalising legal review").
 */
const STEPS = [
  { title: "Verification requested", text: "The owner uploads the required documents." },
  { title: "Documents received", text: "The legal team confirms the upload." },
  { title: "Under review by the legal team", text: "Each document is checked." },
  {
    title: "Finalising legal review",
    text: "Shown as “Additional information required” if the legal team asks for a correction.",
  },
  { title: "Legal verification completed", text: "The legal team's decision. Verified listings carry the badge." },
];

export default function VerificationStepsSection() {
  const ref = useScrollReveal();
  return (
    <section id="verification" className="hm-section hm-band--white hm-vsteps" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-section-head--left hm-reveal">
          <span className="hm-eyebrow hm-eyebrow--verify">Verify</span>
          <h2>
            Legal verification in <em>five clear steps</em>
          </h2>
          <p>
            The same timeline owners follow in their dashboard. Documents are
            stored privately and seen only by the owner and HOMLYO&apos;s legal
            team.
          </p>
        </div>
        <ol className="hm-vsteps__list hm-reveal hm-reveal-1">
          {STEPS.map((s, i) => (
            <li key={s.title} className="hm-vstep">
              <span className="hm-vstep__num" aria-hidden="true">
                {i + 1}
              </span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
