import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, FileText } from "lucide-react";
import { Faq } from "./components/Faq";
import { FlowDiagram, type Diagram } from "./StoryLanding";

const APP = "/app";

const CAUSES: Diagram = {
  label: "Debt, taxes, anger, revolution; a bad harvest feeds the anger",
  steps: ["Debt", "Taxes", "Anger", "1789"],
  side: "Bad harvest",
  down: null,
  back: 2,
  edge: "bread prices",
};

type Day = { day: string; time: string; h: string; p: string; visual: ReactNode };

function Doc({ title, children, chip }: { title: string; children: ReactNode; chip?: string }) {
  return (
    <div className="st-doc">
      <div className="bz-card-top">
        <FileText size={13} strokeWidth={1.75} />
        {title}
        {chip && (
          <span className="st-chip">
            <Check size={11} strokeWidth={2.5} /> {chip}
          </span>
        )}
      </div>
      <div className="st-doc-body">{children}</div>
    </div>
  );
}

const WEEK: Day[] = [
  {
    day: "Monday",
    time: "16:40",
    h: "Notes everywhere.",
    p: "A board photo, two lecture PDFs, half a page of scribbles. Drop all of it in.",
    visual: (
      <div className="st-pile">
        {[
          ["JPG", "board photo.jpg"],
          ["PDF", "lecture 6.pdf"],
          ["TXT", "my notes.txt"],
          ["PDF", "source.pdf"],
          ["TXT", "group chat.txt"],
        ].map(([ext, name], k) => (
          <span key={name} className="bz-file" style={{ ["--k" as string]: k }}>
            <i data-ext={ext}>{ext}</i>
            {name}
          </span>
        ))}
      </div>
    ),
  },
  {
    day: "Tuesday",
    time: "18:10",
    h: "A plan in five minutes.",
    p: "One point per paragraph, the evidence under each. You move things around until it's your argument.",
    visual: (
      <Doc title="Essay outline">
        <h5>Why did the French Revolution happen?</h5>
        <ol>
          <li>
            Money <small>war debt, empty treasury</small>
          </li>
          <li>
            Food <small>bread at a day's wages</small>
          </li>
          <li>
            Politics <small>no voice for the third estate</small>
          </li>
        </ol>
      </Doc>
    ),
  },
  {
    day: "Wednesday",
    time: "20:30",
    h: "The draft shows up. You edit it.",
    p: "Every sentence arrives as a suggestion. Keep it, change it, or bin it.",
    visual: (
      <Doc title="French Revolution essay">
        <p>
          <del>Basically the revolution kind of happened because of money problems and stuff.</del>{" "}
          <ins>The revolution began with an empty treasury and expensive bread.</ins>
        </p>
        <p className="st-muted">By 1788 the crown owed more than it could raise in taxes…</p>
      </Doc>
    ),
  },
  {
    day: "Thursday",
    time: "21:15",
    h: "Draw what you mean.",
    p: "Ask for the causes as a diagram. It lands in the essay, editable like any paragraph.",
    visual: (
      <Doc title="Causes of 1789">
        <FlowDiagram d={CAUSES} />
      </Doc>
    ),
  },
  {
    day: "Friday",
    time: "08:52",
    h: "Handed in. Eight minutes early.",
    p: "800 words, three causes, one diagram. Every line one you said yes to.",
    visual: (
      <Doc title="French Revolution essay" chip="Submitted">
        <p className="st-muted">800 words · 3 sources · 1 diagram</p>
        <div className="st-lines">
          <span />
          <span />
          <span />
          <span />
        </div>
      </Doc>
    ),
  },
];

const MAKE = [
  ["Essays", "From your notes, in your voice."],
  ["Cheat sheets", "A chapter in, one page out."],
  ["Diagrams", "Causes, cycles, timelines."],
  ["Lab reports", "Method, results, what it means."],
  ["Presentations", "The outline and the speaker notes."],
  ["Personal statements", "The story only you can tell, tightened."],
];

/** Students get a week, not a feature list: the page scrolls from Monday's mess to Friday's hand-in. */
export function StudentLanding({ editor, faq, final }: { editor: ReactNode; faq: [string, string][]; final: ReactNode }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const seen = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(Number((e.target as HTMLElement).dataset.i))),
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && seen.observe(el));
    return () => seen.disconnect();
  }, []);

  const d = WEEK[active];
  return (
    <div className="bz st">
      <section className="st-hero" aria-labelledby="st-h1">
        <span className="bz-tag">asert for students</span>
        <h1 id="st-h1">
          Due Friday.
          <br />
          <mark className="ld-ins">Done Thursday.</mark>
        </h1>
        <p>Turn your notes into the essay, one suggestion at a time. You decide what stays, so it's still your work.</p>
        <nav className="ld-footer-bar bz-ctas" aria-label="Get started">
          <a href="/pricing">Pricing</a>
          <a href={APP} className="accept">
            Start writing
          </a>
        </nav>
      </section>

      <div className="st-editor">{editor}</div>

      <section className="st-week" aria-labelledby="st-week">
        <h2 id="st-week" className="st-week-title">
          One essay, one week.
        </h2>
        <div className="st-week-body">
          <div className="st-clock" aria-live="polite">
            <ol className="st-days">
              {WEEK.map((x, i) => (
                <li key={x.day} className={i === active ? "on" : i < active ? "past" : ""}>
                  {x.day.slice(0, 3)}
                </li>
              ))}
            </ol>
            <p className="st-time">{d.time}</p>
            <h3 key={active}>{d.h}</h3>
            <p className="st-p">{d.p}</p>
          </div>
          <div className="st-panels">
            {WEEK.map((x, i) => (
              <div
                key={x.day}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                data-i={i}
                className={i === active ? "st-panel on" : "st-panel"}
                aria-hidden="true"
              >
                {x.visual}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="st-make" aria-labelledby="st-make">
        <h2 id="st-make">Whatever's due next.</h2>
        <ul>
          {MAKE.map(([h, p]) => (
            <li key={h}>
              <b>{h}</b>
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="st-offer" aria-labelledby="st-offer">
        <h2 id="st-offer">Free to start.</h2>
        <p>No card. $12 a month only if you need more edits.</p>
        <a className="bz-cta light" href={APP}>
          Start your essay
        </a>
      </section>

      <div className="bz-faq">
        <Faq items={faq} />
      </div>
      {final}
    </div>
  );
}
