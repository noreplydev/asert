import { FS } from "./components/FontSizeControl";
import { TB } from "./components/Toolbar";
import {
  Baseline,
  Bold,
  Check,
  ChevronDown,
  Ellipsis,
  Highlighter,
  Italic,
  Link,
  Minus,
  Plus,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { Editor } from "@tiptap/react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { siClaude, siCursor, siGithubcopilot, siGooglegemini, siMistralai, siPerplexity } from "simple-icons";
import { AsciiField } from "./components/AsciiField";
import { ClientOnly } from "./components/ClientOnly";
import { Faq } from "./components/Faq";
import { PERSONAS } from "./personas";
import { ForPage } from "./UseCasesPage";
import { NICHES } from "./niches";
import { STORIES } from "./stories";
import { LiveDemo, type Script } from "./components/LiveDemo";
import { Rulers } from "./components/Rulers";
import { SideAnchor } from "./components/SideAnchor";
import { SiteBar } from "./components/SiteBar";
import { WhyAsert } from "./components/WhyAsert";
import { TablePanel } from "./components/TablePanel";
import { DEFAULT_MARGINS, type Margins } from "./lib/margins";
import "./landing.css";

const APP = "/app";

const HERO_DOC = [
  "<h1>Brand refresh proposal</h1>",
  "<p>We would basically look at refreshing your brand over the next couple of months or so, and hopefully have something ready to show you at some point in spring.</p>",
  "<table><tbody>",
  "<tr><th><p>Phase</p></th><th><p>What you get</p></th></tr>",
  "<tr><td><p>Discovery</p></td><td><p>Some interviews with your team and maybe a few customers, depending on availability</p></td></tr>",
  "<tr><td><p>Identity</p></td><td><p>Logo, colours and type, with two rounds of review</p></td></tr>",
  "<tr><td><p>Rollout</p></td><td><p>Templates for the site, decks and social</p></td></tr>",
  "</tbody></table>",
].join("");

/** The paragraph first, then one cell of the table: the rest of the table is left alone. */
const HERO_SCRIPT: Script[] = [
  {
    block: 1,
    next: "<p>We will refresh your brand in eight weeks, for a fixed price, and present it to you on March 14.</p>",
  },
  { block: 2, cell: { row: 1, col: 1 }, next: "<p>Six interviews: four with your team, two with customers</p>" },
];

/** A highlighter stroke over what each phase promises the client, as the editor stores one. */
const hl = (text: string) => `<mark data-color="#fff1a8" style="background-color: #fff1a8; color: inherit">${text}</mark>`;

const GEN_DOC = [
  '<p><span style="color: #8a8a8a; font-size: 11px">PROPOSAL · ACME WEBSITE</span></p>',
  "<h2>How we'll work</h2>",
  "<h3>Design</h3>",
  `<p>Two rounds of review on every page, and ${hl("you sign off each one")}.</p>`,
  "<p></p>",
  "<h3>Build</h3>",
  `<p>Each approved page goes onto the CMS, and ${hl("your team can edit it from day one")}.</p>`,
].join("");

const GEN_SCRIPT: Script = {
  block: 4,
  ask: "Write a transition between these two sections",
  next: "<p>The two overlap: what you approve on Monday is live on the CMS by Friday.</p>",
};

/** A report's summary, written from the sections under it. */
const GEN_SUMMARY_DOC = [
  '<p><span style="color: #8a8a8a; font-size: 11px">ACME · OCTOBER REPORT</span></p>',
  "<h2>Summary</h2>",
  "<p>October was the best month of the year: organic traffic grew 21%, and bounce on the new pages fell from 61% to 44%.</p>",
  "<p>Paid social is the one channel below plan, at −6%. In November its budget moves to search.</p>",
].join("");

/** A proposal's opening, written from the scope below it. */
const GEN_INTRO_DOC = [
  '<p><span style="color: #8a8a8a; font-size: 11px">PROPOSAL · BRAND REFRESH</span></p>',
  "<h2>Introduction</h2>",
  "<p>Acme has outgrown the brand it launched with in 2019. This proposal sets out how we refresh it in eight weeks, for a fixed price, without losing what customers already recognise.</p>",
  "<p>Discovery, identity and rollout follow, each with what you get and when.</p>",
].join("");

/** Text in a colour, as the editor stores one: a text-style mark. */
const ink = (text: string, color: string) => `<span style="color: ${color}">${text}</span>`;

/** Status against plan: a coloured dot before its name, as a client report sets it. */
const STATUS = { "Ahead": "#0056ff", "On track": "#14a352", "Below plan": "#e5484d" };
const right = (text: string) => `<p style="text-align: right">${text}</p>`;
const row = (channel: string, status: keyof typeof STATUS, change: string) =>
  `<tr><td><p>${channel}</p></td><td><p>${ink("●", STATUS[status])}&nbsp;${status}</p></td><td>${right(ink(change, change.startsWith("−") ? STATUS["Below plan"] : "#0a0a0a"))}</td></tr>`;

/** An excerpt of a client report with the table the AI generated already accepted into it. */
const GEN_TABLE_DOC = [
  "<h2>2. Traffic by channel</h2>",
  '<table data-lines="horizontal" data-outline="none"><tbody>',
  `<tr><th><p>Channel</p></th><th><p>Status</p></th><th>${right("vs. Sept.")}</th></tr>`,
  row("Search", "Ahead", "+21%"),
  row("Referrals", "Ahead", "+34%"),
  row("Email", "On track", "+8%"),
  row("Paid social", "Below plan", "−6%"),
  "</tbody></table>",
  "<p>Table 1. October traffic for Acme by channel, with its status against plan.</p>",
].join("");

const label = (x: number, y: number, text: string, color: string, anchor = "start", weight = 500, size = 11) =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="Geist, sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}">${text}</text>`;

const WEEK_X = 72;
const WEEK = 37;
const ROW = 34;
const TOP = 30;

/** One phase of the plan: its name on the left, a bar across its weeks with the length written inside. */
const phase = (i: number, name: string, from: number, weeks: number, fill: string, text: string) => {
  const y = TOP + i * ROW;
  const x = WEEK_X + from * WEEK + 2;
  const w = weeks * WEEK - 4;
  return (
    label(0, y + 15, name, "#3a3a3a") +
    `<rect x="${x}" y="${y}" width="${w}" height="22" rx="11" fill="${fill}"/>` +
    label(x + w / 2, y + 15, weeks === 1 ? "1 wk" : `${weeks} wks`, text, "middle", 600, 10)
  );
};

/** The project plan as the editor stores a drawing (a figure line holding an inline SVG): six weeks, four phases. */
const PROJECT_PLAN = [
  `<svg viewBox="0 0 300 ${TOP + 4 * ROW + 26}" xmlns="http://www.w3.org/2000/svg">`,
  ...Array.from({ length: 6 }, (_, w) =>
    label(WEEK_X + w * WEEK + WEEK / 2, 12, `W${w + 1}`, "#9a9a9a", "middle", 500, 10) +
    `<path d="M${WEEK_X + w * WEEK} 20 V${TOP + 4 * ROW - 8}" stroke="#efefef"/>`,
  ),
  `<path d="M${WEEK_X + 6 * WEEK} 20 V${TOP + 4 * ROW - 8}" stroke="#efefef"/>`,
  phase(0, "Discovery", 0, 1, "#e6eeff", "#0047d6"),
  phase(1, "Design", 1, 2, "#dff5e8", "#0f7a3d"),
  phase(2, "Build", 2, 3, "#0056ff", "#ffffff"),
  phase(3, "Launch", 5, 1, "#0a0a0a", "#ffffff"),
  label(WEEK_X + 6 * WEEK, TOP + 4 * ROW + 18, "6 weeks · fixed price", "#0a0a0a", "end", 600),
  "</svg>",
].join("");

/** An excerpt of a proposal with the figure the AI drew already accepted into it. */
const GEN_DIAGRAM_DOC = [
  "<h2>3. Timeline</h2>",
  `<figure data-figure data-prompt="Draw this as a diagram">${PROJECT_PLAN}</figure>`,
  "<p>Figure 2. Six weeks from kickoff to launch. Design and build overlap by a week, so the site is live before the holidays.</p>",
].join("");

/** Who it's for: a coloured tile each, its headline, and a glimpse of that kind of page with the editor's marks on it. */
const CASES: { label: string; headline: string; text: string; tone: string; wide?: boolean; page: ReactNode }[] = [
  {
    label: "Proposals",
    headline: "Pitch it the same day.",
    text: "From the notes of a call to a proposal a client can sign: scope, price and dates in plain words.",
    tone: "green",
    wide: true,
    page: (
      <>
        <h4>Proposal: website redesign</h4>
        <p>
          We will <del>basically try to</del> rebuild the site in six weeks, <ins>with a fixed price</ins> and a launch
          before the holidays.
        </p>
        <p>Budget, timeline and team follow below.</p>
      </>
    ),
  },
  {
    label: "Reports",
    headline: "Reports your client reads.",
    text: "The month's work in, one page out: the summary drafted from everything above it.",
    tone: "warm",
    page: (
      <>
        <h4>Acme — October report</h4>
        <div className="ld-case-bars" aria-hidden="true">
          {[42, 58, 51, 74, 88].map((h, i) => (
            <span key={i} style={{ height: `${h}%` }} />
          ))}
        </div>
        <p>
          <ins>Organic traffic grew 21% over September, the best month this year.</ins>
        </p>
      </>
    ),
  },
  {
    label: "Students",
    headline: "Essays that hold up.",
    text: "Turn class notes into an essay, then tighten it paragraph by paragraph.",
    tone: "blue",
    page: (
      <>
        <h4>The French Revolution, 1789–1799</h4>
        <p>
          Ten years that ended an absolute monarchy and set out the rights of citizens.{" "}
          <ins>Its ideas outlived the republic it founded.</ins>
        </p>
        <p>The Estates-General met in May 1789 for the first time since 1614.</p>
      </>
    ),
  },
  {
    label: "Research",
    headline: "Papers, minus the busywork.",
    text: "Summarize sources and turn results into tables and figures.",
    tone: "ink",
    wide: true,
    page: (
      <>
        <h4>Sleep and next-day recall</h4>
        <table>
          <tbody>
            <tr>
              <th>Group</th>
              <th>Hours</th>
              <th>Recall</th>
            </tr>
            <tr>
              <td>A</td>
              <td>8</td>
              <td>78%</td>
            </tr>
            <tr>
              <td>B</td>
              <td>5</td>
              <td>61%</td>
            </tr>
          </tbody>
        </table>
        <p>Table 1. Words recalled after one night.</p>
      </>
    ),
  },
];

// The landing's tiles, plus pages only the "asert for" pages show.
const VISUALS = {
  ...Object.fromEntries(CASES.map((c) => [c.label, c])),
  Business: {
    tone: "ink",
    page: (
      <>
        <h4>Q4 plan — one page</h4>
        <p>
          <del>We hope to maybe</del> <ins>We will</ins> launch in two markets and cut onboarding to one day.
        </p>
        <table>
          <tbody>
            <tr>
              <th>Goal</th>
              <th>Owner</th>
              <th>Due</th>
            </tr>
            <tr>
              <td>Launch ES</td>
              <td>Ops</td>
              <td>Oct</td>
            </tr>
            <tr>
              <td>Launch MX</td>
              <td>Sales</td>
              <td>Nov</td>
            </tr>
          </tbody>
        </table>
      </>
    ),
  },
};

/** OpenAI's mark, from LobeHub's icon set (@lobehub/icons-static-svg, MIT); Simple Icons dropped it. */
const OPENAI_MARK = "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z";

/** Agents people already use, as brand marks: Simple Icons (CC0), and OpenAI's from LobeHub. */
const AGENTS: { name: string; icon?: { path: string; hex: string } }[] = [
  { name: "ChatGPT", icon: { path: OPENAI_MARK, hex: "000000" } },
  { name: "Claude", icon: siClaude },
  { name: "Gemini", icon: siGooglegemini },
  { name: "Copilot", icon: siGithubcopilot },
  { name: "Cursor", icon: siCursor },
  { name: "Mistral", icon: siMistralai },
  { name: "Perplexity", icon: siPerplexity },
];

/** The agents on an endless belt: the list twice over, so sliding it half its width loops seamlessly. */
function AgentLogos() {
  const pill = (a: (typeof AGENTS)[number], copy: boolean) => (
    <li key={`${a.name}${copy ? "-copy" : ""}`} aria-hidden={copy || undefined}>
      {a.icon && (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {/* Black marks would vanish on the dark band: they take the pill's text colour instead. */}
          <path d={a.icon.path} fill={a.icon.hex === "000000" ? "currentColor" : `#${a.icon.hex}`} />
        </svg>
      )}
      {a.name}
    </li>
  );
  return (
    <div className="ld-agent-marquee">
      <ul className="ld-agent-logos" aria-label="Works with">
        {AGENTS.map((a) => pill(a, false))}
        {AGENTS.map((a) => pill(a, true))}
      </ul>
    </div>
  );
}

/** A full footer's worth of places, ahead of the pages behind them: plain text until each page exists in FOOTER_PAGES. */
const FOOTER_LINKS = [
  { title: "Product", links: ["Pricing", "Changelog", "Roadmap"] },
  { title: "asert for", links: PERSONAS.map((p) => p.audience[0].toUpperCase() + p.audience.slice(1)) },
  { title: "Resources", links: ["Docs", "Guides", "Help center"] },
  { title: "Company", links: ["About", "Blog", "Careers", "Contact"] },
  { title: "Legal", links: ["Privacy", "Terms", "Cookies"] },
];

const CONTACT = "mailto:syn@creators.industries?subject=asert%20for%20teams";

// Placeholder plans and prices until the real ones are set. AI edits are capped: each one costs tokens.
const PLANS = [
  {
    name: "Free",
    price: "$0",
    per: "forever",
    blurb: "For trying it on your own documents.",
    lead: "Includes:",
    features: ["Unlimited documents", "50 edits a month", "Every change as a suggestion", "Export to PDF and Markdown"],
    cta: "Start writing",
  },
  {
    name: "Pro",
    price: "$12",
    per: "per month",
    blurb: "For proposals and reports every week.",
    lead: "Everything in Free, and:",
    features: ["400 edits a month", "Connect your own agents", "Full change history"],
    cta: "Start with Pro",
    href: `${APP}?upgrade=pro`,
    featured: true,
  },
  {
    name: "Team",
    price: "Custom",
    per: "for your team's size",
    blurb: "For documents a team reviews together.",
    lead: "Everything in Pro, and:",
    features: ["Edits sized to your team", "Shared documents", "Review suggestions together", "Priority support"],
    cta: "Contact us",
    href: CONTACT,
  },
];

// Bought on top of any plan when a month's edits run out.
const PACKS = [
  { edits: "500", price: "$5" },
  { edits: "2,000", price: "$15" },
  { edits: "5,000", price: "$30" },
];

const FAQ: [string, string][] = [
  ["What counts as an edit?", "Each change proposed to your document, accepted or not. Reading, undoing and your own typing are free."],
  ["What happens when I run out?", "Top up with an edit pack and keep going; packs never expire. Or wait for next month's edits."],
  ["Can I switch plans later?", "Any time. Upgrades apply at once; downgrades at the end of the period you paid for."],
  ["Do my agents use edits?", "Only the changes they propose through asert. Their own usage is billed by their provider."],
];

function Pricing() {
  return (
    <div className="ld-pricing-body">
      <div className="ld-plans">
        {PLANS.map((plan) => {
          return (
            <article key={plan.name} className={plan.featured ? "ld-plan featured" : "ld-plan"}>
              <h3>
                {plan.name}
                {plan.featured && <span className="ld-plan-tag">Recommended</span>}
              </h3>
              <p className="ld-plan-price">
                <strong>{plan.price}</strong> <span>{plan.per}</span>
              </p>
              <p className="ld-plan-blurb">{plan.blurb}</p>
              <a className="ld-plan-cta" href={plan.href ?? APP}>
                {plan.cta}
              </a>
              <p className="ld-plan-lead">{plan.lead}</p>
              <ul>
                {plan.features.map((f) => (
                  <li key={f}>
                    <Check size={14} strokeWidth={2} aria-hidden="true" />
                    {f}
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      <section className="ld-packs" aria-labelledby="ld-packs">
        <div>
          <h2 id="ld-packs">Ran out of edits?</h2>
          <p>Top up with a pack instead of waiting for next month. Packs work on any plan and never expire.</p>
        </div>
        <ul>
          {PACKS.map((pack) => (
            <li key={pack.edits}>
              <strong>{pack.edits}</strong>
              <span>edits</span>
              <em>{pack.price}</em>
            </li>
          ))}
        </ul>
      </section>
      <Faq items={FAQ} />
    </div>
  );
}

const FOOTER_PAGES: Record<string, string> = {
  Pricing: "/pricing",
  ...Object.fromEntries(PERSONAS.map((p) => [p.audience[0].toUpperCase() + p.audience.slice(1), `/for/${p.slug}`])),
};

const NAME = "asert";

/**
 * The name typed into the page as the editor types, the block cursor ahead of each letter. Letters not typed yet keep their room so nothing shifts while it types.
 */
function Footer() {
  const ref = useRef<HTMLParagraphElement>(null);
  const [typed, setTyped] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return void setTyped(NAME.length);
    let timer = 0;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        let n = 0;
        const next = () => {
          setTyped(++n);
          if (n < NAME.length) timer = window.setTimeout(next, 90 + Math.random() * 90);
        };
        timer = window.setTimeout(next, 400);
      },
      { threshold: 0.4 },
    );
    seen.observe(el);
    return () => {
      seen.disconnect();
      clearTimeout(timer);
    };
  }, []);
  return (
    <footer className="ld-footer">
      <div className="ld-footer-top">
        <div className="ld-footer-brand">
          <p className="ld-footer-tagline">Documents you write with AI, and every change still yours.</p>
          {/* The editor's suggestion bar, Start writing in Accept's blue. */}
          <nav className="ld-footer-bar" aria-label="Get started">
            <a href={APP} className="accept">
              Start writing
            </a>
          </nav>
        </div>
        <nav className="ld-footer-cols" aria-label="Footer">
          {FOOTER_LINKS.map((col) => (
            <div key={col.title}>
              <h3>{col.title}</h3>
              {col.links.map((label) =>
                FOOTER_PAGES[label] ? (
                  <a key={label} href={FOOTER_PAGES[label]}>
                    {label}
                  </a>
                ) : (
                  <span key={label}>{label}</span>
                ),
              )}
            </div>
          ))}
        </nav>
      </div>
      {/* Letters hidden from readers: the copyright inside the block already says the name. */}
      <p className="ld-footer-wordmark" ref={ref}>
        <span aria-hidden="true">{NAME.slice(0, typed)}</span>
        <span className="ld-footer-wordmark-block">
          <small suppressHydrationWarning>© {new Date().getFullYear()} asert</small>
        </span>
        <span className="ld-footer-wordmark-rest" aria-hidden="true">
          {NAME.slice(typed)}
        </span>
      </p>
    </footer>
  );
}

/** One change from an agent, drawn as the editor's change card: the agent integration isn't built yet. */
function AgentProposal() {
  const claude = AGENTS.find((a) => a.name === "Claude")!.icon!;
  return (
    <div className="ld-proposal-card" aria-label="A change proposed by Claude, waiting for review">
      <div className="ld-proposal-head">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={claude.path} fill={`#${claude.hex}`} />
        </svg>
        <b>Claude</b> proposed a change
        <span>2 minutes ago</span>
      </div>
      <p>
        <del>Over the course of October we were able to see a fairly significant increase in the amount of traffic coming from search.</del>{" "}
        <ins>Search traffic grew 21% in October.</ins>
      </p>
    </div>
  );
}

const Tool = ({ icon: Icon, on }: { icon: LucideIcon; on?: boolean }) => (
  <span className={`${TB.btn} w-[30px] cursor-pointer ${on ? TB.on : TB.idle}`}>
    <Icon size={16} strokeWidth={1.75} />
  </span>
);

/**
 * The editor's own chrome, drawn with its stylesheet's classes: tab and toolbar, then the app's real
 * rulers, canvas and sheet. The toolbar is decoration; the rulers and what lives on the sheet are live.
 */
/** A phone has no room for the editor's margins: the sheet opens with narrow ones there. */
const NARROW_MARGINS: Margins = { top: 12, right: 6, bottom: 12, left: 6 };

/** 1.9 cm at the sides: a wider column for the demo than the editor's default. */
const DEMO_MARGINS: Margins = { ...DEFAULT_MARGINS, right: 19, left: 19 };

/** The demos' documents are read-only until a change is accepted, so their count is fixed. */
function wordCount(html: string): number {
  // Tags stripped by hand, not DOMParser: this also runs when the page is prerendered, where there is no DOM.
  const text = html.replace(/<[^>]*>/g, "").trim();
  return text ? text.split(/\s+/).length : 0;
}

/** `table`: the demo editor whose table is selected, given the app's table panel in the right gutter. */
function AppWindow({ title, words, table, children }: { title: string; words: number; table?: Editor | null; children: ReactNode }) {
  // The app's rulers, live: dragging a margin re-lays the sheet. Kept here, never saved.
  const [margins, setMargins] = useState(DEMO_MARGINS);
  // After the first render, not in it: prerendered markup has no screen width to match.
  useLayoutEffect(() => {
    if (matchMedia("(max-width: 600px)").matches) setMargins(NARROW_MARGINS);
  }, []);
  return (
    <div className="ld-app">
      <div className="ld-app-chrome">
        <div className="tabbar">
          {/* The app's own title field: renamable here too, just not saved anywhere. */}
          <div className="tab active">
            <input
              className="title"
              defaultValue={title}
              placeholder="Untitled document"
              aria-label="Document title"
              spellCheck={false}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
              }}
            />
          </div>
          <span className="tab-new" aria-hidden="true">
            <Plus size={15} strokeWidth={1.75} />
          </span>
        </div>
        {/* Below 960px it would wrap into rows; the menu strip and tab are enough to read as the app. */}
        <div className={`${TB.bar} max-[960px]:hidden`} aria-hidden="true">
          <div className={TB.tools}>
            <Tool icon={Undo2} />
            <Tool icon={Redo2} />
            <span className={TB.sep} />
            <span className={`${TB.select} inline-flex items-center gap-1.5`}>
              Geist
              <ChevronDown size={12} strokeWidth={2} />
            </span>
            <span className={TB.sep} />
            <span className={FS.root}>
              <span className={`${FS.step} inline-grid cursor-pointer place-items-center`}>
                <Minus size={14} strokeWidth={2} />
              </span>
              <span className={`${FS.input} inline-grid place-items-center`}>11</span>
              <span className={`${FS.step} inline-grid cursor-pointer place-items-center`}>
                <Plus size={14} strokeWidth={2} />
              </span>
            </span>
            <span className={TB.sep} />
            <Tool icon={Bold} />
            <Tool icon={Italic} />
            <Tool icon={Underline} />
            <Tool icon={Strikethrough} />
            <Tool icon={Baseline} />
            <Tool icon={Highlighter} />
            <Tool icon={Link} />
            <span className={TB.sep} />
            <Tool icon={TextAlignStart} on />
            <Tool icon={TextAlignCenter} />
            <Tool icon={TextAlignEnd} />
            <Tool icon={TextAlignJustify} />
            <Tool icon={RemoveFormatting} />
            <Tool icon={Ellipsis} />
          </div>
        </div>
      </div>
      <Rulers margins={margins} onChange={setMargins}>
        <AsciiField active={false} />
        {/* The app's gutters: word count on the left, the selected table's panel on the right. */}
        <div className="doc-head">
          <div className="doc-left">
            <div className="doc-meta">
              <span>{words} words</span>
            </div>
          </div>
          <div className="doc-side">
            {table && (
              // Level with the table even where the window's cut would hide the panel's foot.
              <SideAnchor editor={table} find={(e) => e.view.dom.querySelector("table")} clamp={false}>
                <TablePanel editor={table} />
              </SideAnchor>
            )}
          </div>
        </div>
        <div className="page">{children}</div>
      </Rulers>
    </div>
  );
}

/** One generator each: its chip in a Use cases colour, and a page with what it wrote already in it. */
const GENERATORS: { tag: string; tone: string; page: string; doc: string; script?: Script }[] = [
  { tag: "Transitions", tone: "ink", page: "gen-transition", doc: GEN_DOC, script: GEN_SCRIPT },
  { tag: "Tables", tone: "blue", page: "gen-table", doc: GEN_TABLE_DOC },
  { tag: "Diagrams", tone: "warm", page: "gen-figure", doc: GEN_DIAGRAM_DOC },
  { tag: "Summaries", tone: "green", page: "gen-summary", doc: GEN_SUMMARY_DOC },
  { tag: "Intros", tone: "blue", page: "gen-intro", doc: GEN_INTRO_DOC },
];

/** The site bar's height: the row pins under it. */
const BAR = 48;

/**
 * Generate: the row pins under the bar while the page scrolls, and the scroll moves it sideways instead,
 * one generator after another. Where it doesn't pin (narrow or short screens), it scrolls sideways by hand.
 */
function GenerateRow() {
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sec = section.current;
    const row = track.current;
    if (!sec || !row) return;
    // The pinned block's place in the section; its own offsetTop moves once it sticks.
    const lead = () => parseFloat(getComputedStyle(sec).paddingTop);
    const pins = matchMedia("(min-width: 901px) and (min-height: 701px)");
    let extra = 0;
    let frame = 0;
    const move = () => {
      frame = 0;
      // Counted from the moment the block pins.
      const p = extra ? Math.min(1, Math.max(0, (BAR - sec.getBoundingClientRect().top - lead()) / extra)) : 0;
      row.style.transform = `translateX(${-p * extra}px)`;
    };
    const size = () => {
      extra = pins.matches ? Math.max(0, row.scrollWidth - innerWidth) : 0;
      sec.style.height = extra ? `${lead() + innerHeight - BAR + extra}px` : "";
      if (!extra) row.style.transform = "";
      move();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(move);
    };
    const ro = new ResizeObserver(size);
    ro.observe(row);
    size();
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", size);
    pins.addEventListener("change", size);
    return () => {
      ro.disconnect();
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", size);
      pins.removeEventListener("change", size);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <section className="ld-gen" id="generate" aria-labelledby="ld-generate" ref={section}>
      <div className="ld-gen-pin">
        <div className="ld-gen-copy">
          <p className="ld-eyebrow" id="ld-generate">
            Generate
          </p>
          <h2 className="ld-h2">Write what's missing.</h2>
          <p className="ld-body">All kinds of generators: transitions, intros, summaries, tables and diagrams, written from the text around them.</p>
        </div>
        <div className="ld-gen-track" ref={track}>
          {GENERATORS.map((g) => (
            <div key={g.tag} className="ld-gen-item">
              <span className={`ld-case-tag ${g.tone}`}>{g.tag}</span>
              <div className={`ld-gen-page ${g.page}`}>
                <ClientOnly>
                  <LiveDemo content={g.doc} script={g.script} className="lv-gen" />
                </ClientOnly>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** An editor tab waiting for a title. Enter, like the + beside it, opens the editor. */
function FinalCta() {
  return (
    <section className="ld-final" aria-labelledby="ld-final">
      <h2 id="ld-final">Start your next proposal.</h2>
      <StartTab />
    </section>
  );
}

function StartTab() {
  const [title, setTitle] = useState("");
  return (
    <div className="ld-start">
      <div className="tabbar">
        <label className="tab active">
          <input
            className="title"
            value={title}
            placeholder="Untitled document"
            aria-label="Name your next document"
            spellCheck={false}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") location.href = APP;
              if (e.key === "Escape") e.currentTarget.blur();
            }}
          />
        </label>
        <a className="tab-new" href={APP} aria-label="Open the editor">
          <Plus size={15} strokeWidth={1.75} />
        </a>
      </div>
    </div>
  );
}

const BAR_HEIGHT = 48;

/** True while the hero's blue is what sits under the header: until the demo's first opaque strip reaches it. */
/** Starts from whether the page has a hero at all, so pages without one never paint the blue bar first. */
function useOverHero(hasHero: boolean): boolean {
  const [over, setOver] = useState(hasHero);
  useEffect(() => {
    // The toolbar is hidden on narrow screens; then the canvas is the first opaque strip.
    const edges = [...document.querySelectorAll<HTMLElement>(".ld-hero .ld-app .toolbar, .ld-hero .ld-app > .ruled")];
    const update = () => {
      const edge = edges.find((e) => e.offsetParent !== null);
      setOver(!!edge && edge.getBoundingClientRect().top > BAR_HEIGHT);
    };
    update();
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    return () => {
      removeEventListener("scroll", update);
      removeEventListener("resize", update);
    };
  }, []);
  return over;
}

export function Landing({ page = "home", forSlug = "" }: { page?: "home" | "pricing" | "for"; forSlug?: string }) {
  const [heroTable, setHeroTable] = useState<Editor | null>(null);
  const niche = page === "for" ? NICHES[forSlug] : undefined;
  const overHero = useOverHero(page === "home" || (!!niche && !STORIES[forSlug] && forSlug !== "students"));

  return (
    <div className="ld" id="top">
      <SiteBar page={page} overHero={overHero} />

      <main>
        {page === "pricing" ? (
        <section className="ld-page" aria-labelledby="ld-pricing">
          <header className="ld-page-hero">
            <h1 id="ld-pricing">Pay for the speed you get.</h1>
            <p className="ld-sub">Start free. Every change is marked on your page, and one click takes it back.</p>
            <ul className="ld-pricing-proof">
              {["No card to start", "Cancel any time", "Your documents stay yours"].map((t) => (
                <li key={t}>
                  <Check size={14} strokeWidth={2} aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
          </header>
          <Pricing />
        </section>
        ) : page === "for" ? (
          <>
            {
              <ForPage
                slug={forSlug}
                visuals={VISUALS}
                hero={
                  niche && (
                    <AppWindow title={niche.editor.title} words={wordCount(niche.editor.doc)} table={heroTable}>
                      <ClientOnly>
                        <LiveDemo content={niche.editor.doc} script={niche.editor.script} className="lv-bare" start="load" onSelectTable={setHeroTable} />
                      </ClientOnly>
                    </AppWindow>
                  )
                }
                final={<FinalCta />}
              />
            }
          </>
        ) : (
          <>
        <section className="ld-hero">
          <div className="ld-hero-copy">
            <h1>
              Client proposals
              <br />
              in <mark className="ld-ins">minutes</mark>, not <s className="ld-del">hours</s>.
            </h1>
            <p className="ld-sub">Proposals and reports for your clients, written at full speed. Every change is marked on your page, and one click takes it back.</p>
          </div>
          <AppWindow title="Brand refresh proposal" words={wordCount(HERO_DOC)} table={heroTable}>
            <ClientOnly>
              <LiveDemo content={HERO_DOC} script={HERO_SCRIPT} className="lv-bare" start="load" onSelectTable={setHeroTable} />
            </ClientOnly>
          </AppWindow>
        </section>

        <WhyAsert />

        <section className="ld-split stacked" id="use-cases" aria-labelledby="ld-cases">
          <div className="ld-split-copy">
            <p className="ld-eyebrow" id="ld-cases">
              Use cases
            </p>
            <h2 className="ld-h2">Made for client work.</h2>
            <p className="ld-body">Proposals and reports first, and the same editor for anything else you write. Every change still in your hands.</p>
          </div>
          <ul className="ld-cases">
            {CASES.map((c) => (
              <li key={c.label} className={`ld-case ${c.tone} ${c.wide ? "wide" : ""}`}>
                <span className="ld-case-tag">{c.label}</span>
                <h3>{c.headline}</h3>
                <p>{c.text}</p>
                <div className="ld-case-page" aria-hidden="true">
                  {c.page}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <GenerateRow />

        <section className="ld-split stacked ld-dev" id="agents" aria-labelledby="ld-agents">
          <div className="ld-split-copy">
            <p className="ld-eyebrow" id="ld-agents">
              Agents
            </p>
            <h2 className="ld-h2">Let your favorite agent edit it.</h2>
            <p className="ld-body">
              Connect any agent to your documents. Whatever it changes arrives as a suggestion you review, never straight into
              your text.
            </p>
            <AgentLogos />
          </div>
          <AgentProposal />
        </section>

        <section className="ld-final" aria-labelledby="ld-final">
          <h2 id="ld-final">Start your next proposal.</h2>
          <StartTab />
        </section>
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
