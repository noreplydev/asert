import type { ReactNode } from "react";
import { ArrowRight, Check, X } from "lucide-react";
import { Faq } from "./components/Faq";
import { NotesDropDemo } from "./components/NotesDropDemo";
import { WhyAsert } from "./components/WhyAsert";
import type { Niche } from "./niches";

const APP = "/app";

const TONES = ["blue", "green", "warm", "ink"];

function FlipBlock({ id, flip }: { id: string; flip: NonNullable<Niche["report"]> }) {
  return (
    <section className="ld-stu-block" aria-labelledby={id}>
      <h2 id={id}>{flip.h2}</h2>
      <div className="ld-stu-flip">
        <ul className="ld-stu-notes" aria-label={flip.label}>
          {flip.notes.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <ArrowRight className="ld-stu-arrow" size={32} strokeWidth={1.5} aria-hidden="true" />
        <div className="ld-stu-para">
          <p>{flip.para.map((r, i) => (r.ins ? <ins key={i}>{r.text}</ins> : <span key={i}>{r.text}</span>))}</p>
        </div>
      </div>
    </section>
  );
}

/** An audience's own landing: built for a glance, every block a picture before it's a sentence. */
export function NicheLanding({ niche: n, faq, hero, final }: { niche: Niche; faq: [string, string][]; hero: ReactNode; final: ReactNode }) {
  const ctaHref = n.offer.href?.startsWith("mailto:") && n.cta === n.offer.cta ? n.offer.href : APP;
  return (
    <>
      {/* The landing's hero, word for word in structure: blue band, then the real editor rising out of it. */}
      <section className="ld-hero ld-niche-hero">
        <div className="ld-hero-copy">
          <span className="ld-case-tag">{n.tag}</span>
          <h1 id="ld-stu">
            {n.h1[0]}
            <br />
            <mark className="ld-ins">{n.h1[1]}</mark>
          </h1>
          <p className="ld-sub">{n.sub}</p>
          <div className="ld-stu-ctas">
            <a className="ld-uc-cta" href={ctaHref}>
              {n.cta}
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </a>
            <span>{n.ctaNote}</span>
          </div>
        </div>
        {hero}
      </section>

      <article className="ld-stu" aria-labelledby="ld-stu">
        <section className="ld-stu-block ld-stu-first" aria-labelledby="ld-stu-drop">
          <h2 id="ld-stu-drop">Drop your notes. Get the doc.</h2>
        <div className="ld-stu-demo" role="img" aria-label={`Files dragged into ${n.demo.file}, which then drafts itself as a suggestion`}>
          <NotesDropDemo script={n.demo} />
        </div>
        </section>

        <FlipBlock id="ld-stu-flip" flip={n.flip} />
        {n.report && <FlipBlock id="ld-stu-report" flip={n.report} />}

        {n.why ? (
          <WhyAsert />
        ) : (
        <section className="ld-stu-block" aria-labelledby="ld-stu-vs">
          <h2 id="ld-stu-vs">{n.versus.h2}</h2>
          <div className="ld-stu-vs">
            <div>
              <p className="ld-stu-vs-head">{n.versus.them}</p>
              <ul>
                {n.versus.rows.map(([them]) => (
                  <li key={them}>
                    <X size={18} strokeWidth={2} aria-hidden="true" />
                    {them}
                  </li>
                ))}
              </ul>
            </div>
            <div className="us">
              <p className="ld-stu-vs-head">{n.versus.us}</p>
              <ul>
                {n.versus.rows.map(([, us]) => (
                  <li key={us}>
                    <Check size={18} strokeWidth={2} aria-hidden="true" />
                    {us}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
        )}

        <section className="ld-stu-block" aria-labelledby="ld-stu-clock">
          <h2 id="ld-stu-clock">{n.clock.h2}</h2>
          <ol className="ld-stu-night">
            {n.clock.items.map((t) => (
              <li key={t.at}>
                <time>{t.at}</time>
                <span>{t.what}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="ld-stu-block" aria-labelledby="ld-stu-any">
          <h2 id="ld-stu-any">{n.stickers.h2}</h2>
          <ul className="ld-stu-stickers">
            {n.stickers.items.map((x, i) => (
              <li key={x} className={TONES[i % TONES.length]}>
                {x}
              </li>
            ))}
          </ul>
        </section>

        <section className="ld-stu-free" aria-labelledby="ld-stu-offer">
          <div>
            <h2 id="ld-stu-offer">{n.offer.big}</h2>
            <p>{n.offer.line}</p>
          </div>
          <a className="ld-uc-cta" href={n.offer.href ?? APP}>
            {n.offer.cta}
            <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
          </a>
        </section>

        <Faq items={faq} />
      </article>
      {final}
    </>
  );
}
