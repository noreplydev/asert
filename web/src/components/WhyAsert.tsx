import { type ReactNode, useEffect, useRef } from "react";
import { Check, ChevronDown, CornerDownLeft, Sparkles, X } from "lucide-react";

type Side = { verdict: string; scene: ReactNode };
type Pain = { title: string; line: string; today: Side; asert: Side };

/** A window as the scenes draw one: three dots and a title. */
const Win = ({ title, className = "", children }: { title: string; className?: string; children: ReactNode }) => (
  <div className={`ld-why-win ${className}`}>
    <div className="ld-why-win-bar">
      <i />
      <i />
      <i />
      <span>{title}</span>
    </div>
    <div className="ld-why-win-body">{children}</div>
  </div>
);

/** The review chip as the editor draws it, at rest. */
const Chip = () => (
  <span className="ld-why-chip" aria-hidden="true">
    <X size={13} strokeWidth={2.5} />
    <Check size={13} strokeWidth={2.5} className="ok" />
    <ChevronDown size={13} strokeWidth={2.5} />
  </span>
);

const PAINS: Pain[] = [
  {
    title: "The copy-paste loop",
    line: "Copy from the doc, paste in the chat, copy the answer back. Again, for every change.",
    today: {
      verdict: "Copy, paste, repeat ×12",
      scene: (
        <div className="ld-why-loop">
          <Win title="Proposal.docx">
            <p>
              <mark className="ld-why-picked">We hope to launch at some point.</mark>
            </p>
          </Win>
          <span className="ld-why-trip">
            <i>
              copy <b>→</b>
            </i>
            <i>
              <b>←</b> paste
            </i>
          </span>
          <Win title="AI chat">
            <p className="ld-why-msg">We will launch before the holidays.</p>
          </Win>
        </div>
      ),
    },
    asert: {
      verdict: "Changed right on the page",
      scene: (
        <Win title="Website redesign">
          <p className="ld-why-marked">
            <del>We hope to launch at some point.</del> <ins>We will launch before the holidays.</ins>
          </p>
          <span className="ld-why-ask">
            <Sparkles size={13} strokeWidth={2} />
            Make it firmer
            <CornerDownLeft size={13} strokeWidth={2} />
          </span>
        </Win>
      ),
    },
  },
  {
    title: "Tables that break",
    line: "The chat answers in pipes and dashes. You rebuild the table by hand, cell by cell.",
    today: {
      verdict: "Pipes and dashes",
      scene: (
        <Win title="Proposal.docx">
          <h4>Budget</h4>
          {/* Proportional type, as a paste lands in a doc: the columns never line up. */}
          <p className="ld-why-pipes">
            | Phase | Weeks | Price |<br />
            |--------|-------|--------|<br />
            | Design | 2 | $4,000 |<br />| Build | 3 | $9,500 |
          </p>
        </Win>
      ),
    },
    asert: {
      verdict: "A real table",
      scene: (
        <Win title="Website redesign">
          <h4>Budget</h4>
          <table className="ld-why-table">
            <thead>
              <tr>
                <th>Phase</th>
                <th>Weeks</th>
                <th>Price</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Design</td>
                <td>2</td>
                <td>$4,000</td>
              </tr>
              <tr>
                <td>Build</td>
                <td>3</td>
                <td>$9,500</td>
              </tr>
            </tbody>
          </table>
        </Win>
      ),
    },
  },
  {
    title: "Edits you can't see",
    line: "Connect an agent and it rewrites the doc in place. To find what it touched, you reread all of it.",
    today: {
      verdict: "Which line changed?",
      scene: (
        <Win title="Proposal.docx">
          <p className="ld-why-banner">Agent edited this document</p>
          <p>Budget: $13,500, fixed.</p>
          <p>Launch before the holidays.</p>
          <p>A week of support.</p>
        </Win>
      ),
    },
    asert: {
      verdict: "Every change marked",
      scene: (
        <Win title="Website redesign">
          <p className="ld-why-banner blue">Agent proposed 2 changes</p>
          <p className="ld-why-marked">
            Budget: <del>around $12k</del> <ins>$13,500, fixed</ins>.
          </p>
          <p>Launch before the holidays.</p>
          <p className="ld-why-marked">
            <ins>A week of support.</ins>
            <Chip />
          </p>
        </Win>
      ),
    },
  },
];

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** The site bar's height: the heading pins under it. */
const BAR = 48;

/** The thesis: how writing a doc with AI goes wrong today, each pain set against asert. */
export function WhyAsert() {
  const list = useRef<HTMLUListElement>(null);
  const head = useRef<HTMLDivElement>(null);
  // Stages pin right under the pinned heading, and the heading lets go as the last stage arrives, so both
  // heights have to be measured.
  useEffect(() => {
    const h = head.current;
    const ul = list.current;
    const last = ul?.lastElementChild as HTMLElement | null;
    if (!h || !ul || !last) return;
    const ro = new ResizeObserver(() => {
      ul.style.setProperty("--why-top", `${h.offsetHeight + BAR + 8}px`);
      ul.parentElement!.parentElement!.style.setProperty("--why-last", `${last.offsetHeight}px`);
    });
    ro.observe(h);
    ro.observe(last);
    return () => ro.disconnect();
  }, []);
  // A stage after the first comes in (fades up from smaller) on its way up to the stage above, then sinks back
  // (smaller, dimmer) by how far the next one has covered it. Off where stages don't pin.
  useEffect(() => {
    const stages = [...(list.current?.children ?? [])] as HTMLElement[];
    let frame = 0;
    const update = () => {
      frame = 0;
      const pinned = getComputedStyle(stages[0]).position === "sticky";
      const pin = parseFloat(getComputedStyle(stages[0]).top);
      stages.forEach((el, i) => {
        if (!pinned) {
          el.style.transform = el.style.opacity = "";
          return;
        }
        const a = el.getBoundingClientRect();
        const next = stages[i + 1];
        const covered = next ? clamp(1 - (next.getBoundingClientRect().top - a.top) / a.height) : 0;
        // From the moment it enters the screen, fully in well before it reaches the stage above, so it
        // covers that stage opaque rather than ghosting over it.
        const meet = pin + (stages[i - 1]?.getBoundingClientRect().height ?? 0);
        const run = Math.max(1, (innerHeight - meet) * 0.4);
        const shown = i === 0 ? 1 : clamp((innerHeight - a.top) / run);
        el.style.transform = `scale(${(0.94 + 0.06 * shown) * (1 - 0.05 * covered)})`;
        // Covered to zero: the gap between a stage's two cards would show the one beneath.
        el.style.opacity = String(shown * (1 - covered));
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll);
    return () => {
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <section className="ld-split stacked" id="why" aria-labelledby="ld-why">
      <div className="ld-why-track">
      <div className="ld-split-copy ld-why-head" ref={head}>
        <p className="ld-eyebrow" id="ld-why">
          Why asert
        </p>
        <h2 className="ld-h2">Copy, paste, ask again.</h2>
        <p className="ld-body">Writing with AI today means a doc in one tab, a chat in the other, and you carrying text between them.</p>
      </div>
      <ul className="ld-why" ref={list}>
        {PAINS.map((p) => (
          <li key={p.title} className="ld-why-stage" aria-label={`${p.title}: ${p.line}`}>
            {(["today", "asert"] as const).map((k) => (
              <div key={k} className={`ld-why-side ${k}`}>
                <p className="ld-why-verdict">
                  {k === "today" ? <X size={18} strokeWidth={3} /> : <Check size={18} strokeWidth={3} />}
                  {p[k].verdict}
                </p>
                <div className="ld-why-scene" aria-hidden="true">
                  {p[k].scene}
                </div>
              </div>
            ))}
          </li>
        ))}
      </ul>
      </div>
      <div className="ld-why-tail" aria-hidden="true" />
    </section>
  );
}
