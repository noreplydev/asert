import { ArrowLeft, ChevronDown } from "lucide-react";
import { PERSONAS } from "../personas";

const APP = "/app";

type Props = {
  page?: "home" | "pricing" | "for" | "app";
  overHero?: boolean;
  /** A tab before the sections that leads home. */
  back?: boolean;
};

// Open on its left; Resources' border closes it, and below 600px, where the sections hide, its own does.
// Hangs in the gutter once it fits (gutter ≥ its 48px), so Resources keeps the landing's x and lines up with the drawer.
const BACK =
  "flex w-12 shrink-0 items-center justify-center border-line text-muted transition-colors duration-[120ms] hover:bg-hover hover:text-ink max-[600px]:border-r min-[1296px]:-ml-12";

/** The landing's header (styles in landing.css, under .ld). */
export function SiteBar({ page = "home", overHero = false, back = false }: Props) {
  const nav = (
    <nav className="ld-nav" aria-label="Sections">
      <div className="ld-nav-menu">
        <a href="/for/freelancers" aria-current={page === "for" ? "page" : undefined} aria-haspopup="true">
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
              <span>1</span> New: asert for freelancers
            </span>
            <a href="/for/freelancers">See it →</a>
            {page !== "app" && (
              <a className="ld-nav-pop-cta" href={APP}>
                Start writing →
              </a>
            )}
          </div>
        </div>
      </div>
      <a href="/#generate">Generate</a>
      <a href="/pricing" aria-current={page === "pricing" ? "page" : undefined}>
        Pricing
      </a>
    </nav>
  );
  return (
    <header className={overHero ? "ld-bar on-hero" : "ld-bar"}>
      {back ? (
        // min-w-0, as .ld-nav has, so the hidden sections can't widen this column and push the logo off centre.
        <div className="flex min-w-0 self-stretch justify-self-start">
          <a className={BACK} href="/" aria-label="Back to home">
            <ArrowLeft size={16} strokeWidth={1.75} />
          </a>
          {nav}
        </div>
      ) : (
        nav
      )}
      <a className="ld-brand" href="/" aria-label="Home">
        <span className="ld-mark" aria-hidden="true" />
      </a>
      {page !== "app" && (
        <a className="ld-bar-cta" href={APP}>
          Start writing
        </a>
      )}
    </header>
  );
}
