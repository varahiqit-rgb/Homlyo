import { useState } from "react";

import SiteLayout, { PageHero } from "../SiteLayout";
import {
  AREA_UNITS, convertArea, inr, inrWords, pricePerArea, rentalYield, stampDuty,
} from "../tools/calc";
import { TOOLS } from "../tools/toolList";
import "./pages.css";
import Visual from "../media/Visual";

export function ToolsHub({ navigateTo }) {
  return (
    <SiteLayout navigateTo={navigateTo} active="tools">
      <PageHero
        eyebrow="Tools"
        title="Property calculators"
        lede="Quick, private estimates. Everything is calculated in your browser; nothing you type is stored or sent."
        crumbs={[{ label: "Home", to: "home" }, { label: "Tools" }]}
        navigateTo={navigateTo}
      />
      <section className="st-section">
        <div className="st-wrap st-grid st-grid--3">
          {TOOLS.map(({ slug, title, icon: Icon, blurb }) => (
            <button key={slug} type="button" className="st-card-link tl-hub" onClick={() => navigateTo(`tools/${slug}`)}>
              {TOOL_ART[slug] && <Visual category={TOOL_ART[slug][0]} seed={TOOL_ART[slug][1]} className="tl-hub__art" />}
              <span className="st-icon"><Icon size={20} aria-hidden="true" /></span>
              <strong className="st-h3">{title}</strong>
              <p>{blurb}</p>
            </button>
          ))}
        </div>
      </section>
    </SiteLayout>
  );
}

// Picture beside each calculator's description (matches what it works out).
const TOOL_ART = {
  "rental-yield": ["investment", 1], area: ["measure", 1], price: ["measure", 2], "stamp-duty": ["documents", 3],
};

const BODIES = {
  "rental-yield": YieldTool, area: AreaTool, price: PriceTool, "stamp-duty": StampDutyTool,
};

export function ToolPage({ navigateTo, slug }) {
  const tool = TOOLS.find((t) => t.slug === slug);
  const Body = BODIES[slug];
  return (
    <SiteLayout navigateTo={navigateTo} active="tools">
      <PageHero
        eyebrow="Tools"
        title={tool ? tool.title : "Tool not found"}
        lede={tool ? tool.blurb : "This calculator may have moved."}
        crumbs={[{ label: "Home", to: "home" }, { label: "Tools", to: "tools" }, { label: tool?.title || "Not found" }]}
        navigateTo={navigateTo}
      />
      <section className="st-section">
        <div className="st-wrap tl-layout">
          <div>{Body ? <Body /> : <button type="button" className="st-btn st-btn--ink" onClick={() => navigateTo("tools")}>All tools</button>}</div>
          <aside className="tl-aside" aria-label="Other tools">
            <p className="st-mega__title">Other tools</p>
            {TOOLS.filter((t) => t.slug !== slug).map(({ slug: s, title, icon: Icon }) => (
              <button key={s} type="button" className="tl-aside__link" onClick={() => navigateTo(`tools/${s}`)}>
                <Icon size={16} aria-hidden="true" /> {title}
              </button>
            ))}
          </aside>
        </div>
      </section>
    </SiteLayout>
  );
}

// ---------------------------------------------------------------- inputs
function Num({ label, value, onChange, suffix, help, min = 0, step = "any", id }) {
  const fid = id || `f-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className="st-field">
      <label htmlFor={fid}>{label}</label>
      <div className="tl-num">
        <input id={fid} className="st-input" type="number" inputMode="decimal" min={min} step={step}
          value={value} onChange={(e) => onChange(e.target.value)} />
        {suffix && <span className="tl-num__suffix">{suffix}</span>}
      </div>
      {help && <span className="st-help">{help}</span>}
    </div>
  );
}

function Result({ items, note }) {
  return (
    <div className="tl-result" aria-live="polite">
      {items.map(([label, value, big]) => (
        <div key={label} className={big ? "tl-result__big" : ""}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
      {note && <p className="tl-result__note">{note}</p>}
    </div>
  );
}

const DISCLAIMER = "Estimate only. Registrars and tax authorities apply their own rules; confirm before you commit.";

// ---------------------------------------------------------------- tools
function YieldTool() {
  const [p, setP] = useState("6000000");
  const [rent, setRent] = useState("20000");
  const [costs, setCosts] = useState("30000");
  const [vac, setVac] = useState("1");
  const res = rentalYield({ price: p, monthlyRent: rent, annualCosts: costs, vacancyMonths: vac });
  return (
    <div className="st-card tl-card">
      <div className="st-form-row">
        <Num label="Property price" value={p} onChange={setP} suffix="₹" help={Number(p) > 0 ? inrWords(p) : ""} />
        <Num label="Monthly rent" value={rent} onChange={setRent} suffix="₹" />
        <Num label="Yearly costs (maintenance, tax, repairs)" value={costs} onChange={setCosts} suffix="₹" />
        <Num label="Empty months per year" value={vac} onChange={setVac} suffix="months" step="1" />
      </div>
      <Result
        items={res ? [
          ["Net rental yield", `${res.net.toFixed(2)} %`, true],
          ["Gross rental yield", `${res.gross.toFixed(2)} %`],
          ["Net rent per year", inr(res.netAnnual)],
          ["Years to recover the price from rent", res.paybackYears ? res.paybackYears.toFixed(1) : "—"],
        ] : [["Net rental yield", "Check the values above", true]]}
        note="Ignores price growth and tax."
      />
    </div>
  );
}

function AreaTool() {
  const [v, setV] = useState("1");
  const [from, setFrom] = useState("acre");
  const res = AREA_UNITS.map((u) => [u, convertArea(v, from, u.key)]);
  return (
    <div className="st-card tl-card">
      <div className="st-form-row">
        <Num label="Value" value={v} onChange={setV} />
        <div className="st-field">
          <label htmlFor="area-from">Unit</label>
          <select id="area-from" className="st-select" value={from} onChange={(e) => setFrom(e.target.value)}>
            {AREA_UNITS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
          </select>
        </div>
      </div>
      <div className="tl-tablewrap">
        <table>
          <thead><tr><th scope="col">Unit</th><th scope="col">Equals</th></tr></thead>
          <tbody>
            {res.map(([u, val]) => (
              <tr key={u.key} className={u.key === from ? "is-current" : ""}>
                <td>{u.label}{u.regional ? " *" : ""}</td>
                <td>{val === null ? "—" : val.toLocaleString("en-IN", { maximumFractionDigits: 4 })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="st-help">* Regional units differ between states and even districts. The values used are the most common conventions; confirm with local land records.</p>
    </div>
  );
}

function PriceTool() {
  const [p, setP] = useState("9000000");
  const [a, setA] = useState("1200");
  const [t, setT] = useState("1500");
  const res = pricePerArea({ price: p, area: a, targetArea: t });
  return (
    <div className="st-card tl-card">
      <div className="st-form-row">
        <Num label="Asking price" value={p} onChange={setP} suffix="₹" help={Number(p) > 0 ? inrWords(p) : ""} />
        <Num label="Area" value={a} onChange={setA} suffix="sq.ft" />
        <Num label="Compare with another size" value={t} onChange={setT} suffix="sq.ft" />
      </div>
      <Result
        items={res ? [
          ["Price per sq.ft", inr(res.rate), true],
          ["Price per sq.m", inr(res.rate * 10.7639104)],
          ["Same rate for the other size", res.targetPrice ? inrWords(res.targetPrice) : "—"],
        ] : [["Price per sq.ft", "Enter price and area", true]]}
        note="Compare like with like: carpet area with carpet area, built-up with built-up."
      />
    </div>
  );
}

function StampDutyTool() {
  const [val, setVal] = useState("7500000");
  const [guide, setGuide] = useState("");
  const [duty, setDuty] = useState("6");
  const [reg, setReg] = useState("1");
  const [cap, setCap] = useState("");
  const [other, setOther] = useState("0");
  const res = stampDuty({ agreementValue: val, guidelineValue: guide, dutyPct: duty, regPct: reg, regCap: cap === "" ? null : cap, otherPct: other });
  return (
    <div className="st-card tl-card">
      <p className="st-note" style={{ marginTop: 0 }}>
        Stamp duty and registration fees are set by each state and change from time to time. Some
        states charge different rates for women buyers, joint owners, or by property value. The rates
        below are <strong>example values only</strong>: replace them with the current rates from your
        state’s registration or revenue department before relying on the result.
      </p>
      <div className="st-form-row">
        <Num label="Agreement value" value={val} onChange={setVal} suffix="₹" help={Number(val) > 0 ? inrWords(val) : ""} />
        <Num label="Government guideline value (optional)" value={guide} onChange={setGuide} suffix="₹" help="Duty is usually charged on the higher of the two." />
        <Num label="Stamp duty rate" value={duty} onChange={setDuty} suffix="%" step="0.1" />
        <Num label="Registration fee rate" value={reg} onChange={setReg} suffix="%" step="0.1" />
        <Num label="Registration fee cap (if your state has one)" value={cap} onChange={setCap} suffix="₹" />
        <Num label="Other charges (surcharge, cess, metro tax)" value={other} onChange={setOther} suffix="%" step="0.1" />
      </div>
      <Result
        items={res ? [
          ["Estimated total", inr(res.total), true],
          ["Stamp duty", inr(res.duty)],
          ["Registration fee", inr(res.registration)],
          ["Other charges", inr(res.other)],
          ["Charged on", inr(res.base)],
        ] : [["Estimated total", "Enter the value and rates", true]]}
        note={DISCLAIMER}
      />
    </div>
  );
}
