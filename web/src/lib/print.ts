import type { Margins } from "./margins";

const FONTS = "https://fonts.googleapis.com/css2?family=Geist:wght@300..700&family=Geist+Mono:wght@400;500&display=swap";

/** The Google fonts the editor has loaded, the document's among them. */
const googleFontLinks = () =>
  Array.from(document.querySelectorAll<HTMLLinkElement>("link[data-google-font]"), (l) => `<link rel="stylesheet" href="${escapeHtml(l.href)}">`).join("\n");

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The app's document typography (`.doc-content` rules and the colour tokens they use), so the PDF matches the page. */
function documentCss(): string {
  const out: string[] = [];
  const collect = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      // The hand-written CSS lives in the `legacy` layer (tailwind.css).
      if (rule instanceof CSSLayerBlockRule) collect(rule.cssRules);
      if (!(rule instanceof CSSStyleRule)) continue;
      const sel = rule.selectorText;
      // Suggestion and page-break decorations are editor UI, not document content.
      if (sel === ":root" || (sel.includes(".doc-content") && !/\.(sg-|page-gap|ai-target)/.test(sel))) out.push(rule.cssText);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      collect(sheet.cssRules);
    } catch {
      continue; // Cross-origin (Google Fonts): linked directly in the export instead.
    }
  }
  return out.join("\n");
}

/**
 * Top-level block indices that start a new sheet in the editor, read from the pagination
 * gaps it has laid out. Feeding these to the export keeps the PDF's pages identical to the screen.
 */
export function pageBreaks(dom: HTMLElement): Set<number> {
  const breaks = new Set<number>();
  let index = 0;
  let afterGap = false;
  for (const el of Array.from(dom.children)) {
    if (el.classList.contains("page-gap")) {
      afterGap = true;
      continue;
    }
    // Suggestion widgets are editor UI, not blocks of the document.
    if (el.matches(".sg-new, .sg-writing, .sg-drawing")) continue;
    if (afterGap) breaks.add(index);
    afterGap = false;
    index++;
  }
  return breaks;
}

/**
 * Prints the document alone from a hidden frame, A4, breaking sheets exactly where the
 * editor shows them. (PDF files come from pdf.ts, not from here.)
 */
export function printDocument(title: string, blocks: string[], breaks: Set<number>, margins: Margins): void {
  const html = blocks.map((b, i) => (breaks.has(i) ? `<div class="pb"></div>${b}` : b)).join("\n");
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });

  frame.srcdoc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title.trim() || "Document")}</title>
<link rel="stylesheet" href="${FONTS}">
${googleFontLinks()}
<style>
${documentCss()}
@page { size: A4; margin: ${margins.top}mm ${margins.right}mm ${margins.bottom}mm ${margins.left}mm; }
html, body { margin: 0; background: #fff; }
body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.doc-content { min-height: 0; }
/* Same rules as the editor's pagination: blocks never split, and a block starting a sheet sits flush at its top. */
.doc-content > * { break-inside: avoid; }
.doc-content .pb { break-before: page; height: 0; }
.doc-content .pb + * { margin-top: 0; }
.doc-content p[data-page-fill=""]:empty { display: none; }
</style>
</head>
<body><div class="doc-content">${html}</div></body>
</html>`;

  frame.onload = async () => {
    const win = frame.contentWindow;
    if (!win) return frame.remove();
    await win.document.fonts?.ready;
    win.addEventListener("afterprint", () => frame.remove(), { once: true });
    win.focus();
    win.print();
  };
  document.body.appendChild(frame);
}
