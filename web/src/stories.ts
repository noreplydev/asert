import type { Story } from "./StoryLanding";

/** Pages that left the shared niche template, keyed by /for/<slug>. */
export const STORIES: Record<string, Story> = {
  business: {
    tag: "asert for business",
    h1: ["Not the", "first draft.", "Write the", "doc."],
    sub: "The AI turns your notes into a proposal, report or brief. You review it change by change.",
    hero: {
      channel: "q4-planning",
      thread: [
        { who: "Marta", text: "can we sync on Q4 before Monday?" },
        { who: "Leo", text: "spain in oct? or nov, not sure" },
        { who: "Ana", text: "onboarding is still 3 days fwiw" },
        { who: "Marta", text: "budget stays flat right??" },
      ],
      brief: "Turn this thread into the Q4 plan.",
      doc: { title: "Q4 plan", points: ["Spain launches in October", "Mexico follows in November", "Onboarding drops to one day"] },
    },
    work: {
      h2: "Put the week's writing to work.",
      items: [
        {
          h: "Brief it and move on.",
          p: "Say what the doc is for and who reads it. A clear first draft lands as suggestions you accept or reject.",
          brief: "Turn this week's notes into the Q4 plan for Monday. One page.",
          doc: { title: "Q4 plan", lead: "Summary", points: ["Spain launches in October", "Mexico follows in November", "Onboarding drops to one day"], rows: [["Owner", "Ops, Sales, Product"], ["Budget", "Flat"]] },
        },
        {
          h: "Walk into every meeting prepared.",
          p: "One page with the context, the numbers and the decision you need, before anyone opens the calendar invite.",
          brief: "Prep me for the pricing review: where we are and what we need to decide.",
          doc: { title: "Pricing review brief", lead: "Decision needed", points: ["Keep Pro at $12 or move to $15", "Churn is flat at 2.1% since July", "Packs cover 18% of revenue"] },
        },
        {
          h: "Report the week in one page.",
          p: "Scattered updates in, one report out. Numbers stay exact, opinions stay labelled.",
          brief: "Write the weekly update from these four team notes.",
          doc: { title: "Week 42 update", lead: "Highlights", points: ["Shipped tables", "41 tickets closed", "Spain moved up a week"], rows: [["Signups", "+21%"], ["Tickets", "−12%"]] },
        },
        {
          h: "Send proposals that close.",
          p: "Scope, price and dates in plain words. No “we hope to”, no “around”.",
          brief: "Tighten this proposal for Acme. Fixed price, six weeks.",
          doc: { title: "Acme proposal", lead: "What you get", points: ["Onboarding in one day", "Six weeks, fixed price", "Launch before the holidays"] },
        },
      ],
    },
    band: "Vague in. Decided out.",
    deliverables: {
      h2: "Create today's deliverables.",
      rows: [
        {
          h: "Create and edit documents.",
          p: "Plans, board updates, proposals, post-mortems and reports, from your notes and numbers.",
          files: [["PDF", "Q3 results.pdf"], ["CSV", "pipeline.csv"], ["DOC", "team notes.doc"], ["PDF", "board deck.pdf"]],
          doc: { title: "Q3 review", lead: "Executive summary", body: "Revenue grew 28% year over year, beating plan by $4.2M. Three of five bets are on track; the Mexico launch is two weeks behind on hiring." },
        },
        {
          h: "Rewrite what's already there.",
          p: "Open last quarter's doc and ask for this quarter's. Every change shows as a suggestion, so nothing moves without you.",
          files: [["DOC", "Q3 plan.doc"], ["TXT", "feedback.txt"]],
          doc: { title: "Q4 plan", lead: "What changed", body: "Spain moves up to October. Onboarding drops from three days to one. Budget stays flat; hiring shifts to sales." },
        },
        {
          h: "Draw the diagram too.",
          p: "Processes, org charts and flows come out as diagrams inside the doc, editable like any other block.",
          files: [["TXT", "sales process.txt"], ["CSV", "deals.csv"]],
          doc: {
            title: "Sales process",
            lead: "From lead to signed",
            diagram: { label: "Lead, demo, proposal, signed; a lost deal loops back to nurture", steps: ["Lead", "Demo", "Proposal", "Signed"], side: "Nurture", down: 2, back: 0, edge: "lost" },
          },
        },
      ],
    },
    docs: {
      kicker: "Every doc the week needs",
      h2: "Pick one. Watch it get specific.",
      items: [
        { name: "Weekly update", before: "Things are generally moving along okay and the team is working hard on lots of stuff.", after: "Shipped tables, closed 41 tickets, and moved the Spain launch up a week." },
        { name: "Board update", before: "Revenue was kind of up this quarter, mostly thanks to some bigger deals we managed to close.", after: "Revenue grew 18% this quarter, led by three enterprise deals." },
        { name: "Post-mortem", before: "There was a bit of an outage on Tuesday that lasted a while and some customers noticed.", after: "Checkout was down 47 minutes on Tuesday; 312 customers saw errors." },
        { name: "Offer letter", before: "We'd be really happy if you could maybe join us at some point next month.", after: "We're offering you the role of Head of Ops, starting March 3." },
        { name: "Proposal", before: "We think we could probably help you improve your onboarding in a few weeks or so.", after: "We'll cut your onboarding to one day in six weeks, at a fixed price." },
      ],
    },
    numbers: [
      ["1", "doc instead of four meetings"],
      ["20 min", "to a first draft you'd send"],
      ["0", "lines you didn't sign off"],
    ],
    sign: {
      h2: "Nothing ships until you say so.",
      p: "Every change arrives as a suggestion. Accept what's right, reject what isn't, and the doc stays yours.",
      review: [
        { del: "We hope to maybe", ins: "We will", ok: true },
        { del: "a couple of markets", ins: "Spain and Mexico", ok: true },
        { del: "if budget allows", ins: "on a flat budget", ok: false },
      ],
    },
    offer: "$12 a month. Less than one meeting costs.",
  },

};
