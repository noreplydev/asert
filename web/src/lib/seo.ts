// Read by vite.config.ts at build time: keep it free of React and the DOM.
import { NICHES } from "../niches";
import { PERSONAS } from "../personas";

export type Seo = { title: string; description: string; jsonLd?: object };

const HOME: Seo = {
  title: "Build documents in minutes, not hours · asert",
  description: "The AI writes at full speed. Nothing reaches your page until you accept it.",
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
  description: "Start free. Nothing reaches your page until you accept it.",
};

function forPage(slug: string): Seo | null {
  const p = PERSONAS.find((x) => x.slug === slug);
  if (!p) return null;
  const niche = NICHES[p.slug];
  const headline = niche ? `${niche.h1[0]} ${niche.h1[1]}` : p.headline;
  const title = `For ${p.audience}: ${headline.replace(/\.$/, "")}`;
  return {
    title,
    description: p.intro,
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", name: title, description: p.intro },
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

/** A headline as the landing writes it: plain runs, the editor's add mark, its strike. */
export type Run = { text: string; mark?: "ins" | "del" };

/** The link-preview card's headline for a page; scripts/og.ts renders it to public/og/<ogImage(path)>.png. */
export function ogHeadline(path: string): Run[] {
  if (path === "/pricing") return [{ text: "Pay for the " }, { text: "speed", mark: "ins" }, { text: " you get." }];
  const p = PERSONAS.find((x) => `/for/${x.slug}` === path);
  if (p) {
    const niche = NICHES[p.slug];
    return niche ? [{ text: `${niche.h1[0]} ` }, { text: niche.h1[1], mark: "ins" }] : [{ text: p.headline }];
  }
  return [{ text: "Build documents in " }, { text: "minutes", mark: "ins" }, { text: ", not " }, { text: "hours", mark: "del" }, { text: "." }];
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
  const alt = ogHeadline(page).map((r) => r.text).join("");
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
