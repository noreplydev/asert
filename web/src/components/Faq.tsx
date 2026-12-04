import type { CSSProperties } from "react";
import { Plus } from "lucide-react";

export const CONTACT = "mailto:syn@creators.industries?subject=asert";

export function Faq({ items, title = "Questions" }: { items: [string, string][]; title?: string }) {
  return (
    <section className="ld-faq" aria-labelledby="ld-faq">
      <div className="ld-faq-intro">
        <h2 id="ld-faq">{title}</h2>
        <p>
          Something else? <a href={CONTACT}>Write to us.</a>
        </p>
      </div>
      <div className="ld-faq-list">
        {items.map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            </summary>
            {/* Word by word, so opening reads as the answer being written in. */}
            <p aria-label={a}>
              {a.split(" ").map((word, n) => (
                <span key={n} aria-hidden="true" style={{ "--i": n } as CSSProperties}>
                  {word}{" "}
                </span>
              ))}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
