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
import { type ReactNode, useEffect, useRef, useState } from "react";
import { siClaude, siCursor, siGithubcopilot, siGooglegemini, siMistralai, siPerplexity } from "simple-icons";
import { AsciiField } from "./components/AsciiField";
import { Faq } from "./components/Faq";
import { ForPage, PERSONAS } from "./UseCasesPage";
import { NICHES } from "./niches";
import { STORIES } from "./stories";
import { LiveDemo, type Script } from "./components/LiveDemo";
import { Rulers } from "./components/Rulers";
import { SideAnchor } from "./components/SideAnchor";
import { TablePanel, tablePanelText } from "./components/TablePanel";
import { DEFAULT_MARGINS, type Margins } from "./lib/margins";
import { suggestionText } from "./lib/suggestions";
import "./landing.css";

const APP = "/app";

const HERO_DOC = [
  "<h1>Patellar reflex</h1>",
  "<p>All of this shows that a gesture as simple as a small tap on the knee can offer very valuable information about the nervous system that would otherwise be hard to get.</p>",
  "<table><tbody>",
  "<tr><th><p>Stage</p></th><th><p>What happens</p></th></tr>",
  "<tr><td><p>Tap</p></td><td><p>The small rubber hammer is used to quickly stretch the tendon that sits just below the kneecap</p></td></tr>",
  "<tr><td><p>Signal</p></td><td><p>Sensory neurons carry the stretch to the spinal cord</p></td></tr>",
  "<tr><td><p>Kick</p></td><td><p>The thigh muscle contracts and the leg swings forward</p></td></tr>",
  "</tbody></table>",
].join("");

/** The paragraph first, then one cell of the table: the rest of the table is left alone. */
const HERO_SCRIPT: Script[] = [
  {
    block: 1,
    next: "<p>So a gesture as simple as a tap on the knee gives very valuable information about the nervous system.</p>",
  },
  { block: 2, cell: { row: 1, col: 1 }, next: "<p>The hammer stretches the tendon below the kneecap</p>" },
];

/** A highlighter stroke over the result each test looks for, as the editor stores one. */
const hl = (text: string) => `<mark data-color="#fff1a8" style="background-color: #fff1a8; color: inherit">${text}</mark>`;

const GEN_DOC = [
  '<p><span style="color: #8a8a8a; font-size: 11px">NEUROLOGY NOTES · WEEK 3</span></p>',
  "<h2>Two simple tests</h2>",
  "<h3>The knee</h3>",
  `<p>Tap just below the kneecap with a small hammer, and the ${hl("leg kicks forward")}.</p>`,
  "<p></p>",
  "<h3>The eye</h3>",
  `<p>Shine a penlight into one eye, and ${hl("both pupils narrow")}.</p>`,
].join("");

const GEN_SCRIPT: Script = {
  block: 4,
  ask: "Write a transition between these two sections",
  next: "<p>Different organs, same principle: a quick stimulus, and the body answers before you decide to.</p>",
};

/** A highlighted value, as the editor stores one: a highlight mark. */
const flag = (text: string) => `<mark data-color="#ffe6bf" style="background-color: #ffe6bf; color: inherit">${text}</mark>`;

/** Spinal regions, colour-coded as a report's table would: one fill per region, set on the level's cell. */
const REGION = { cervical: "#e3ecff", lumbar: "#d8f6e3", sacral: "#ffe6bf" };
const row = (reflex: string, level: string, region: keyof typeof REGION, latency: string) =>
  `<tr><td><p>${reflex}</p></td><td style="background-color: ${REGION[region]}"><p>${level}</p></td><td><p>${latency}</p></td></tr>`;

/** An excerpt of a report with the table the AI generated already accepted into it. */
const GEN_TABLE_DOC = [
  "<h2>2. Deep tendon reflexes</h2>",
  "<table><tbody>",
  "<tr><th><p>Reflex</p></th><th><p>Spinal level</p></th><th><p>Latency</p></th></tr>",
  row("Biceps", "C5–C6", "cervical", "18 ms"),
  row("Triceps", "C7–C8", "cervical", "21 ms"),
  row("Patellar", "L3–L4", "lumbar", "24 ms"),
  row("Achilles", "S1–S2", "sacral", flag("38 ms")),
  "</tbody></table>",
  "<p>Table 1. Reflexes tested in a routine exam, coloured by spinal region, with their typical latency.</p>",
].join("");

/**
 * The reflex arc as the editor stores a drawing (a figure line holding an inline SVG), drawn as a textbook
 * figure: a seated leg in profile, the hammer below the knee, a section of the spinal cord, the sensory
 * path up to it and the motor path back to the thigh.
 */
/**
 * A path the signal or the leg travels: a solid curve over a white halo, so it reads where it crosses the
 * drawing, ending in an open chevron turned to the curve's last direction (from `from`, its last control
 * point, to its end).
 */
const route = (d: string, color: string, end: [number, number], from: [number, number]) => {
  const angle = (Math.atan2(end[1] - from[1], end[0] - from[0]) * 180) / Math.PI;
  return (
    `<path d="${d}" stroke="#ffffff" stroke-width="5" fill="none" stroke-linecap="round"/>` +
    `<path d="${d}" stroke="${color}" stroke-width="2" fill="none" stroke-linecap="round"/>` +
    `<path d="M-6 -4.5 L0 0 L-6 4.5" transform="translate(${end[0]} ${end[1]}) rotate(${angle.toFixed(1)})" stroke="${color}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
  );
};
const label = (x: number, y: number, text: string, color: string, anchor = "start") =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="Geist, sans-serif" font-size="11" font-weight="500" fill="${color}">${text}</text>`;
const REFLEX_ARC = [
  '<svg viewBox="0 0 300 252" xmlns="http://www.w3.org/2000/svg">',
  // The leg seated, in profile, facing right: thigh, rounded knee, the shin's straight front and the calf
  // swelling behind it, a narrow ankle, then heel, sole and toes. One outline, drawn clockwise from the hip.
  '<path d="M28 134 C 70 128, 140 128, 176 134 C 192 137, 200 146, 198 158 C 196 180, 193 205, 192 222 C 196 228, 208 232, 222 236 C 232 239, 236 246, 228 248 L 180 248 C 170 248, 166 240, 168 232 C 170 226, 172 222, 171 216 C 168 200, 152 190, 156 176 C 158 170, 150 168, 140 168 C 100 170, 60 170, 30 166 C 18 162, 18 138, 28 134 Z" fill="#efe9e3" stroke="#d9d0c6" stroke-width="1.2" stroke-linejoin="round"/>',
  // The calf's edge and the ankle bone, so the lower leg reads as one.
  '<path d="M160 184 C 166 196, 170 206, 172 214" stroke="#d9d0c6" stroke-width="1.1" fill="none" stroke-linecap="round"/>',
  '<circle cx="184" cy="226" r="3" fill="#e2d8cc"/>',
  // The femur inside the thigh: its head at the hip, the shaft, the condyle at the knee.
  '<path d="M48 148 L166 149 C 176 146, 186 151, 184 157 C 182 163, 172 163, 166 160 L 48 159 Z" fill="#f8f4ec" stroke="#d9cfbf" stroke-width="1"/>',
  '<circle cx="44" cy="153.5" r="7" fill="#f8f4ec" stroke="#d9cfbf" stroke-width="1"/>',
  // The quadriceps, the muscle the reflex fires, on the front of the thigh: rectus femoris on top of the
  // vastus, fibres running lengthwise and gathering into the quadriceps tendon above the kneecap.
  '<path d="M36 139 C 66 126, 140 125, 172 135 L 182 140 C 160 146, 100 147, 46 147 C 38 146, 33 142, 36 139 Z" fill="#ffe1b3" stroke="#f59100" stroke-width="1.25" stroke-linejoin="round"/>',
  '<path d="M44 140 C 80 135, 130 135, 168 139" stroke="#f59100" stroke-opacity="0.7" fill="none"/>',
  '<path d="M60 135 C 92 130, 128 130, 158 135 M58 144 C 92 141, 130 141, 166 142" stroke="#f59100" stroke-opacity="0.35" fill="none"/>',
  '<path d="M176 137 L188 141" stroke="#e8a64a" stroke-width="3" stroke-linecap="round"/>',
  // Kneecap and the tendon the hammer stretches.
  '<ellipse cx="191" cy="146" rx="5.5" ry="7" fill="#ffffff" stroke="#cfcfcf" transform="rotate(-12 191 146)"/>',
  '<path d="M194 154 L195 176" stroke="#19c25c" stroke-width="3" stroke-linecap="round"/>',
  // A reflex hammer coming in from the front: a T, its head across the end of the steel handle, one face
  // striking the tendon. Pivoted and scaled about that face, so it stays on the tendon.
  '<g transform="translate(204 168) rotate(19) scale(0.7) translate(-199 -168)">',
  '<path d="M214 168 H272" stroke="#a9a9a9" stroke-width="5" stroke-linecap="round"/>',
  '<path d="M218 166.6 H268" stroke="#e6e6e6" stroke-width="1.2" stroke-linecap="round"/>',
  '<circle cx="274" cy="168" r="4" fill="#7a7a7a"/>',
  '<rect x="209" y="164" width="8" height="8" rx="1.5" fill="#7a7a7a"/>',
  '<rect x="199" y="148" width="12" height="40" rx="5" fill="#3a3a3a"/>',
  '<path d="M202.5 153 V183" stroke="#ffffff" stroke-opacity="0.3" stroke-width="1.6" stroke-linecap="round"/>',
  "</g>",
  // The kick: the foot swings forward.
  route("M240 244 Q 264 238 268 214", "#f59100", [268, 214], [264, 238]),
  // The spinal cord in section, back to the top: white matter round the grey-matter butterfly (narrow
  // dorsal horns up, broad ventral horns down), the central canal, the midline sulcus and fissure.
  '<ellipse cx="234" cy="54" rx="34" ry="26" fill="#f4f7ff" stroke="#0d5bff" stroke-width="1.5"/>',
  '<path d="M234 49 C 238 45, 243 37, 248 33 C 251 35, 249 43, 245 50 C 251 51, 258 58, 256 66 C 251 69, 243 65, 239 59 L 229 59 C 225 65, 217 69, 212 66 C 210 58, 217 51, 223 50 C 219 43, 217 35, 220 33 C 225 37, 230 45, 234 49 Z" fill="#c9d8ff" stroke="#0d5bff" stroke-opacity="0.6" stroke-width="1"/>',
  '<circle cx="234" cy="54" r="1.8" fill="#ffffff" stroke="#0d5bff" stroke-width="0.8"/>',
  '<path d="M234 28 V40 M234 80 V71" stroke="#0d5bff" stroke-opacity="0.5" stroke-width="1"/>',
  // Ventral root: where the motor path leaves the front horn.
  '<path d="M214 64 L214 76" stroke="#f59100" stroke-width="2.5" stroke-linecap="round"/>',
  // In: tendon up to the cord. Out: cord back to the quadriceps.
  route("M196 156 C 240 130, 288 100, 268 48", "#19c25c", [268, 48], [288, 100]),
  // Dorsal root ganglion: the sensory neuron's cell bodies, on the way in at the back.
  '<ellipse cx="271" cy="82" rx="6" ry="9" fill="#d8f6e3" stroke="#19c25c" stroke-width="1.25" transform="rotate(-20 271 82)"/>',
  route("M216 76 C 186 100, 150 106, 124 120", "#f59100", [124, 120], [150, 106]),
  label(236, 14, "Spinal cord", "#0d5bff", "middle"),
  label(294, 140, "Sensory", "#0b6b31", "end"),
  label(152, 96, "Motor", "#8f4f00", "middle"),
  label(84, 118, "Quadriceps", "#8f4f00", "middle"),
  label(228, 200, "Tap", "#6e6e6e"),
  label(274, 238, "Kick", "#8f4f00"),
  "</svg>",
].join("");

/** An excerpt of a report with the figure the AI drew already accepted into it. */
const GEN_DIAGRAM_DOC = [
  "<h2>3. The reflex arc</h2>",
  `<figure data-figure data-prompt="Draw this as a diagram">${REFLEX_ARC}</figure>`,
  "<p>Figure 2. The patellar reflex. The tap stretches the tendon; the signal runs up the sensory path to the spinal cord and straight back down the motor path, and the quadriceps kicks the leg out, all in about 25 ms.</p>",
].join("");

/** Who it's for: a coloured tile each, its headline, and a glimpse of that kind of page with the editor's marks on it. */
const CASES: { label: string; headline: string; text: string; tone: string; wide?: boolean; page: ReactNode }[] = [
  {
    label: "Students",
    headline: "Essays that hold up.",
    text: "Turn class notes into an essay, then tighten it paragraph by paragraph.",
    tone: "blue",
    wide: true,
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
  {
    label: "Proposals",
    headline: "Pitch it by Friday.",
    text: "From bullet points to a proposal a client can sign.",
    tone: "green",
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
    headline: "Summaries that write themselves.",
    text: "Write the summary last: the AI drafts it from everything above it.",
    tone: "warm",
    wide: true,
    page: (
      <>
        <h4>Monthly report — October</h4>
        <div className="ld-case-bars" aria-hidden="true">
          {[42, 58, 51, 74, 88].map((h, i) => (
            <span key={i} style={{ height: `${h}%` }} />
          ))}
        </div>
        <p>
          <ins>Signups grew 21% over September, the best month this year.</ins>
        </p>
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

const PAGE_TITLES = {
  home: "Build documents in minutes, not hours",
  pricing: "Pricing · asert",
  for: "",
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
    features: ["3 documents", "50 edits a month", "Every change as a suggestion", "Export to PDF and Markdown"],
    cta: "Start writing",
  },
  {
    name: "Pro",
    price: "$12",
    per: "per month",
    blurb: "For writing every day.",
    lead: "Everything in Free, and:",
    features: ["Unlimited documents", "1,000 edits a month", "Connect your own agents", "Full change history"],
    cta: "Start with Pro",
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
          <small>© {new Date().getFullYear()} asert</small>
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
        <del>In all of the forty participants who took part in the study, the patellar reflex was found to be present on both of the sides.</del>{" "}
        <ins>All 40 participants showed a patellar reflex on both sides.</ins>
      </p>
    </div>
  );
}

/** The editor's suggestion UI and table panel are Spanish; the live demos here speak the landing's English. */
function englishSuggestions() {
  Object.assign(tablePanelText, {
    label: "Table properties",
    table: "Table",
    reset: "Clear the table's fill and borders",
    rows: "Rows",
    cols: "Columns",
    header: "Header",
    yes: "Yes",
    no: "No",
    border: "Border",
    borderColor: "Border colour",
    outline: "Outline",
    lines: "Lines",
    linesAll: "All lines",
    linesHorizontal: "Horizontal lines only",
    linesVertical: "Vertical lines only",
    linesNone: "No inner lines",
    tableBackground: "Table fill",
    cellBackground: (cells: number) => (cells > 1 ? `Fill of ${cells} cells` : "Cell fill"),
  });
  Object.assign(suggestionText, {
    hide: "Hide",
    hideTitle: "Fold the suggestion: it stays pending",
    reject: "Reject",
    rejectTitle: "Discard this suggestion",
    // Shown for the full picture; the demos only let the visitor fold.
    refine: "Edit",
    accept: "Accept",
    acceptTitle: "Apply this suggestion",
    changes: (n: number) => (n === 1 ? "Change" : "Changes"),
    chipTitle: "Pending change: show the suggestion",
    writing: "Writing",
  });
}

// Decoration that answers hover like the editor's chrome, but clicks do nothing.
const Tool = ({ icon: Icon, on }: { icon: LucideIcon; on?: boolean }) => (
  <span className={`${TB.btn} w-[30px] cursor-pointer ${on ? TB.on : TB.idle}`}>
    <Icon size={16} strokeWidth={1.75} />
  </span>
);

/**
 * The editor's own chrome, drawn with its stylesheet's classes: tab and toolbar, then the app's real
 * rulers, canvas and sheet. The toolbar is decoration; the rulers and what lives on the sheet are live.
 */
/** A phone has no room for 1-inch margins: the sheet opens with narrow ones there. */
const NARROW_MARGINS: Margins = { top: 12, right: 6, bottom: 12, left: 6 };

/** 1.9 cm at the sides: a wider column for the demo than the editor's 1-inch default. */
const DEMO_MARGINS: Margins = { ...DEFAULT_MARGINS, right: 19, left: 19 };

/** The demos' documents are read-only until a change is accepted, so their count is fixed. */
function wordCount(html: string): number {
  const text = new DOMParser().parseFromString(html, "text/html").body.textContent!.trim();
  return text ? text.split(/\s+/).length : 0;
}

/** `table`: the demo editor whose table is selected, given the app's table panel in the right gutter. */
function AppWindow({ title, words, table, children }: { title: string; words: number; table?: Editor | null; children: ReactNode }) {
  // The app's rulers, live: dragging a margin re-lays the sheet. Kept here, never saved.
  const [margins, setMargins] = useState(() => (matchMedia("(max-width: 600px)").matches ? NARROW_MARGINS : DEMO_MARGINS));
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
        {/* The app's gutters: status on the left, the selected table's panel on the right. */}
        <div className="doc-head">
          <div className="doc-left">
            <div className="doc-meta">
              <span>{words} words</span>
              <span className="dot" />
              <span>Saved</span>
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

/** An editor tab waiting for a title. Enter, like the + beside it, opens the editor. */
function FinalCta() {
  return (
    <section className="ld-final" aria-labelledby="ld-final">
      <h2 id="ld-final">Start your next document.</h2>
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
  englishSuggestions();
  const [heroTable, setHeroTable] = useState<Editor | null>(null);
  const niche = page === "for" ? NICHES[forSlug] : undefined;
  const overHero = useOverHero(page === "home" || (!!niche && !STORIES[forSlug] && forSlug !== "students"));

  // The editor's chrome is Spanish (index.html); the landing speaks English.
  useEffect(() => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = "en";
    if (PAGE_TITLES[page]) document.title = PAGE_TITLES[page];
    return () => {
      document.documentElement.lang = previous;
    };
  }, [page]);

  return (
    <div className="ld" id="top">
      <header className={overHero ? "ld-bar on-hero" : "ld-bar"}>
        <nav className="ld-nav" aria-label="Sections">
          <div className="ld-nav-menu">
            <a href="/for/business" aria-current={page === "for" ? "page" : undefined} aria-haspopup="true">
              Resources
              <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
            </a>
            <div className="ld-nav-pop">
              <div className="ld-nav-pop-cols">
                <div>
                  <p className="ld-nav-pop-label">asert for</p>
                  {PERSONAS.map((p) => (
                    <a key={p.slug} className="ld-nav-pop-big" href={`/for/${p.slug}`}>
                      {p.audience[0].toUpperCase() + p.audience.slice(1)}
                    </a>
                  ))}
                </div>
                <div>
                  <p className="ld-nav-pop-label">Discover</p>
                  <a href="/pricing">Pricing</a>
                  <span>Changelog</span>
                  <span>Blog</span>
                </div>
                <div>
                  <p className="ld-nav-pop-label">Learn</p>
                  <span>Docs</span>
                  <span>Guides</span>
                  <span>Help center</span>
                </div>
              </div>
              {/* The editor's folded-change chip, as in the sign-in: one thing new to look at. */}
              <div className="ld-nav-pop-foot">
                <span className="ld-nav-pop-new">
                  <span>1</span> New: asert for students
                </span>
                <a href="/for/students">See it →</a>
                <a className="ld-nav-pop-cta" href={APP}>
                  Start writing →
                </a>
              </div>
            </div>
          </div>
          <a href="/#generate">Generate</a>
          <a href="/pricing" aria-current={page === "pricing" ? "page" : undefined}>
            Pricing
          </a>
        </nav>
        <a className="ld-brand" href="/" aria-label="Home">
          <span className="ld-mark" aria-hidden="true" />
        </a>
        <a className="ld-bar-cta" href={APP}>
          Start writing
        </a>
      </header>

      <main>
        {page === "pricing" ? (
        <section className="ld-page" aria-labelledby="ld-pricing">
          <header className="ld-page-hero">
            <h1 id="ld-pricing">Pay for the speed you get.</h1>
            <p className="ld-sub">Start free. Nothing reaches your page until you accept it.</p>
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
                      <LiveDemo content={niche.editor.doc} script={niche.editor.script} className="lv-bare" start="load" fold onSelectTable={setHeroTable} />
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
              Build documents
              <br />
              in <mark className="ld-ins">minutes</mark>, not <s className="ld-del">hours</s>.
            </h1>
            <p className="ld-sub">The AI writes at full speed. Nothing reaches your page until you accept it.</p>
          </div>
          <AppWindow title="Patellar reflex" words={wordCount(HERO_DOC)} table={heroTable}>
            <LiveDemo content={HERO_DOC} script={HERO_SCRIPT} className="lv-bare" start="load" fold onSelectTable={setHeroTable} />
          </AppWindow>
        </section>

        <section className="ld-split stacked" id="use-cases" aria-labelledby="ld-cases">
          <div className="ld-split-copy">
            <p className="ld-eyebrow" id="ld-cases">
              Use cases
            </p>
            <h2 className="ld-h2">Whatever you're writing.</h2>
            <p className="ld-body">From a first essay to a client proposal, the same editor, and every change still in your hands.</p>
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

        <section className="ld-split stacked" id="generate" aria-labelledby="ld-generate">
          <div className="ld-split-copy">
            <p className="ld-eyebrow" id="ld-generate">
              Generate
            </p>
            <h2 className="ld-h2">Write what's missing.</h2>
            <p className="ld-body">
              All kinds of generators: transitions, intros, summaries, tables and diagrams, written from the text around them.
            </p>
          </div>
          {/* Three pages in a row under coloured title chips: the live one in the middle, the others set lower
              and running past the screen's edges. */}
          <div className="ld-gen-row">
            <div className="ld-gen-item gen-side">
              <span className="ld-case-tag blue">Tables</span>
              <div className="ld-gen-page gen-table">
                <LiveDemo content={GEN_TABLE_DOC} className="lv-gen" />
              </div>
            </div>
            <div className="ld-gen-item gen-mid">
              <span className="ld-case-tag ink">Transitions</span>
              <div className="ld-gen-page gen-transition">
                <LiveDemo content={GEN_DOC} script={GEN_SCRIPT} className="lv-gen" />
              </div>
            </div>
            <div className="ld-gen-item gen-side">
              <span className="ld-case-tag warm">Diagrams</span>
              <div className="ld-gen-page gen-figure">
                <LiveDemo content={GEN_DIAGRAM_DOC} className="lv-gen" />
              </div>
            </div>
          </div>
        </section>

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
          <h2 id="ld-final">Start your next document.</h2>
          <StartTab />
        </section>
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
