import { ArrowRight, Clock } from "lucide-react";

import SiteLayout, { PageHero } from "../SiteLayout";
import Visual from "../media/Visual";
import { GUIDES, guideBySlug } from "../guides/guides";
import "./pages.css";

export function GuidesHub({ navigateTo }) {
  return (
    <SiteLayout navigateTo={navigateTo} active="tools">
      <PageHero
        eyebrow="Guides"
        title="Plain-language property guides"
        lede="How buying, selling, renting and verification work in India, written to help you ask the right questions. General information, not legal or tax advice."
        crumbs={[{ label: "Home", to: "home" }, { label: "Guides" }]}
        navigateTo={navigateTo}
      />
      <section className="st-section">
        <div className="st-wrap st-grid st-grid--3">
          {GUIDES.map((g) => (
            <button key={g.slug} type="button" className="st-card-link pg-guide" onClick={() => navigateTo(`guides/${g.slug}`)}>
              <Visual category={g.art[0]} mood={g.art[1]} seed={g.art[2]} className="pg-guide__art" />
              <span className="pg-guide__meta">
                <span className="st-pill">{g.audience}</span>
                <small><Clock size={13} aria-hidden="true" /> {g.readMins} min read</small>
              </span>
              <strong className="st-h3">{g.title}</strong>
              <p>{g.summary}</p>
            </button>
          ))}
        </div>
      </section>
    </SiteLayout>
  );
}

export function GuidePage({ navigateTo, slug }) {
  const g = guideBySlug(slug);
  if (!g) {
    return (
      <SiteLayout navigateTo={navigateTo} active="tools">
        <PageHero title="Guide not found" lede="This guide may have moved." navigateTo={navigateTo}
          crumbs={[{ label: "Home", to: "home" }, { label: "Guides", to: "guides" }, { label: "Not found" }]}>
          <button type="button" className="st-btn st-btn--ink" onClick={() => navigateTo("guides")}>All guides</button>
        </PageHero>
      </SiteLayout>
    );
  }
  const others = GUIDES.filter((x) => x.slug !== g.slug).slice(0, 3);
  return (
    <SiteLayout navigateTo={navigateTo} active="tools">
      <PageHero
        eyebrow={g.audience}
        title={g.title}
        lede={g.summary}
        crumbs={[{ label: "Home", to: "home" }, { label: "Guides", to: "guides" }, { label: g.title }]}
        navigateTo={navigateTo}
      >
        <p className="st-small st-muted"><Clock size={14} aria-hidden="true" style={{ verticalAlign: "-2px" }} /> {g.readMins} min read</p>
      </PageHero>
      <section className="st-section">
        <div className="st-wrap pg-article">
          <article className="pg-article__body">
            {g.sections.map((s) => (
              <section key={s.heading}>
                <h2>{s.heading}</h2>
                {s.body && <p>{s.body}</p>}
                {s.points && (
                  <ul>{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
                )}
                {s.tool && (
                  <button type="button" className="pg-article__tool" onClick={() => navigateTo(s.tool.to)}>
                    {s.tool.label} <ArrowRight size={15} aria-hidden="true" />
                  </button>
                )}
              </section>
            ))}
            <p className="st-note">
              Rules, rates and procedures differ by state and change over time. This guide is general
              information, not legal, tax or financial advice. Check with the relevant authority or a
              qualified professional before you act.
            </p>
          </article>
          <aside className="pg-article__aside" aria-label="More guides">
            <p className="st-mega__title">More guides</p>
            {others.map((o) => (
              <button key={o.slug} type="button" className="st-card-link" onClick={() => navigateTo(`guides/${o.slug}`)}>
                <strong>{o.title}</strong>
                <p>{o.summary}</p>
              </button>
            ))}
          </aside>
        </div>
      </section>
    </SiteLayout>
  );
}
