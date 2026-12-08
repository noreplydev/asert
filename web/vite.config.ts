import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { headTags, LANDING_PATHS } from "./src/lib/seo.ts";

const PLACEHOLDER = "<!--landing-head-->";

/**
 * Link previews and crawlers that skip JS read only the served HTML, so each landing gets its head written in:
 * per request in dev, as `<path>.html` and `<path>/index.html` at build (vite preview's lookups for `/pricing` and `/pricing/`).
 */
function landingHeads(origin: string | undefined): Plugin {
  // Read on each call, not once: a card rendered while dev runs (npm run og) shows up on the next reload.
  const imageVersion = (name: string) => {
    const file = fileURLToPath(new URL(`public/og/${name}.png`, import.meta.url));
    return existsSync(file) ? createHash("sha1").update(readFileSync(file)).digest("hex").slice(0, 8) : undefined;
  };
  return {
    name: "landing-heads",
    enforce: "post",
    transformIndexHtml(html, ctx) {
      if (!ctx.server) return html;
      const path = new URL(ctx.originalUrl ?? "/", "http://x").pathname.replace(/(.)\/$/, "$1");
      return html.replace(PLACEHOLDER, headTags(path, origin, imageVersion));
    },
    generateBundle(_options, bundle) {
      const index = bundle["index.html"];
      if (index?.type !== "asset" || typeof index.source !== "string" || !index.source.includes(PLACEHOLDER)) {
        this.error(`index.html must be in the bundle with ${PLACEHOLDER} in its head`);
      }
      const html = index.source as string;
      for (const path of LANDING_PATHS) {
        const source = html.replace(PLACEHOLDER, headTags(path, origin, imageVersion));
        if (path === "/") index.source = source;
        else for (const fileName of [`${path.slice(1)}.html`, `${path.slice(1)}/index.html`]) this.emitFile({ type: "asset", fileName, source });
      }

      const site = origin?.replace(/\/$/, "");
      const robots = ["User-agent: *", "Disallow: /app", ...(site ? ["", `Sitemap: ${site}/sitemap.xml`] : [])];
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robots.join("\n") + "\n" });
      if (site) {
        const urls = LANDING_PATHS.map((p) => `  <url><loc>${site}${p}</loc></url>`).join("\n");
        this.emitFile({
          type: "asset",
          fileName: "sitemap.xml",
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  // The site's public origin is the backend's PUBLIC_URL (Stripe returns there too); the env wins over backend/.env.
  const origin = loadEnv(mode, fileURLToPath(new URL("../backend", import.meta.url)), "PUBLIC_URL").PUBLIC_URL || undefined;
  return {
    plugins: [react(), tailwindcss(), landingHeads(origin)],
    // Fixed because proxy/ (:12345) targets it; strict fails loudly instead of hopping ports.
    server: { port: 12346, strictPort: true },
    preview: { port: 12346, strictPort: true },
  };
});
