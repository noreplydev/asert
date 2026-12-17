import type { Script } from "./components/LiveDemo";
import type { DemoScript } from "./components/NotesDropDemo";

/** A run of text; `ins` marks the part the AI suggested. */
export type Run = { text: string; ins?: boolean };

type Flip = { h2: string; label: string; notes: string[]; para: Run[] };

export type Niche = {
  tag: string;
  /** Headline, then the part in the add mark. */
  h1: [string, string];
  sub: string;
  cta: string;
  ctaNote: string;
  /** The hero's real editor: a document and the edits replayed into it, as on the landing. */
  editor: { title: string; doc: string; script: Script[] };
  demo: DemoScript;
  flip: Flip;
  /** A second notes-to-text flip, for the other doc this audience writes. */
  report?: Flip;
  /** Show the thesis (doc and chat in two tabs) in place of `versus`. */
  why?: boolean;
  versus: { h2: string; them: string; us: string; rows: [string, string][] };
  clock: { h2: string; items: { at: string; what: string }[] };
  stickers: { h2: string; items: string[] };
  offer: { big: string; line: string; cta: string; href?: string };
};

// Placeholder copy, one landing per audience: each block a glance, never a paragraph.
export const NICHES: Record<string, Niche> = {
  students: {
    tag: "asert for students",
    h1: ["Due Friday.", "Done Thursday."],
    sub: "Notes in. Draft out. You pick what stays.",
    cta: "Start your essay",
    ctaNote: "Free · no card",
    editor: {
      title: "French Revolution essay",
      doc: [
        "<h1>Why did the French Revolution happen?</h1>",
        "<p>Basically the French Revolution kind of happened because France had a lot of money problems and people were really angry about it and stuff.</p>",
        "<table><tbody>",
        "<tr><th><p>Cause</p></th><th><p>Evidence</p></th></tr>",
        "<tr><td><p>Debt</p></td><td><p>France owed loads of money from wars and things like that</p></td></tr>",
        "<tr><td><p>Bread</p></td><td><p>A loaf cost a day's wages after the 1788 harvest</p></td></tr>",
        "<tr><td><p>Politics</p></td><td><p>The Estates-General met for the first time since 1614</p></td></tr>",
        "</tbody></table>",
      ].join(""),
      script: [
        { block: 1, next: "<p>The French Revolution began with an empty treasury and expensive bread, and the anger they caused.</p>" },
        { block: 2, cell: { row: 1, col: 1 }, next: "<p>War debt the crown could only pay through taxes</p>" },
      ],
    },
    demo: {
      file: "history-essay.asert",
      meta: "History · Essay · Due tomorrow 9:00",
      ext: ".jpg",
      sources: [
        { title: "Causes", lines: ["France broke!!", "war debt → taxes", "nobles pay 0 ??"] },
        { title: "1788", lines: ["bad harvest", "bread = 1 day wage", "riots in Paris"] },
        { title: "1789", lines: ["Estates-General", "1st since 1614", "Bastille 14 July"] },
      ],
      title: "Why did the French Revolution happen?",
      paragraphs: [
        "By 1789 France was broke. Years of war had left a debt the crown could only pay through taxes, and the nobles paid none.",
        "A bad harvest in 1788 pushed bread to a whole day's wages. Hungry crowds filled the streets of Paris.",
        "When the Estates-General met for the first time since 1614, that anger finally had a room. Within weeks, the Bastille fell.",
      ],
    },
    flip: {
      h2: "Your messy notes. Your essay.",
      label: "Notes",
      notes: ["france broke (debt from wars!!)", "bread = 1 day wage ??", "estates general 1789 — 1st since 1614", "tennis court oath → check date", "ideas > the republic itself"],
      para: [
        { text: "By 1789 France was broke. " },
        { text: "Bread cost a whole day's wages", ins: true },
        { text: ", and the Estates-General met for the first time since 1614. " },
        { text: "Its ideas would outlive the republic it founded.", ins: true },
      ],
    },
    versus: {
      h2: "Not another chatbot.",
      them: "A chatbot",
      us: "asert",
      rows: [
        ["A wall of text", "Changes, one at a time"],
        ["Sounds like a robot", "Sounds like you"],
        ["Can't explain it", "You picked every line"],
      ],
    },
    clock: {
      h2: "Tonight, hour by hour.",
      items: [
        { at: "19:30", what: "Notes in" },
        { at: "19:45", what: "Outline done" },
        { at: "21:10", what: "Draft fixed" },
        { at: "22:00", what: "Done. Bed." },
      ],
    },
    stickers: {
      h2: "Any assignment.",
      items: ["History essay", "Lab report", "Book review", "Lit analysis", "Personal statement", "Thesis chapter", "Debate prep", "Presentation script", "Case study", "Reflection"],
    },
    offer: { big: "$0", line: "unlimited documents · 50 edits a month · no card", cta: "Start your essay" },
  },

  business: {
    tag: "asert for business",
    h1: ["Skip the meeting.", "Send the doc."],
    sub: "Notes and numbers in. A clear doc out. Every line signed off by you.",
    cta: "Start a business doc",
    ctaNote: "Free to start · no card",
    editor: {
      title: "Q4 plan",
      doc: [
        "<h1>Q4 plan</h1>",
        "<p>We were thinking that maybe this quarter we could possibly try to launch in a couple of new markets and also look at making onboarding faster if budget allows.</p>",
        "<table><tbody>",
        "<tr><th><p>Goal</p></th><th><p>Owner and date</p></th></tr>",
        "<tr><td><p>Launch Spain</p></td><td><p>Probably ops, sometime around October if things go well</p></td></tr>",
        "<tr><td><p>Launch Mexico</p></td><td><p>Sales, November</p></td></tr>",
        "<tr><td><p>One-day onboarding</p></td><td><p>Product, December</p></td></tr>",
        "</tbody></table>",
      ].join(""),
      script: [
        { block: 1, next: "<p>This quarter we launch in Spain and Mexico and cut onboarding to one day, on a flat budget.</p>" },
        { block: 2, cell: { row: 1, col: 1 }, next: "<p>Ops, October</p>" },
      ],
    },
    demo: {
      file: "q4-plan.asert",
      meta: "Plan · Leadership sync · Monday 10:00",
      ext: ".pdf",
      sources: [
        { title: "Call notes", lines: ["2 new markets?", "onboarding too slow", "budget flat"] },
        { title: "Q3 numbers", lines: ["revenue +18%", "churn 4.1%", "CAC €210"] },
        { title: "Old memo", lines: ["Q3 goals", "3 of 4 hit", "ES launch slipped"] },
      ],
      title: "Q4 plan: two markets, one-day onboarding",
      paragraphs: [
        "Q3 closed with revenue up 18% and churn at 4.1%. We hit three of our four goals; the Spain launch slipped to Q4.",
        "This quarter we launch in Spain and Mexico, and cut onboarding from five days to one, on a flat budget.",
        "Ops owns the Spain launch in October; Sales owns Mexico in November. Progress is reviewed every second Monday.",
      ],
    },
    flip: {
      h2: "Your call notes. A doc people sign off.",
      label: "Call notes",
      notes: ["2 markets — ES + MX?", "onboarding 5 days → 1??", "budget: flat", "who owns ES launch → ops", "review cadence?"],
      para: [
        { text: "This quarter we " },
        { text: "launch in Spain and Mexico", ins: true },
        { text: " and cut onboarding from five days to one, " },
        { text: "on a flat budget.", ins: true },
      ],
    },
    versus: {
      h2: "Not another doc nobody reads.",
      them: "The usual way",
      us: "asert",
      rows: [
        ["Three drafts, five commenters", "One draft, every change visible"],
        ["Numbers drift between versions", "Every figure checked by you"],
        ["Ready the night before", "Ready by Friday"],
      ],
    },
    clock: {
      h2: "One morning, one finished doc.",
      items: [
        { at: "09:00", what: "Notes and numbers in" },
        { at: "09:20", what: "Plan drafted" },
        { at: "09:40", what: "Promises checked" },
        { at: "10:00", what: "Shared for sign-off" },
      ],
    },
    stickers: {
      h2: "Any business doc.",
      items: ["Quarterly plan", "Board update", "One-pager", "Strategy memo", "Product brief", "Investor update", "Internal announcement", "OKRs", "Post-mortem", "Budget proposal"],
    },
    offer: { big: "$12", line: "per month · 400 edits · cancel any time", cta: "Start with Pro", href: "/pricing" },
  },

  freelancers: {
    tag: "asert for freelancers",
    h1: ["Proposal due Friday?", "Sent before lunch."],
    sub: "Bullet points in. Proposals and reports your clients sign off. Every promise yours.",
    cta: "Start a proposal",
    ctaNote: "Free · no card",
    editor: {
      title: "Acme proposal",
      doc: [
        "<h1>Website redesign proposal</h1>",
        "<p>We would basically try to rebuild your website over the next few weeks or so and hopefully launch it at some point before the holidays.</p>",
        "<table><tbody>",
        "<tr><th><p>Phase</p></th><th><p>What you get</p></th></tr>",
        "<tr><td><p>Design</p></td><td><p>Some designs for the main pages, more or less, depending on time</p></td></tr>",
        "<tr><td><p>Build</p></td><td><p>Eight pages on a CMS your team can edit</p></td></tr>",
        "<tr><td><p>Launch</p></td><td><p>Live before the holidays, with a week of support</p></td></tr>",
        "</tbody></table>",
      ].join(""),
      script: [
        { block: 1, next: "<p>We will rebuild acme.com in six weeks, for a fixed price, and launch before the holidays.</p>" },
        { block: 2, cell: { row: 1, col: 1 }, next: "<p>Designs for all eight pages, two rounds of review</p>" },
      ],
    },
    demo: {
      file: "redesign-proposal.asert",
      meta: "Proposal · Acme website · Send by Friday",
      ext: ".txt",
      sources: [
        { title: "Call", lines: ["site is slow", "wants launch < xmas", "budget ~20k"] },
        { title: "Scope", lines: ["8 pages", "CMS", "no e-commerce"] },
        { title: "Team", lines: ["me: design", "Ana: dev", "6 weeks"] },
      ],
      title: "Website redesign: six weeks, fixed price",
      paragraphs: [
        "We will rebuild acme.com in six weeks, with a fixed price and a launch before the holidays.",
        "The scope covers eight pages on a CMS your team can edit. E-commerce stays out of this phase.",
        "Design and development run in parallel, with a review with you at the end of every second week.",
      ],
    },
    flip: {
      h2: "Your bullet points. A signed proposal.",
      label: "Discovery call",
      notes: ["site slow, looks old", "launch before xmas!!", "budget ~20k", "8 pages + CMS", "no shop for now"],
      para: [
        { text: "We will " },
        { text: "rebuild acme.com in six weeks", ins: true },
        { text: ", " },
        { text: "with a fixed price", ins: true },
        { text: " and a launch before the holidays." },
      ],
    },
    report: {
      h2: "Month's work in. A report they read.",
      label: "October notes",
      notes: ["organic +21% (best yr)", "8 pages live", "bounce 61 → 44%", "paid social meh, −6%", "nov: blog + SEO"],
      para: [
        { text: "October was " },
        { text: "the best month of the year", ins: true },
        { text: ": organic traffic grew 21% and " },
        { text: "bounce fell from 61% to 44%", ins: true },
        { text: " on the new pages." },
      ],
    },
    why: true,
    versus: {
      h2: "Not another template.",
      them: "A template",
      us: "asert",
      rows: [
        ["Generic filler", "Your scope, your words"],
        ["Promises you never made", "Every line approved by you"],
        ["Two hours of copy-paste", "Sent before lunch"],
      ],
    },
    clock: {
      h2: "One call, one proposal.",
      items: [
        { at: "10:00", what: "Call ends" },
        { at: "10:20", what: "Draft in" },
        { at: "10:35", what: "Filler cut" },
        { at: "11:00", what: "Sent" },
      ],
    },
    stickers: {
      h2: "Anything a client reads.",
      items: ["Proposal", "Monthly report", "Statement of work", "Quote", "Status update", "Case study", "Project brief", "Contract draft", "Pitch deck script", "Retrospective"],
    },
    offer: { big: "$12", line: "per month · less than one billable hour", cta: "Start with Pro", href: "/pricing" },
  },

  teams: {
    tag: "asert for teams",
    h1: ["Monthly report?", "Summary writes itself."],
    sub: "Everyone writes their part. The summary drafts itself. You review it together.",
    cta: "Talk to us",
    ctaNote: "Priced for your team",
    editor: {
      title: "October report",
      doc: [
        "<h1>October report</h1>",
        "<p>Overall October was a pretty good month in general for most of the teams, with lots of things going on and a number of good results across the board.</p>",
        "<table><tbody>",
        "<tr><th><p>Team</p></th><th><p>Highlight</p></th></tr>",
        "<tr><td><p>Growth</p></td><td><p>Signups went up quite a lot compared to the previous month</p></td></tr>",
        "<tr><td><p>Support</p></td><td><p>Tickets down 12%, satisfaction at 94</p></td></tr>",
        "<tr><td><p>Product</p></td><td><p>Three releases, including tables</p></td></tr>",
        "</tbody></table>",
      ].join(""),
      script: [
        { block: 1, next: "<p>Signups grew 21% in October, our best month this year, while support tickets fell 12%.</p>" },
        { block: 2, cell: { row: 1, col: 1 }, next: "<p>Signups up 21% over September</p>" },
      ],
    },
    demo: {
      file: "october-report.asert",
      meta: "Report · October · Leadership review",
      ext: ".md",
      sources: [
        { title: "Growth", lines: ["signups +21%", "best month YTD", "SEO up"] },
        { title: "Support", lines: ["tickets −12%", "CSAT 94", "1st reply 2h"] },
        { title: "Product", lines: ["3 releases", "tables shipped", "bugs −30%"] },
      ],
      title: "October in one paragraph",
      paragraphs: [
        "Signups grew 21% over September, the best month this year, led by search.",
        "Support tickets fell 12% while satisfaction held at 94. First replies now take two hours.",
        "Product shipped three releases, including tables, and open bugs dropped by almost a third.",
      ],
    },
    flip: {
      h2: "Everyone's sections. One summary.",
      label: "Team sections",
      notes: ["growth: signups +21%", "support: tickets −12%", "csat 94 (flat)", "product: 3 releases", "bugs −30%!!"],
      para: [
        { text: "Signups grew 21% over September, " },
        { text: "the best month this year", ins: true },
        { text: ", while support tickets fell 12%. " },
        { text: "Product shipped three releases.", ins: true },
      ],
    },
    versus: {
      h2: "Not another doc by committee.",
      them: "The usual way",
      us: "asert",
      rows: [
        ["Summary written last, at midnight", "Summary drafted from every section"],
        ["Comments buried in threads", "Suggestions reviewed in place"],
        ["Numbers that don't match", "Highlights checked against the source"],
      ],
    },
    clock: {
      h2: "One month, one report.",
      items: [
        { at: "Day 1", what: "Template shared" },
        { at: "Day 28", what: "Sections in" },
        { at: "Day 30", what: "Summary drafted" },
        { at: "Day 31", what: "Sent, on time" },
      ],
    },
    stickers: {
      h2: "Any doc a team writes together.",
      items: ["Monthly report", "Weekly update", "Quarterly review", "Handbook", "Runbook", "Release notes", "RFC", "Onboarding guide", "Meeting notes", "Retrospective"],
    },
    offer: { big: "Custom", line: "for your team's size · shared docs · priority support", cta: "Talk to us", href: "mailto:syn@creators.industries?subject=asert%20for%20teams" },
  },
};
