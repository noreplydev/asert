import type { ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Faq } from "./components/Faq";
import { useSeo } from "./lib/seo";
import { StoryLanding } from "./StoryLanding";
import { StudentLanding } from "./StudentLanding";
import { STORIES } from "./stories";
import { NicheLanding } from "./NicheLanding";
import { NICHES } from "./niches";

const APP = "/app";

type Persona = {
  slug: string;
  /** Matches a landing CASES label, whose tinted card and mini page it reuses. */
  label: string;
  who: string;
  headline: string;
  intro: string;
  problem: string;
  answer: string;
  steps: { title: string; text: string }[];
  gains: { title: string; text: string }[];
  story: { when: string; text: string }[];
  cta: string;
  /** Who, as the page's own name: "asert for students". */
  audience: string;
  faq: [string, string][];
  /** Copy cut to a glance: set in display type instead of paragraphs. */
  short?: boolean;
};

// Placeholder copy, written to rank for each audience's own search terms.
export const PERSONAS: Persona[] = [
  {
    slug: "students",
    label: "Students",
    who: "For students",
    headline: "Essay due tomorrow? Done tonight.",
    intro: "Notes in. Draft out. You pick what stays.",
    problem: "9pm. Due tomorrow. Blank page.",
    answer: "Paste notes. Get a draft. Keep what's you.",
    steps: [
      { title: "Paste your notes", text: "Messy is fine." },
      { title: "Get a draft", text: "Outline first, then the rest." },
      { title: "Keep what's you", text: "Accept, tweak or bin." },
    ],
    gains: [
      { title: "Draft in 10 minutes", text: "No more blank page." },
      { title: "Still your essay", text: "You pick every line." },
      { title: "Sources stay put", text: "Quotes next to your points." },
    ],
    story: [
      { when: "19:30", text: "Notes in." },
      { when: "19:45", text: "Outline done." },
      { when: "21:10", text: "Draft fixed." },
      { when: "22:00", text: "Done. Bed." },
    ],
    cta: "Start your essay",
    short: true,
    audience: "students",
    faq: [
      ["Is this cheating?", "It suggests, you decide. Check your school's AI rules and be upfront."],
      ["Can it use my own notes?", "That's the point. The draft comes from your notes, not thin air."],
      ["Is it free?", "Yes: 3 documents and 50 edits a month. No card."],
    ],
  },
  {
    slug: "business",
    label: "Business",
    who: "For business",
    headline: "Business docs that get read, and get signed off.",
    intro:
      "Plans, memos, one-pagers and board updates drafted from your notes and numbers. Every change shows up as a suggestion, so what reaches the room is exactly what you meant to say.",
    problem:
      "The strategy is clear in your head, but the doc takes all week: three drafts, comments from five people, and a summary nobody agrees on before the meeting.",
    answer:
      "asert turns your bullet points and figures into a structured draft, then tightens it as suggestions you accept one by one. Numbers stay yours, the tone stays on brand, and the history shows who changed what.",
    steps: [
      { title: "Drop in notes and numbers", text: "Meeting notes, a spreadsheet export, last quarter's memo." },
      { title: "Draft the doc", text: "Summary, sections and a table built around your points." },
      { title: "Tighten and sign off", text: "Cut the filler, check every figure, accept line by line." },
    ],
    gains: [
      { title: "A day's doc in an hour", text: "From notes to a draft you can share before lunch." },
      { title: "Numbers you trust", text: "Every figure is checked by you before it lands." },
      { title: "Clear who changed what", text: "Every suggestion kept, so reviews stay honest." },
    ],
    story: [
      { when: "09:00", text: "Pastes notes from the planning call and Q3 numbers." },
      { when: "09:20", text: "Accepts a one-page plan with a summary and a budget table." },
      { when: "09:40", text: "Rejects a line that promised a launch date nobody agreed on." },
      { when: "10:00", text: "Shares the doc for sign-off before the leadership sync." },
    ],
    cta: "Start a business doc",
    audience: "business",
    faq: [
      ["What kind of business docs?", "Plans, memos, one-pagers, board updates, briefs and internal announcements."],
      ["Will it change my numbers?", "Never without you. Every figure arrives as a suggestion you accept or reject."],
      ["Can my team review it?", "On the Team plan, everyone works in the same doc and reviews suggestions together."],
    ],
  },
  // Hidden until these pages get their own story; restore to list them in the menu, footer and routes again.
  /*
  {
    slug: "freelancers",
    label: "Proposals",
    who: "For freelancers and agencies",
    headline: "Client proposals, pitched by Friday.",
    intro:
      "Go from bullet points to a proposal a client can sign: scope, budget and timeline drafted for you, with the filler cut and the commitments kept exactly as you mean them.",
    problem:
      "Every new client means rewriting the same proposal from scratch, and generic drafts promise things you never agreed to. One vague line can cost you the project.",
    answer:
      "asert drafts from your own bullet points and shows every word it changes. Hedges get cut, prices and dates stay yours, and nothing goes to the client you haven't read.",
    steps: [
      { title: "Start from bullet points", text: "Scope, deliverables and budget, in your shorthand." },
      { title: "Draft the full proposal", text: "Sections, timeline and pricing table written around them." },
      { title: "Cut the filler", text: "Weak phrasing struck through, firm commitments suggested in." },
    ],
    gains: [
      { title: "Send it the same day", text: "A complete proposal from a call's worth of notes." },
      { title: "Every promise checked", text: "You approve each line before it goes out." },
      { title: "Sounds like your studio", text: "Edits match your tone, not a template's." },
    ],
    story: [
      { when: "10:00", text: "Discovery call ends; eight bullet points in a new document." },
      { when: "10:20", text: "Accepts a draft with scope, a six-week timeline and a fixed price." },
      { when: "10:35", text: "Strikes \"basically try to\"; keeps \"with a fixed price\"." },
      { when: "11:00", text: "Exports the PDF and sends it before lunch." },
    ],
    cta: "Start a proposal",
    audience: "freelancers",
    faq: [
      ["Will it promise things I didn't agree to?", "It only suggests. Prices, dates and scope stay exactly as you write them until you accept a change."],
      ["Can I reuse past proposals?", "Start from an old proposal and let it adapt the scope and timeline to the new client."],
      ["Can I send a PDF?", "Export to PDF with tables and formatting intact, ready to send."],
    ],
  },
  {
    slug: "teams",
    label: "Reports",
    who: "For teams and operators",
    headline: "Reports whose summary writes itself.",
    intro:
      "Write the sections as the month goes, and let asert draft the executive summary from everything above it. Charts, highlights and numbers stay tied to the data you wrote.",
    problem:
      "The monthly report always gets written the night before, and the summary is the hardest part: condensing twenty pages into five lines nobody will misread.",
    answer:
      "asert reads the whole report and proposes the summary as a suggestion. You accept it line by line, so leadership reads exactly what the data says and nothing more.",
    steps: [
      { title: "Write as you go", text: "Each team adds its section during the month." },
      { title: "Draft the summary last", text: "The summary is proposed from everything above it." },
      { title: "Accept line by line", text: "Each highlight checked against the section it came from." },
    ],
    gains: [
      { title: "Done before the meeting", text: "The summary takes minutes, not an evening." },
      { title: "One source of truth", text: "Highlights stay consistent with the numbers below." },
      { title: "Reviewed together", text: "Teammates accept or reject suggestions in the same document." },
    ],
    story: [
      { when: "Day 1", text: "Template shared; each team writes its section through the month." },
      { when: "Day 28", text: "Signups chart added: five bars, October the tallest." },
      { when: "Day 30", text: "Summary proposed: \"Signups grew 21% over September.\" Accepted." },
      { when: "Day 31", text: "Report sent to leadership an hour before the review." },
    ],
    cta: "Start a report",
    audience: "teams",
    faq: [
      ["Can several people write the same report?", "On the Team plan, everyone works in the same document and reviews suggestions together."],
      ["Will the summary match the numbers?", "It's drafted from the sections below it and lands as a suggestion you check line by line."],
      ["How is Team priced?", "Team is priced for your team's size. Write to us and we'll set it up."],
    ],
  },
  */
];

const MORE = [
  "Blog posts",
  "Cover letters",
  "Grant applications",
  "Meeting notes",
  "Product docs",
  "Newsletters",
  "Theses",
  "Case studies",
  "Press releases",
  "Policies",
];

const FAQ: [string, string][] = [
  ["Is asert an AI writing tool?", "It's a document editor where AI writes at full speed, but every change arrives as a suggestion you accept or reject. Nothing reaches your page without you."],
  ["Can I use it for school work?", "Yes. Because you review every change, what you hand in is text you've read and chosen. Check your course's rules on AI assistance."],
  ["Does it work for long documents?", "Yes. Papers, reports and theses keep their structure, tables and figures, and the full change history stays with the document."],
  ["Can my team review suggestions together?", "On the Team plan, everyone works in the same document and accepts or rejects suggestions together."],
  ["What can I export?", "PDF and Markdown, with tables, figures and formatting intact."],
];

type Visuals = Record<string, { tone: string; page: ReactNode }>;

function faqLd(items: [string, string][]) {
  return {
    "@type": "FAQPage",
    mainEntity: items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

function CaseVisual({ visuals, label }: { visuals: Visuals; label: string }) {
  return (
    <div className={`ld-case ${visuals[label].tone}`} aria-hidden="true">
      <div className="ld-case-page">{visuals[label].page}</div>
    </div>
  );
}

/** One audience's own landing: its story told end to end, then the others. */
export function ForPage({ slug, visuals, hero, final }: { slug: string; visuals: Visuals; hero?: ReactNode; final: ReactNode }) {
  const p = PERSONAS.find((x) => x.slug === slug) ?? PERSONAS[0];
  const niche = NICHES[p.slug];
  const headline = niche ? `${niche.h1[0]} ${niche.h1[1]}` : p.headline;
  const title = `asert for ${p.audience}: ${headline.replace(/\.$/, "")}`;
  useSeo({
    title,
    description: p.intro,
    path: `/for/${p.slug}`,
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", name: title, description: p.intro },
        {
          "@type": "HowTo",
          name: `${p.cta} with asert`,
          step: p.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.text })),
        },
        faqLd(p.faq),
      ],
    },
  });
  if (p.slug === "students") return <StudentLanding editor={hero} faq={p.faq} final={final} />;
  const story = STORIES[p.slug];
  if (story) return <StoryLanding story={story} editor={hero} faq={p.faq} final={final} />;
  if (niche) return <NicheLanding niche={niche} faq={p.faq} hero={hero} final={final} />;
  return (
    <>
      <article className={p.short ? "ld-page ld-uc-story short" : "ld-page ld-uc-story"} aria-labelledby="ld-for">
        <div className="ld-uc-top ld-for-hero">
          <div>
            <span className="ld-case-tag">asert for {p.audience}</span>
            <h1 id="ld-for">{p.headline}</h1>
            <p className="ld-uc-text">{p.intro}</p>
            <a className="ld-uc-cta" href={APP}>
              {p.cta}
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
          <CaseVisual visuals={visuals} label={p.label} />
        </div>

        <div className="ld-uc-pair">
          <div>
            <h2>The problem</h2>
            <p>{p.problem}</p>
          </div>
          <div>
            <h2>With asert</h2>
            <p>{p.answer}</p>
          </div>
        </div>

        <div className="ld-uc-grid">
          <div>
            <h2>How it goes</h2>
            <ol className="ld-uc-steps">
              {p.steps.map((s, n) => (
                <li key={s.title}>
                  <span>{n + 1}</span>
                  <div>
                    <strong>{s.title}</strong>
                    <p>{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h2>A day with it</h2>
            <ol className="ld-uc-story-line">
              {p.story.map((b) => (
                <li key={b.when}>
                  <time>{b.when}</time>
                  <p>{b.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <ul className="ld-uc-gains">
          {p.gains.map((g) => (
            <li key={g.title}>
              <Check size={16} strokeWidth={2} aria-hidden="true" />
              <strong>{g.title}</strong>
              <p>{g.text}</p>
            </li>
          ))}
        </ul>

        <Faq items={p.faq} />

        <nav className="ld-for-others" aria-label="asert for others">
          <h2>asert is also for</h2>
          <ul>
            {PERSONAS.filter((x) => x.slug !== p.slug).map((x) => (
              <li key={x.slug}>
                <a href={`/for/${x.slug}`}>
                  {x.audience}
                  <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </article>
      {final}
    </>
  );
}
