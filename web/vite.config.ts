import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer, defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { headTags, LANDING_PATHS } from "./src/lib/seo.ts";
import { pageKey, routeOf } from "./src/route.ts";

const PLACEHOLDER = "<!--landing-head-->";
const ROOT = '<div id="root"></div>';
// index.html is also every fallback, /app's included: its home markup goes before the first paint, ahead of the editor.
const CLEAR_FOR_APP = `<script>if (/^\\/app(\\/|$)/.test(location.pathname)) document.getElementById("root").replaceChildren();</script>`;

/** Each landing's markup, rendered by its own module graph: the app build's chunks are not loadable from Node. */
async function prerender(paths: string[]): Promise<Map<string, string>> {
  const server = await createServer({
    root: fileURLToPath(new URL(".", import.meta.url)),
    configFile: false,
    plugins: [react()],
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
    logLevel: "error",
  });
  try {
    const { render } = (await server.ssrLoadModule("/src/entry-server.tsx")) as typeof import("./src/entry-server.tsx");
    return new Map(paths.map((p) => [p, render(p)]));
  } finally {
    await server.close();
  }
}

/**
 * Link previews and crawlers that skip JS read only the served HTML, so each landing is written into its own:
 * its head per request in dev; head and body at build, as `<path>.html` and `<path>/index.html` (vite preview's
 * lookups for `/pricing` and `/pricing/`).
 */
function landingPages(origin: string | undefined): Plugin {
  // Read on each call, not once: a card rendered while dev runs (npm run og) shows up on the next reload.
  const imageVersion = (name: string) => {
    const file = fileURLToPath(new URL(`public/og/${name}.png`, import.meta.url));
    return existsSync(file) ? createHash("sha1").update(readFileSync(file)).digest("hex").slice(0, 8) : undefined;
  };
  return {
    name: "landing-pages",
    enforce: "post",
    transformIndexHtml(html, ctx) {
      if (!ctx.server) return html;
      const path = new URL(ctx.originalUrl ?? "/", "http://x").pathname.replace(/(.)\/$/, "$1");
      return html.replace(PLACEHOLDER, headTags(path, origin, imageVersion));
    },
    async generateBundle(_options, bundle) {
      const index = bundle["index.html"];
      if (index?.type !== "asset" || typeof index.source !== "string" || !index.source.includes(PLACEHOLDER) || !index.source.includes(ROOT)) {
        this.error(`index.html must be in the bundle with ${PLACEHOLDER} in its head and ${ROOT} in its body`);
      }
      const html = index.source as string;
      const bodies = await prerender(LANDING_PATHS);
      for (const path of LANDING_PATHS) {
        const root = `<div id="root" data-page="${pageKey(routeOf(path))}">${bodies.get(path)}</div>${path === "/" ? CLEAR_FOR_APP : ""}`;
        const source = html.replace(PLACEHOLDER, headTags(path, origin, imageVersion)).replace(ROOT, () => root);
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
    plugins: [react(), tailwindcss(), landingPages(origin)],
    // Fixed because proxy/ (:12345) targets it; strict fails loudly instead of hopping ports.
    server: { port: 12346, strictPort: true },
    preview: { port: 12346, strictPort: true },
  };
});
