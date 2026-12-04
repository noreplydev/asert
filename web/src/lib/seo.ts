import { useEffect } from "react";

type Seo = { title: string; description: string; path: string; jsonLd?: object };

function meta(attr: "name" | "property", key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.append(el);
  }
  el.content = content;
}

/** Head tags for a landing page. Client-side only: crawlers that skip JS still see index.html's head. */
export function useSeo({ title, description, path, jsonLd }: Seo) {
  useEffect(() => {
    const url = location.origin + path;
    document.title = title;
    meta("name", "description", description);
    meta("property", "og:type", "website");
    meta("property", "og:title", title);
    meta("property", "og:description", description);
    meta("property", "og:url", url);
    meta("name", "twitter:card", "summary_large_image");
    meta("name", "twitter:title", title);
    meta("name", "twitter:description", description);

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.append(canonical);
    }
    canonical.href = url;

    document.getElementById("ld-json")?.remove();
    if (jsonLd) {
      const script = document.createElement("script");
      script.id = "ld-json";
      script.type = "application/ld+json";
      script.textContent = JSON.stringify(jsonLd);
      document.head.append(script);
    }
  }, [title, description, path, jsonLd]);
}
