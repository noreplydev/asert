import type { ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Faq } from "./components/Faq";
import { StoryLanding } from "./StoryLanding";
import { StudentLanding } from "./StudentLanding";
import { STORIES } from "./stories";
import { NicheLanding } from "./NicheLanding";
import { NICHES } from "./niches";
import { PERSONAS } from "./personas";

const APP = "/app";

type Visuals = Record<string, { tone: string; page: ReactNode }>;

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
