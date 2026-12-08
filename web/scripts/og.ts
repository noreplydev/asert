// Renders each landing's link-preview card (1200×630) to public/og/, with the Chrome already on this machine.
// Run after changing a landing's headline:  npm run og   (CHROME=/path/to/chrome to pick another browser)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LANDING_PATHS, ogHeadline, ogImage, ogLabel, type Run } from "../src/lib/seo.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

// Lucide paths, as the review UI draws them (suggestions.ts).
const icon = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  fold: icon('<path d="m18 15-6-6-6 6"/>'),
  x: icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  pencil: icon('<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>'),
  check: icon('<path d="M20 6 9 17l-5-5"/>'),
};

// The headline is a pending change under review: the editor's chip counting it above, its actions below.
const card = (headline: Run[], label?: string) => `<!doctype html>
<html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@600&family=Geist:wght@500&family=Geist+Mono:wght@500&display=block" rel="stylesheet">
<style>
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: #0056ff; color: #fff; }
.cursor { position: absolute; left: 80px; top: 72px; width: 26px; height: 46px; background: #fff; }
.label { position: absolute; right: 80px; top: 72px; font: 600 26px/46px Manrope; letter-spacing: -0.02em; color: rgba(255,255,255,0.72); }
.change { position: absolute; left: 80px; right: 80px; bottom: 60px; display: flex; flex-direction: column; gap: 26px; }
h1 { font: 600 104px/1.04 Manrope; letter-spacing: -0.045em; }
mark { display: inline-block; padding: 0 0.34em 0.04em; line-height: 1.12; border-radius: 999px; background: #6ed997; color: #0a0a0a; }
s { color: rgba(255,255,255,0.6); text-decoration-thickness: 0.07em; }
.pill { display: inline-flex; align-items: center; border-radius: 999px; background: #0a0a0a; box-shadow: 0 14px 40px rgba(0,0,0,0.22); white-space: nowrap; }
.chip { align-self: flex-start; gap: 12px; height: 54px; padding: 0 18px 0 8px; font: 500 26px Geist; font-variant-numeric: tabular-nums; }
.chip .count { display: grid; place-items: center; min-width: 38px; height: 38px; padding: 0 10px; border-radius: 999px; background: #0d5bff; font-size: 23px; }
.chip svg { width: 26px; height: 26px; }
.actions { align-self: flex-end; gap: 4px; padding: 6px; }
.actions span { display: inline-flex; align-items: center; gap: 12px; height: 50px; padding: 0 22px; border-radius: 999px; color: #cfcfcf; font: 500 19px Geist Mono; letter-spacing: 0.14em; text-transform: uppercase; }
.actions svg { width: 22px; height: 22px; }
.actions .sep { width: 2px; height: 28px; padding: 0; margin: 0 6px; background: #3a3a3a; }
.actions .accept { padding: 0 26px; background: #0d5bff; color: #fff; }
</style></head>
<body>
  <i class="cursor"></i>
  ${label ? `<span class="label">${esc(label)}</span>` : ""}
  <div class="change">
    <span class="pill chip"><span class="count">1</span>Change${ICON.fold}</span>
    <h1>${headline.map((r) => (r.mark ? `<${r.mark === "ins" ? "mark" : "s"}>${esc(r.text)}</${r.mark === "ins" ? "mark" : "s"}>` : esc(r.text))).join("")}</h1>
    <span class="pill actions"><span>${ICON.fold}Hide</span><span>${ICON.x}Reject</span><span>${ICON.pencil}Edit</span><span class="sep"></span><span class="accept">${ICON.check}Accept</span></span>
  </div>
  <script>
    document.fonts.ready.then(() => {
      // A pill that opens a line hangs into the margin, so its word lines up with the line above.
      for (const m of document.querySelectorAll("mark")) if (m.offsetLeft === 0) m.style.marginLeft = "-0.34em";

      // A longer headline shrinks rather than run into the cursor and label above it.
      const h1 = document.querySelector("h1");
      const change = document.querySelector(".change");
      for (let size = 104; change.getBoundingClientRect().top < 150 && size > 60; size -= 4) h1.style.fontSize = size - 4 + "px";
      // A short last line leaves room on its right: the actions move up beside it, nearer the change they act on.
      const actions = document.querySelector(".actions");
      const end = h1.appendChild(document.createElement("span")).getBoundingClientRect();
      const bar = actions.getBoundingClientRect();
      // Moved, not reflowed: the headline keeps its place.
      if (end.right + 48 < bar.left) actions.style.transform = "translateY(" + (end.top + end.height / 2 - (bar.top + bar.height / 2)) + "px)";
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
