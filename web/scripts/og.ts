// Renders each landing's link-preview card (1200×630) to public/og/, with the Chrome already on this machine.
// Run after changing a landing's headline:  npm run og   (CHROME=/path/to/chrome to pick another browser)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";
import type * as SeoModule from "../src/lib/seo.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

// seo.ts imports without extensions, as the app does; Vite resolves them where Node alone would not.
const vite = await createServer({ root, configFile: false, appType: "custom", server: { middlewareMode: true }, logLevel: "silent" });
const { LANDING_PATHS, ogHeadline, ogImage, ogLabel } = (await vite.ssrLoadModule("/src/lib/seo.ts")) as typeof SeoModule;
await vite.close();

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const card = (headline: SeoModule.Run[], label?: string) => `<!doctype html>
<html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@600&display=block" rel="stylesheet">
<style>
* { margin: 0; }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: #0056ff; color: #fff; }
.cursor { position: absolute; left: 80px; top: 72px; width: 26px; height: 46px; background: #fff; }
.label { position: absolute; right: 80px; top: 72px; font: 600 26px/46px Manrope; letter-spacing: -0.02em; color: rgba(255,255,255,0.72); }
h1 { position: absolute; left: 80px; right: 80px; bottom: 72px; font: 600 104px/1.04 Manrope; letter-spacing: -0.045em; }
mark { display: inline-block; padding: 0 0.34em 0.04em; line-height: 1.12; border-radius: 999px; background: #6ed997; color: #0a0a0a; }
s { color: rgba(255,255,255,0.6); text-decoration-thickness: 0.07em; }
</style></head>
<body>
  <i class="cursor"></i>
  ${label ? `<span class="label">${esc(label)}</span>` : ""}
  <h1>${headline.map((r) => (r.mark ? `<${r.mark === "ins" ? "mark" : "s"}>${esc(r.text)}</${r.mark === "ins" ? "mark" : "s"}>` : esc(r.text))).join("")}</h1>
  <script>
    // A pill that opens a line hangs into the margin, so its word lines up with the line above.
    document.fonts.ready.then(() => {
      for (const m of document.querySelectorAll("mark")) if (m.offsetLeft === 0) m.style.marginLeft = "-0.34em";
    });
  </script>
</body></html>`;

const out = join(root, "public/og");
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "asert-og-"));
try {
  for (const path of LANDING_PATHS) {
    const html = join(work, `${ogImage(path)}.html`);
    writeFileSync(html, card(ogHeadline(path), ogLabel(path)));
    // The budget lets the web font arrive before the shot; without it Manrope falls back.
    execFileSync(chrome, ["--headless", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1200,630",
      "--virtual-time-budget=5000", `--screenshot=${join(out, `${ogImage(path)}.png`)}`, pathToFileURL(html).href], { stdio: "ignore" });
    console.log(`${path} -> public/og/${ogImage(path)}.png`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
