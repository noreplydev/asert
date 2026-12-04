import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, FileText, X } from "lucide-react";
import { Faq } from "./components/Faq";

const APP = "/app";

type Doc = { title: string; lead: string; points: string[]; rows?: [string, string][] };
export type Diagram = { label: string; steps: string[]; side: string; down: number | null; back: number; edge: string };

export type Story = {
  tag: string;
  h1: [string, string, string, string];
  sub: string;
  hero: { channel: string; thread: { who: string; text: string }[]; brief: string; doc: { title: string; points: string[] } };
  work: { h2: string; items: { h: string; p: string; brief: string; doc: Doc }[] };
  band: string;
  deliverables: { h2: string; rows: { h: string; p: string; files: string[][]; doc: { title: string; lead: string; body?: string; diagram?: Diagram } }[] };
  docs: { kicker: string; h2: string; items: { name: string; before: string; after: string }[] };
  numbers: string[][];
  sign: { h2: string; p: string; review: { del: string; ins: string; ok: boolean }[] };
  offer: string;
  /** Visual accent on top of the shared layout, e.g. "students". */
  theme?: string;
};

// Thread messages land one by one, then the brief, the wire, the doc, the approval; then it loops.
const STEPS = [700, 700, 700, 900, 900, 500, 1300, 3200];

function HeroCanvas({ hero }: { hero: Story["hero"] }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return void setStep(STEPS.length - 1);
    const t = window.setTimeout(() => setStep((s) => (s + 1) % STEPS.length), STEPS[step]);
    return () => clearTimeout(t);
  }, [step]);
  const on = (n: number) => (step >= n ? " in" : "");
  return (
    <div className="bz-canvas bz-hero-canvas" aria-hidden="true">
      <div className="bz-chat">
        <div className="bz-chat-top"># {hero.channel}</div>
        {hero.thread.map((m, i) => (
          <div key={i} className={"bz-msg" + on(i)}>
            <span className="bz-ava">{m.who[0]}</span>
            <div>
              <b>{m.who}</b>
              {m.text}
            </div>
          </div>
        ))}
      </div>
      <div className={"bz-brief bz-hero-brief" + on(4)}>{hero.brief}</div>
      <span className={"bz-wire bz-hero-wire" + on(5)} />
      <div className={"bz-card bz-hero-card" + on(6)}>
        <div className="bz-card-top">
          <FileText size={13} strokeWidth={1.75} />
          {hero.doc.title}
        </div>
        <div className="bz-card-body">
          <h5>Summary</h5>
          <ul>
            {hero.doc.points.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <span className={"bz-ok" + on(7)}>
            <Check size={12} strokeWidth={2.5} /> Approved by you
          </span>
        </div>
      </div>
    </div>
  );
}

const cx = (i: number) => 34 + i * 74;

/** Four steps in a row, plus one side node: either a branch off `down` that loops back, or an input feeding `back`. */
export function FlowDiagram({ d }: { d: Diagram }) {
  const last = d.steps.length - 1;
  const backPath = d.down === null ? `M${cx(d.back)} 98 V54` : `M152 115 H${cx(d.back)} V54`;
  return (
    <svg className="bz-diagram" viewBox="0 0 300 150" role="img" aria-label={d.label}>
      <defs>
        <marker id="bz-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0L8 4L0 8z" fill="currentColor" />
        </marker>
      </defs>
      {d.steps.map((t, i) => (
        <g key={t} className="bz-node" style={{ ["--k" as string]: i }}>
          <rect x={4 + i * 74} y={20} width={60} height={30} rx={6} className={i === last ? "done" : ""} />
          <text x={cx(i)} y={39}>{t}</text>
          {i < last && <line x1={66 + i * 74} y1={35} x2={76 + i * 74} y2={35} markerEnd="url(#bz-arrow)" />}
        </g>
      ))}
      <g className="bz-node" style={{ ["--k" as string]: d.steps.length }}>
        <rect x={d.down === null ? cx(d.back) - 37 : 152} y={100} width={74} height={30} rx={6} className="soft" />
        <text x={d.down === null ? cx(d.back) : 189} y={119}>{d.side}</text>
        {d.down !== null && <path d={`M${cx(d.down)} 52 V98`} markerEnd="url(#bz-arrow)" />}
        <path className="dash" d={backPath} markerEnd="url(#bz-arrow)" />
        <text x={d.down === null ? cx(d.back) + 6 : 92} y={d.down === null ? 80 : 110} className="lbl" textAnchor="start">
          {d.edge}
        </text>
      </g>
    </svg>
  );
}

/** An audience page told as its own story: one shape, the words and examples swapped per reader. */
export function StoryLanding({ story: s, editor, faq, final }: { story: Story; editor: ReactNode; faq: [string, string][]; final: ReactNode }) {
  const [doc, setDoc] = useState(0);
  const [work, setWork] = useState(0);
  const WORK = s.work.items;
  const w = WORK[work];
  useEffect(() => {
    const t = window.setTimeout(() => setWork((i) => (i + 1) % WORK.length), 6000);
    return () => clearTimeout(t);
  }, [work]);
  return (
    <div className={s.theme ? `bz bz-${s.theme}` : "bz"}>
      <section className="bz-hero bz-grid" aria-labelledby="bz-h1">
        <div className="bz-hero-copy">
          <span className="bz-tag">{s.tag}</span>
          <h1 id="bz-h1">
            {s.h1[0]} <s className="ld-del">{s.h1[1]}</s>
            <br />
            {s.h1[2]} <mark className="ld-ins">{s.h1[3]}</mark>
          </h1>
          <p>{s.sub}</p>
          {/* Same suggestion bar as the footer, so the page opens and closes on one control. */}
          <nav className="ld-footer-bar bz-ctas" aria-label="Get started">
            <a href="/pricing">Pricing</a>
            <a href={APP} className="accept">
              Start writing
            </a>
          </nav>
          <ul className="bz-note">
            <li>
              <Check size={13} strokeWidth={2.5} aria-hidden="true" />
              Free to start
            </li>
            <li>
              <Check size={13} strokeWidth={2.5} aria-hidden="true" />
              No card needed
            </li>
          </ul>
        </div>

        <HeroCanvas hero={s.hero} />
      </section>

      <section className="bz-grid" aria-labelledby="bz-work">
        <h2 id="bz-work" className="bz-grid-title">{s.work.h2}</h2>
        <div className="bz-grid-body">
          <ul className="bz-work">
            {WORK.map((x, i) => (
              <li key={x.h} className={i === work ? "on" : ""}>
                <button onClick={() => setWork(i)} aria-expanded={i === work}>
                  {x.h}
                </button>
                <p>{x.p}</p>
                {i === work && <span className="bz-work-bar" />}
              </li>
            ))}
          </ul>
          <div className="bz-canvas" aria-hidden="true">
            <div className="bz-flow" key={work}>
              <div className="bz-brief">{w.brief}</div>
              <span className="bz-wire" />
              <div className="bz-card">
                <div className="bz-card-top">
                  <FileText size={13} strokeWidth={1.75} />
                  {w.doc.title}
                </div>
                <div className="bz-card-body">
                  <h5>{w.doc.lead}</h5>
                  <ul>
                    {w.doc.points.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                  {w.doc.rows && (
                    <table>
                      <tbody>
                        {w.doc.rows.map(([a, b]) => (
                          <tr key={a}>
                            <th>{a}</th>
                            <td>{b}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="bz-band" aria-labelledby="bz-edit">
        <div className="bz-head">
          <span className="bz-kicker">The real editor</span>
          <h2 id="bz-edit">{s.band}</h2>
        </div>
        {editor}
      </section>

      <section className="bz-grid" aria-labelledby="bz-deliv">
        <h2 id="bz-deliv" className="bz-grid-title">{s.deliverables.h2}</h2>
        {s.deliverables.rows.map((d, i) => (
          <div key={d.h} className={i % 2 ? "bz-row flip" : "bz-row"}>
            <div className="bz-canvas" aria-hidden="true">
              <div className="bz-files">
                {d.files.map(([ext, name], k) => (
                  <span key={name} className="bz-file" style={{ ["--k" as string]: k }}>
                    <i data-ext={ext}>{ext}</i>
                    {name}
                    <X size={11} strokeWidth={2} />
                  </span>
                ))}
              </div>
              <div className="bz-card bz-card-doc">
                <div className="bz-card-top">
                  <FileText size={13} strokeWidth={1.75} />
                  {d.doc.title}
                </div>
                <div className="bz-card-body">
                  <h5>{d.doc.lead}</h5>
                  {d.doc.diagram ? <FlowDiagram d={d.doc.diagram} /> : <p>{d.doc.body}</p>}
                </div>
              </div>
            </div>
            <div className="bz-row-copy">
              <h3>{d.h}</h3>
              <p>{d.p}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="bz-sec" aria-labelledby="bz-docs">
        <div className="bz-head">
          <span className="bz-kicker">{s.docs.kicker}</span>
          <h2 id="bz-docs">{s.docs.h2}</h2>
        </div>
        <div className="bz-docs">
          <div className="bz-tabs" role="tablist">
            {s.docs.items.map((x, i) => (
              <button key={x.name} role="tab" aria-selected={i === doc} className={i === doc ? "on" : ""} onClick={() => setDoc(i)}>
                {x.name}
              </button>
            ))}
          </div>
          {/* Every pair shares one grid cell, so the panel is always as tall as the longest and switching never moves the page. */}
          <div className="bz-diff" role="tabpanel">
            {s.docs.items.map((x, i) => (
              <div key={x.name} className={i === doc ? "on" : ""} aria-hidden={i !== doc}>
                <p className="bz-before">
                  <del>{x.before}</del>
                </p>
                <p className="bz-after">
                  <ins>{x.after}</ins>
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bz-numbers" aria-label="What changes">
        {s.numbers.map(([n, l]) => (
          <div key={l}>
            <strong>{n}</strong>
            <span>{l}</span>
          </div>
        ))}
      </section>

      <section className="bz-sec bz-split" aria-labelledby="bz-sign">
        <div className="bz-head">
          <span className="bz-kicker">Your name is on it</span>
          <h2 id="bz-sign">{s.sign.h2}</h2>
          <p>{s.sign.p}</p>
        </div>
        <ul className="bz-review">
          {s.sign.review.map((r) => (
            <li key={r.ins} className={r.ok ? "ok" : "no"}>
              <span>
                <del>{r.del}</del> <ins>{r.ins}</ins>
              </span>
              <em>{r.ok ? <Check size={13} strokeWidth={2.5} /> : <X size={13} strokeWidth={2.5} />}{r.ok ? "Accepted" : "Rejected"}</em>
            </li>
          ))}
        </ul>
      </section>

      <section className="bz-offer" aria-labelledby="bz-offer">
        <h2 id="bz-offer">{s.offer}</h2>
        <a className="bz-cta light" href="/pricing">
          See pricing
          <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
        </a>
      </section>

      <div className="bz-faq">
        <Faq items={faq} />
      </div>
      {final}
    </div>
  );
}
