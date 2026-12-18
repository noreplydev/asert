import { Editor } from "@tiptap/core";
import fontkit from "@pdf-lib/fontkit";
import { type PDFFont, type PDFPage, PDFDocument, StandardFonts, degrees, rgb, setCharacterSpacing } from "pdf-lib";
import geistBold from "../assets/fonts/Geist-Bold.ttf?url";
import geistBoldItalic from "../assets/fonts/Geist-BoldItalic.ttf?url";
import geistItalic from "../assets/fonts/Geist-Italic.ttf?url";
import geistMedium from "../assets/fonts/Geist-Medium.ttf?url";
import geistMediumItalic from "../assets/fonts/Geist-MediumItalic.ttf?url";
import geistRegular from "../assets/fonts/Geist-Regular.ttf?url";
import geistSemiBold from "../assets/fonts/Geist-SemiBold.ttf?url";
import geistSemiBoldItalic from "../assets/fonts/Geist-SemiBoldItalic.ttf?url";
import monoMedium from "../assets/fonts/GeistMono-Medium.ttf?url";
import monoRegular from "../assets/fonts/GeistMono-Regular.ttf?url";
import { extensions } from "./extensions";
import { firstFamily, fontFile, fontsReady } from "./fonts";
import { SHADOWS } from "./figure";
import { htmlReady, snapshotHtml } from "./htmlFigure";
import { croppedImage, mountedImage } from "./imageFigure";
import { type Margins, marginVars } from "./margins";
import { type PageImage, parsePageImage, placeImage } from "./pageImage";
import { STRIDE, pageConfigs, pageMargins, sheetBackgrounds } from "./pagination";

/**
 * A real PDF exporter, WYSIWYG with the editor: the clean document is laid out offscreen by
 * the same editor and pagination, then every word is drawn as vector text at the exact spot
 * the browser put it, with the Geist fonts embedded. Pages, line breaks and spacing match
 * the screen because they are the screen's.
 */

const PT = 0.75; // CSS px → PDF pt
const A4: [number, number] = [595.28, 841.89];
const SKEW = degrees(12); // only for fonts without a real italic

type Rgba = { r: number; g: number; b: number; a: number };

function parseColor(css: string): Rgba | null {
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const [r, g, b, a = "1"] = m[1].split(/[,\s/]+/).filter(Boolean);
  const alpha = parseFloat(a);
  return alpha > 0 ? { r: +r / 255, g: +g / 255, b: +b / 255, a: alpha } : null;
}

const pdfColor = (c: Rgba) => rgb(c.r, c.g, c.b);

// ---- fonts -------------------------------------------------------------------------------------

const FILES = {
  regular: geistRegular,
  medium: geistMedium,
  semibold: geistSemiBold,
  bold: geistBold,
  italic: geistItalic,
  mediumItalic: geistMediumItalic,
  semiboldItalic: geistSemiBoldItalic,
  boldItalic: geistBoldItalic,
  mono: monoRegular,
  monoMedium: monoMedium,
};
type FontKey = keyof typeof FILES;

/** Which face a style draws with, as far as a Google font is concerned. */
function faceKey(style: CSSStyleDeclaration) {
  const weight = parseInt(style.fontWeight, 10) || 400;
  const italic = style.fontStyle === "italic" || style.fontStyle.startsWith("oblique");
  return { family: firstFamily(style.fontFamily), weight, italic, key: `${firstFamily(style.fontFamily)}:${weight}:${italic}` };
}

const NO_SUBSTITUTIONS = { liga: false, clig: false, dlig: false, hlig: false, calt: false, rlig: false, salt: false, swsh: false };

// List numbers and whatever else is drawn without being a text node of its own.
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");

class Fonts {
  private cache = new Map<string, Promise<unknown>>();
  /** Per face, the characters the document sets in it. */
  private chars = new Map<string, Set<string>>();
  constructor(private pdf: PDFDocument) {}

  private embed<T>(key: string, load: () => Promise<T>): Promise<T> {
    if (!this.cache.has(key)) this.cache.set(key, load());
    return this.cache.get(key) as Promise<T>;
  }

  /** Before any pick: Google fonts arrive cut down to these characters. */
  collect(root: HTMLElement) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement || !node.textContent?.trim()) continue;
      const { key } = faceKey(getComputedStyle(node.parentElement));
      const set = this.chars.get(key) ?? this.chars.set(key, new Set()).get(key)!;
      for (const ch of node.textContent) set.add(ch);
    }
  }

  /** Picks the embedded face for a computed style: Google fonts as they are, system ones mapped to the PDF base 14. */
  async pick(style: CSSStyleDeclaration): Promise<{ font: PDFFont; skew: boolean }> {
    const family = style.fontFamily.toLowerCase();
    const { family: google, weight, italic, key: face } = faceKey(style);
    const bold = weight >= 600;

    // Already cut to the document's characters by Google: pdf-lib's own subsetting drops glyphs from many of them.
    // That cut keeps no ligatures or contextual forms, so they stay off; each word is fitted to its screen width anyway.
    // Unreachable or unknown: the faces below stand in, as for any font the app doesn't ship.
    const text = ASCII + [...(this.chars.get(face) ?? [])].filter((ch) => ch > "~").join("");
    // Geist's own files cover 400–700 with italics; outside that, Google's.
    const shipped = google.toLowerCase() === "geist" && weight >= 400 && weight <= 700;
    const embedded = !shipped && await this.embed(face, () =>
      fontFile(google, weight, italic, text)
        .then(async (file) => file && { font: await this.pdf.embedFont(file.bytes, { features: NO_SUBSTITUTIONS }), skew: file.synthetic })
        .catch(() => null),
    );
    if (embedded) return embedded;

    const std = (name: StandardFonts) => this.embed(name, () => this.pdf.embedFont(name));
    if (family.startsWith('"courier') || family.startsWith("courier")) {
      return { font: await std(bold ? (italic ? StandardFonts.CourierBoldOblique : StandardFonts.CourierBold) : italic ? StandardFonts.CourierOblique : StandardFonts.Courier), skew: false };
    }
    if (/^("?times|georgia)/.test(family)) {
      return { font: await std(bold ? (italic ? StandardFonts.TimesRomanBoldItalic : StandardFonts.TimesRomanBold) : italic ? StandardFonts.TimesRomanItalic : StandardFonts.TimesRoman), skew: false };
    }
    if (/^("?arial|verdana|helvetica)/.test(family)) {
      return { font: await std(bold ? (italic ? StandardFonts.HelveticaBoldOblique : StandardFonts.HelveticaBold) : italic ? StandardFonts.HelveticaOblique : StandardFonts.Helvetica), skew: false };
    }

    let key: FontKey;
    let skew = false;
    if (family.includes("mono")) {
      key = weight >= 500 ? "monoMedium" : "mono";
      skew = italic;
    } else {
      const base = weight >= 650 ? "bold" : weight >= 550 ? "semibold" : weight >= 450 ? "medium" : "regular";
      key = (italic ? (base === "regular" ? "italic" : `${base}Italic`) : base) as FontKey;
    }
    const font = await this.embed(key, async () => {
      const bytes = await fetch(FILES[key]).then((r) => r.arrayBuffer());
      return this.pdf.embedFont(bytes, { subset: true });
    });
    return { font, skew };
  }
}

/**
 * Where the baseline sits inside the browser's glyph box (ascent + descent), as a fraction from
 * the bottom. Proportional, so it holds even if the browser's copy of the font has other metrics.
 */
function descentShare(font: PDFFont): number {
  const f = (font as unknown as { embedder?: { font?: { ascent?: number; descent?: number } } }).embedder?.font;
  if (f?.ascent && f.descent) return Math.abs(f.descent) / (f.ascent + Math.abs(f.descent));
  return 0.22; // base-14 fonts
}

/** Text a screen reader gets but nobody sees (e.g. the task checkbox's hidden label). */
function visuallyHidden(el: HTMLElement, root: HTMLElement): boolean {
  for (let e: HTMLElement | null = el; e && e !== root; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (s.display === "none" || s.opacity === "0") return true;
    if (s.clip !== "auto" && s.position === "absolute") return true;
    if (s.overflow === "hidden" && e.offsetWidth <= 1 && e.offsetHeight <= 1) return true;
  }
  return false;
}

/** Drops characters the font can't encode (base-14 fonts only cover WinAnsi). */
function encodable(font: PDFFont, text: string): string {
  const set = new Set(font.getCharacterSet());
  return Array.from(text)
    .map((ch) => (set.has(ch.codePointAt(0)!) ? ch : "?"))
    .join("");
}

// ---- layout ------------------------------------------------------------------------------------

/** Lays the document out offscreen with the real editor (same CSS, same pagination), resolved once it has settled. */
async function layout(html: string, margins: Margins): Promise<{ editor: Editor; host: HTMLElement }> {
  const host = document.createElement("div");
  host.className = "page";
  Object.assign(host.style, { position: "fixed", left: "-100000px", top: "0", visibility: "hidden", pointerEvents: "none" });
  for (const [name, value] of Object.entries(marginVars(margins))) host.style.setProperty(name, value as string);
  document.body.appendChild(host);
  const editor = new Editor({
    element: host,
    extensions,
    content: html,
    editable: false,
    editorProps: { attributes: { class: "doc-content" } },
  });
  await fontsReady();
  // Pagination measures after mount (rAF or a 200 ms fallback); wait until it has written the height.
  const dom = editor.view.dom as HTMLElement;
  for (let waited = 0; waited < 3000 && !dom.style.minHeight; waited += 50) await new Promise((r) => setTimeout(r, 50));
  // HTML drawings size themselves once their frames load; pagination then lays the pages out again.
  const frames = Array.from(dom.querySelectorAll(".fig-html"));
  if (frames.length) {
    await Promise.all(frames.map((f) => htmlReady(f)));
    await new Promise((r) => setTimeout(r, 300));
  }
  await new Promise((r) => setTimeout(r, 60));
  return { editor, host };
}

interface Painter {
  page(index: number): PDFPage;
  /** CSS client rect (px) → PDF page index and coordinates (pt, origin bottom-left). */
  place(left: number, top: number): { index: number; x: number; y: number };
}

function painter(pdf: PDFDocument, origin: DOMRect, pages: number, margin: { top: number; left: number }): Painter {
  const sheets = Array.from({ length: pages }, () => pdf.addPage(A4));
  return {
    page: (i) => sheets[Math.min(Math.max(i, 0), sheets.length - 1)],
    place(left, top) {
      const y = top - origin.top;
      // By the sheet's edge: a sheet with its own top margin starts its text off the stride.
      const index = Math.max(0, Math.floor((margin.top + y) / STRIDE));
      return {
        index,
        x: (margin.left + left - origin.left) * PT,
        y: A4[1] - (margin.top + y - index * STRIDE) * PT,
      };
    },
  };
}

function roundedRect(w: number, h: number, r: number): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
}

/** Backgrounds, borders, list markers and checkboxes: everything that isn't a glyph of text. */
async function paintBoxes(root: HTMLElement, p: Painter, fonts: Fonts) {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    if (el.closest(".page-gap, figure[data-figure]")) continue;
    const style = getComputedStyle(el);
    const inline = style.display === "inline";
    const radius = parseFloat(style.borderTopLeftRadius) || 0;

    const bg = parseColor(style.backgroundColor);
    if (bg) {
      const rects = inline ? Array.from(el.getClientRects()) : [el.getBoundingClientRect()];
      for (const r of rects) {
        const at = p.place(r.left, r.top);
        p.page(at.index).drawSvgPath(roundedRect(r.width * PT, r.height * PT, radius * PT), {
          x: at.x,
          y: at.y,
          color: pdfColor(bg),
          opacity: bg.a,
          borderWidth: 0,
        });
      }
    }

    if (!inline) {
      const r = el.getBoundingClientRect();
      const at = p.place(r.left, r.top);
      const page = p.page(at.index);
      const w = r.width * PT;
      const h = r.height * PT;
      const side = (name: "Top" | "Right" | "Bottom" | "Left") => {
        const width = parseFloat(style.getPropertyValue(`border-${name.toLowerCase()}-width`)) || 0;
        const color = parseColor(style.getPropertyValue(`border-${name.toLowerCase()}-color`));
        return width > 0 && style.getPropertyValue(`border-${name.toLowerCase()}-style`) !== "none" && color ? { width: width * PT, color } : null;
      };
      const [t, rt, b, l] = (["Top", "Right", "Bottom", "Left"] as const).map(side);
      if (t && rt && b && l) {
        page.drawSvgPath(roundedRect(w, h, radius * PT), { x: at.x, y: at.y, borderColor: pdfColor(t.color), borderWidth: t.width });
      } else {
        const line = (x1: number, y1: number, x2: number, y2: number, s: { width: number; color: Rgba }) =>
          page.drawLine({ start: { x: at.x + x1, y: at.y - y1 }, end: { x: at.x + x2, y: at.y - y2 }, thickness: s.width, color: pdfColor(s.color), opacity: s.color.a });
        if (t) line(0, t.width / 2, w, t.width / 2, t);
        if (b) line(0, h - b.width / 2, w, h - b.width / 2, b);
        if (l) line(l.width / 2, 0, l.width / 2, h, l);
        if (rt) line(w - rt.width / 2, 0, w - rt.width / 2, h, rt);
      }
    }

    if (el.tagName === "LI" && !el.parentElement?.matches('[data-type="taskList"]')) await paintMarker(el, p, fonts);
    if (el instanceof HTMLInputElement && el.type === "checkbox") paintCheckbox(el, p);
  }
}

/** First line box of an element, for aligning list markers with their text. */
function firstLine(el: HTMLElement): DOMRect | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim()) continue;
    const range = document.createRange();
    range.setStart(n, 0);
    range.setEnd(n, Math.min(1, n.textContent.length));
    const r = range.getClientRects()[0];
    if (r) return r;
  }
  return null;
}

async function paintMarker(li: HTMLElement, p: Painter, fonts: Fonts) {
  const line = firstLine(li);
  if (!line) return;
  const style = getComputedStyle(li);
  const marker = parseColor(getComputedStyle(li, "::marker").color) ?? parseColor(style.color)!;
  const size = parseFloat(style.fontSize);
  const left = li.getBoundingClientRect().left;
  const list = li.parentElement!;

  if (list.tagName === "OL") {
    const start = parseInt(list.getAttribute("start") ?? "1", 10) || 1;
    const text = `${start + Array.from(list.children).indexOf(li)}.`;
    const { font } = await fonts.pick(style);
    const pt = size * PT;
    const width = font.widthOfTextAtSize(text, pt);
    const at = p.place(left - size * 0.5, line.bottom - descentShare(font) * line.height);
    p.page(at.index).drawText(text, { x: at.x - width, y: at.y, size: pt, font, color: pdfColor(marker) });
  } else {
    const at = p.place(left - size * 0.9, line.top + line.height / 2);
    p.page(at.index).drawCircle({ x: at.x, y: at.y, size: size * 0.17 * PT, color: pdfColor(marker) });
  }
}

function paintCheckbox(input: HTMLInputElement, p: Painter) {
  const r = input.getBoundingClientRect();
  const at = p.place(r.left, r.top);
  const page = p.page(at.index);
  const s = Math.min(r.width, r.height) * PT;
  page.drawSvgPath(roundedRect(s, s, 2.5 * PT), {
    x: at.x,
    y: at.y,
    color: input.checked ? rgb(0.04, 0.04, 0.04) : undefined,
    borderColor: rgb(0.04, 0.04, 0.04),
    borderWidth: 1 * PT,
  });
  if (input.checked) {
    page.drawSvgPath(`M ${s * 0.25} ${s * 0.52} L ${s * 0.43} ${s * 0.7} L ${s * 0.76} ${s * 0.32}`, {
      x: at.x,
      y: at.y,
      borderColor: rgb(1, 1, 1),
      borderWidth: 1.4 * PT,
    });
  }
}

/** Decorations come from the element that declares them; like CSS, block ancestors propagate theirs too. */
function decorations(el: HTMLElement, root: HTMLElement): { underline?: Rgba; strike?: Rgba } {
  const out: { underline?: Rgba; strike?: Rgba } = {};
  for (let e: HTMLElement | null = el; e && e !== root; e = e.parentElement) {
    const s = getComputedStyle(e);
    const color = parseColor(s.textDecorationColor) ?? parseColor(s.color)!;
    if (s.textDecorationLine.includes("underline")) out.underline ??= color;
    if (s.textDecorationLine.includes("line-through")) out.strike ??= color;
  }
  return out;
}

/** Every word drawn at the browser's position for it; decorations follow each line fragment. */
async function paintText(root: HTMLElement, p: Painter, fonts: Fonts) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement;
    const text = node.textContent ?? "";
    if (!parent || !text.trim() || parent.closest(".page-gap, figure[data-figure]") || visuallyHidden(parent, root)) continue;

    const style = getComputedStyle(parent);
    const color = parseColor(style.color);
    if (!color) continue;
    const size = parseFloat(style.fontSize);
    const pt = size * PT;
    const { font, skew } = await fonts.pick(style);
    const share = descentShare(font);
    const range = document.createRange();
    let lineBox: DOMRect | null = null;

    let offset = 0;
    for (const token of text.split(/(\s+)/)) {
      const start = offset;
      offset += token.length;
      if (!token.trim()) continue;
      range.setStart(node, start);
      range.setEnd(node, offset);
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      lineBox = rect;
      const glyphs = encodable(font, token);
      const at = p.place(rect.left, rect.bottom - share * rect.height);
      const page = p.page(at.index);
      // Fit each word to the width the browser gave it (kerning, letter-spacing, font version),
      // so the gaps between words, and every line, land exactly where they are on screen.
      const count = Array.from(glyphs).length;
      const natural = font.widthOfTextAtSize(glyphs, pt);
      const fit = count > 1 ? (rect.width * PT - natural) / count : 0;
      const spacing = Math.abs(fit) < pt * 0.25 ? fit : 0;
      if (spacing) page.pushOperators(setCharacterSpacing(spacing));
      page.drawText(glyphs, {
        x: at.x,
        y: at.y,
        size: pt,
        font,
        color: pdfColor(color),
        opacity: color.a,
        xSkew: skew ? SKEW : undefined,
      });
      if (spacing) page.pushOperators(setCharacterSpacing(0));
    }
    const descent = lineBox ? share * lineBox.height : size * 0.22;

    const deco = decorations(parent, root);
    if (deco.underline || deco.strike) {
      range.selectNodeContents(node);
      for (const r of Array.from(range.getClientRects())) {
        const base = p.place(r.left, r.bottom - descent);
        const page = p.page(base.index);
        const w = r.width * PT;
        const thickness = Math.max(0.5, size * 0.06) * PT;
        if (deco.underline) {
          page.drawLine({ start: { x: base.x, y: base.y - size * 0.12 * PT }, end: { x: base.x + w, y: base.y - size * 0.12 * PT }, thickness, color: pdfColor(deco.underline) });
        }
        if (deco.strike) {
          page.drawLine({ start: { x: base.x, y: base.y + size * 0.3 * PT }, end: { x: base.x + w, y: base.y + size * 0.3 * PT }, thickness, color: pdfColor(deco.strike) });
        }
      }
    }
  }
}

// ---- figures -----------------------------------------------------------------------------------

/** Figures are rasterized at print resolution; pdf-lib can't draw arbitrary SVG as vectors. */
const FIGURE_DPI = 300;

let figureFonts: Promise<string> | undefined;

/** Geist as data-URL faces: an SVG rendered as an image can't reach the page's web fonts. */
function fontFaces(): Promise<string> {
  const faces: [string, number][] = [
    [geistRegular, 400],
    [geistMedium, 500],
    [geistSemiBold, 600],
    [geistBold, 700],
  ];
  figureFonts ??= Promise.all(
    faces.map(async ([url, weight]) => {
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return `@font-face{font-family:Geist;font-weight:${weight};src:url(data:font/ttf;base64,${btoa(bin)}) format("truetype")}`;
    }),
  ).then((rules) => rules.join(""));
  return figureFonts;
}

/** The drawing alone, rendered at `width` × `height` CSS px, as an image ready for a canvas. */
async function drawingImage(svg: SVGSVGElement, width: number, height: number): Promise<HTMLImageElement> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.removeAttribute("class");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = await fontFaces();
  clone.prepend(style);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
  await img.decode();
  return img;
}

/**
 * The figure as it looks on screen: background, border, rounded corners, padding, shadow and
 * opacity live in CSS on the SVG element, which an SVG-as-image doesn't carry, so they're
 * painted around the drawing here. `bleed` is how far the shadow reaches past the box.
 */
async function rasterize(art: Element, width: number, height: number): Promise<{ png: Uint8Array; bleed: number }> {
  const css = getComputedStyle(art);
  const border = parseFloat(css.borderTopWidth) || 0;
  const pad = parseFloat(css.paddingTop) || 0;
  const radius = Math.min(parseFloat(css.borderTopLeftRadius) || 0, width / 2, height / 2);
  const bg = css.backgroundColor;
  const hasBg = !!bg && bg !== "transparent" && !/rgba\(.*,\s*0\)$/.test(bg);
  const shadowKey = art.closest<HTMLElement>("figure[data-figure]")?.dataset.shadow as keyof typeof SHADOWS | undefined;
  const shadow = shadowKey && SHADOWS[shadowKey];
  const bleed = shadow ? shadow.blur + shadow.y : 0;

  const scale = FIGURE_DPI / 96;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((width + 2 * bleed) * scale);
  canvas.height = Math.round((height + 2 * bleed) * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.translate(bleed, bleed);
  ctx.globalAlpha = parseFloat(css.opacity) || 1;
  const box = (inset: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(inset, inset, width - 2 * inset, height - 2 * inset, Math.max(r, 0));
  };

  if (shadow) {
    // Like box-shadow: cast by the box, never visible inside it.
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${shadow.alpha})`;
    ctx.shadowBlur = shadow.blur * scale;
    ctx.shadowOffsetY = shadow.y * scale;
    box(0, radius);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.restore();
    ctx.save();
    box(0, radius);
    ctx.clip();
    ctx.clearRect(0, 0, width, height);
    ctx.restore();
  }
  if (hasBg) {
    box(0, radius);
    ctx.fillStyle = bg;
    ctx.fill();
  }

  const inset = border + pad;
  const w = width - 2 * inset;
  const h = height - 2 * inset;
  if (w > 0 && h > 0) {
    ctx.save();
    box(border, radius - border);
    ctx.clip();
    if (art.closest("figure[data-flip]")) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(await drawing(art, w, h, scale), inset, inset, w, h);
    ctx.restore();
  }

  if (border) {
    box(border / 2, radius - border / 2);
    ctx.lineWidth = border;
    ctx.strokeStyle = css.borderTopColor;
    ctx.stroke();
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Couldn't convert a figure to an image.");
  return { png: new Uint8Array(await blob.arrayBuffer()), bleed };
}

/** The drawing inside a figure's box: an SVG rendered as an image, a pasted image, or the sandbox's own snapshot of its HTML. */
async function drawing(art: Element, width: number, height: number, scale: number): Promise<CanvasImageSource> {
  if (art instanceof SVGSVGElement) return drawingImage(art, width, height);
  const image = mountedImage(art);
  if (image) return croppedImage(image.src, image.crop);
  const shot = await snapshotHtml(art, width * scale);
  const img = new Image();
  img.src = shot.url;
  await img.decode();
  return img;
}

async function paintFigures(root: HTMLElement, pdf: PDFDocument, p: Painter) {
  for (const art of Array.from(root.querySelectorAll<Element>("figure[data-figure] .fig-box > .fig-art"))) {
    const r = art.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const { png, bleed } = await rasterize(art, r.width, r.height);
    const image = await pdf.embedPng(png);
    const at = p.place(r.left - bleed, r.top - bleed);
    const w = (r.width + 2 * bleed) * PT;
    const h = (r.height + 2 * bleed) * PT;
    p.page(at.index).drawImage(image, { x: at.x, y: at.y - h, width: w, height: h });
  }
}

/** A sheet's background and image flattened into one full-page JPEG, at the image's own resolution up to 300 dpi or so. */
async function sheetImage(image: PageImage, bg: string | null): Promise<Uint8Array> {
  const source = await croppedImage(image.src, null);
  const at = placeImage(image, A4[0], A4[1]);
  const scale = Math.min(4, Math.max(1, source.width / at.width));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(A4[0] * scale);
  canvas.height = Math.round(A4[1] * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = bg ?? "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.globalAlpha = image.opacity / 100;
  ctx.drawImage(source, at.left * scale, at.top * scale, at.width * scale, at.height * scale);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error("Couldn't convert a page's background image.");
  return new Uint8Array(await blob.arrayBuffer());
}

// ---- entry -------------------------------------------------------------------------------------

export async function exportPdf(title: string, html: string, margins: Margins): Promise<void> {
  const { editor, host } = await layout(html, margins);
  try {
    const root = editor.view.dom as HTMLElement;
    const origin = root.getBoundingClientRect();
    const pages = Math.max(1, Math.floor((pageMargins(root).top + Math.max(origin.height - 1, 0)) / STRIDE) + 1);

    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    pdf.setTitle(title.trim() || "Document");
    pdf.setCreator("asert");
    const fonts = new Fonts(pdf);
    fonts.collect(root);
    const p = painter(pdf, origin, pages, pageMargins(root));
    sheetBackgrounds(editor.view, pages).forEach((bg, i) => {
      if (!bg) return;
      const n = parseInt(bg.slice(1), 16);
      p.page(i).drawRectangle({ x: 0, y: 0, width: A4[0], height: A4[1], color: rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255) });
    });

    for (const [i, config] of pageConfigs(editor.view).slice(0, pages).entries()) {
      const image = parsePageImage(config.image);
      if (image) p.page(i).drawImage(await pdf.embedJpg(await sheetImage(image, config.bg)), { x: 0, y: 0, width: A4[0], height: A4[1] });
    }

    await paintBoxes(root, p, fonts);
    await paintText(root, p, fonts);
    await paintFigures(root, pdf, p);

    const bytes = await pdf.save();
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title.trim() || "document").replace(/[\\/:*?"<>|]+/g, "-")}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } finally {
    editor.destroy();
    host.remove();
  }
}
