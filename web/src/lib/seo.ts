// Read by vite.config.ts and scripts/og.ts under plain Node: no React, no DOM, imports with their extension.
import { NICHES } from "../niches.ts";
import { type Persona, PERSONAS } from "../personas.ts";
import { STORIES } from "../stories.ts";

export type Seo = { title: string; description: string; jsonLd?: object };

const HOME: Seo = {
  title: "Client proposals in minutes, not hours · asert",
  description: "Proposals and reports for your clients, written at full speed. Every change is marked on your page, and one click takes it back.",
  jsonLd: {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "asert",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  },
};

const PRICING: Seo = {
  title: "Pricing · asert",
  description: "Start free. Every change is marked on your page, and one click takes it back.",
};

/** A headline as the landing writes it: plain runs, the editor's add mark, its strike. */
export type Run = { text: string; mark?: "ins" | "del" };

/** The headline and line under it that an audience's page opens with, picked in ForPage's order. */
function heroOf(p: Persona): { headline: Run[]; sub: string } {
  const story = p.slug !== "students" && STORIES[p.slug];
  if (story) {
    const [a, struck, b, added] = story.h1;
    return { headline: [{ text: `${a} ` }, { text: struck, mark: "del" }, { text: ` ${b} ` }, { text: added, mark: "ins" }], sub: story.sub };
  }
  const niche = NICHES[p.slug];
  if (niche) return { headline: [{ text: `${niche.h1[0]} ` }, { text: niche.h1[1], mark: "ins" }], sub: niche.sub };
  return { headline: [{ text: p.headline }], sub: p.intro };
}

const plain = (runs: Run[]) => runs.map((r) => r.text).join("");

function forPage(slug: string): Seo | null {
  const p = PERSONAS.find((x) => x.slug === slug);
  if (!p) return null;
  const { headline, sub } = heroOf(p);
  const title = `For ${p.audience}: ${plain(headline).replace(/\.$/, "")}`;
  return {
    title,
    description: sub,
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", name: title, description: sub },
        {
          "@type": "HowTo",
          name: `${p.cta} with asert`,
          step: p.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.text })),
        },
        {
          "@type": "FAQPage",
          mainEntity: p.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
        },
      ],
    },
  };
}

/** The link-preview card's headline for a page; scripts/og.ts renders it to public/og/<ogImage(path)>.png. */
export function ogHeadline(path: string): Run[] {
  if (path === "/pricing") return [{ text: "Pay for the " }, { text: "speed", mark: "ins" }, { text: " you get." }];
  const p = PERSONAS.find((x) => `/for/${x.slug}` === path);
  if (p) return heroOf(p).headline;
  return [{ text: "Client proposals in " }, { text: "minutes", mark: "ins" }, { text: ", not " }, { text: "hours", mark: "del" }, { text: "." }];
}

/** Who the page is for, set small in the card's corner; the home page speaks to everyone. */
export function ogLabel(path: string): string | undefined {
  if (path === "/pricing") return "Pricing";
  const p = PERSONAS.find((x) => `/for/${x.slug}` === path);
  return p && `For ${p.audience}`;
}

export const ogImage = (path: string) => (path === "/" ? "home" : path.slice(1).replace(/\//g, "-"));

/** Every page worth indexing; each gets its own HTML file at build. */
export const LANDING_PATHS = ["/", "/pricing", ...PERSONAS.map((p) => `/for/${p.slug}`)];

/** Any other path is served the home page's head, as main.tsx renders the home page for it. */
export const seoFor = (path: string): Seo => (path === "/pricing" ? PRICING : (forPage(path.match(/^\/for\/([\w-]+)$/)?.[1] ?? "") ?? HOME));

const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * `origin` absent: every absolute URL (canonical, og:url, og:image) is left out rather than pointed at the wrong host.
 * `imageVersion` gives a rendered card's content hash, or nothing if the page has none yet.
 */
export function headTags(path: string, origin?: string, imageVersion?: (name: string) => string | undefined): string {
  const { title, description, jsonLd } = seoFor(path);
  const page = LANDING_PATHS.includes(path) ? path : "/";
  const site = origin?.replace(/\/$/, "");
  const url = site && site + page;
  const version = imageVersion?.(ogImage(page));
  // Versioned: previews cache a card by URL, so a re-rendered one needs a new address.
  const image = site && version && `${site}/og/${ogImage(page)}.png?v=${version}`;
  const alt = plain(ogHeadline(page));
  return [
    `<title>${attr(title)}</title>`,
    `<meta name="description" content="${attr(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="asert" />`,
    `<meta property="og:title" content="${attr(title)}" />`,
    `<meta property="og:description" content="${attr(description)}" />`,
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}" />`,
    `<meta name="twitter:title" content="${attr(title)}" />`,
    `<meta name="twitter:description" content="${attr(description)}" />`,
    ...(url ? [`<meta property="og:url" content="${attr(url)}" />`, `<link rel="canonical" href="${attr(url)}" />`] : []),
    ...(image
      ? [
          `<meta property="og:image" content="${attr(image)}" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<meta property="og:image:alt" content="${attr(alt)}" />`,
          `<meta name="twitter:image" content="${attr(image)}" />`,
        ]
      : []),
    ...(jsonLd ? [`<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`] : []),
  ].join("\n    ");
}
