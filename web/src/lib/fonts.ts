import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";

export interface GoogleFont {
  family: string;
  /** CSS generic fallback. */
  generic: string;
  /** Bit n: weight (n + 1) × 100 exists. */
  upright: number;
  italic: number;
}

const GENERIC: Record<string, string> = { s: "sans-serif", e: "serif", m: "monospace", h: "cursive", d: "sans-serif" };

/** Fonts the app ships or every system has: never fetched from Google. */
export const BUILT_IN = [
  { label: "Geist", value: "" },
  { label: "Arial", value: "Arial, sans-serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Times New Roman", value: '"Times New Roman", serif' },
  { label: "Courier New", value: '"Courier New", monospace' },
  { label: "Verdana", value: "Verdana, sans-serif" },
];
const LOCAL = new Set(["geist", "geist mono", "arial", "georgia", "times new roman", "courier new", "verdana", "helvetica", "sans-serif", "serif", "monospace"]);

let catalog: Promise<Map<string, GoogleFont>> | null = null;

/** Most used first. Its own chunk, fetched the first time a document or the picker needs it. */
export function googleFonts(): Promise<Map<string, GoogleFont>> {
  catalog ??= import("./googleFonts.ts").then(({ default: text }) => {
    const map = new Map<string, GoogleFont>();
    for (const line of text.split("\n")) {
      const [family, cat, upright, italic] = line.split("|");
      map.set(family.toLowerCase(), { family, generic: GENERIC[cat], upright: parseInt(upright, 36), italic: parseInt(italic, 36) });
    }
    return map;
  });
  return catalog;
}

export const familyValue = (f: GoogleFont) => `"${f.family}", ${f.generic}`;

/** The family a font-family value asks for first, unquoted. */
export const firstFamily = (value: string) => value.split(",")[0].trim().replace(/^["']|["']$/g, "");

const tuples = (mask: number, ital: 0 | 1) =>
  Array.from({ length: 9 }, (_, n) => n).filter((n) => mask & (1 << n)).map((n) => `${ital},${(n + 1) * 100}`);

function stylesheet(href: string): Promise<void> {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.dataset.googleFont = "";
  const done = new Promise<void>((resolve) => {
    link.onload = link.onerror = () => resolve();
  });
  document.head.appendChild(link);
  return done;
}

const css2 = (f: GoogleFont, query: string) => `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f.family).replace(/%20/g, "+")}${query}&display=swap`;

const loaded = new Map<string, Promise<void>>();

/** Declares every weight and style the family has; the browser downloads only the faces text uses. */
export function loadFont(family: string): Promise<void> {
  const key = family.toLowerCase();
  if (LOCAL.has(key)) return Promise.resolve();
  let done = loaded.get(key);
  if (!done) {
    done = googleFonts().then((fonts) => {
      const f = fonts.get(key);
      if (!f) return;
      return stylesheet(css2(f, `:ital,wght@${[...tuples(f.upright, 0), ...tuples(f.italic, 1)].join(";")}`));
    });
    loaded.set(key, done);
  }
  return done;
}

const previewed = new Map<string, Promise<void>>();
/** Families whose name can already be drawn in their own face. */
export const previewReady = new Set<string>();

/** Only the glyphs of the family's own name: enough to show it in a list of two thousand. Resolves once they're usable. */
export function previewFont(f: GoogleFont): Promise<void> {
  let done = previewed.get(f.family);
  if (!done) {
    const sheet = loaded.get(f.family.toLowerCase()) ?? stylesheet(css2(f, `&text=${encodeURIComponent(f.family)}`));
    done = sheet
      .then(() => document.fonts.load(`16px "${f.family}"`, f.family))
      .then(
        () => void previewReady.add(f.family),
        () => void previewReady.add(f.family), // shown in the fallback rather than never
      );
    previewed.set(f.family, done);
  }
  return done;
}

/** Resolves once the Google fonts a document uses have arrived, so what measures it measures the real glyphs. */
export async function fontsReady(): Promise<void> {
  await Promise.all(loaded.values());
  void document.body.offsetHeight; // the faces start downloading at the style pass that first needs them
  await document.fonts.ready;
}

function usedFamilies(doc: PMNode): Set<string> {
  const out = new Set<string>();
  doc.descendants((node) => {
    for (const mark of node.marks) {
      const value = mark.type.name === "textStyle" && (mark.attrs.fontFamily as string | null);
      if (value) out.add(firstFamily(value));
    }
  });
  return out;
}

/** Loads the Google fonts a document uses as they appear in it: opened, pasted, or written by the AI. */
export const GoogleFonts = Extension.create({
  name: "googleFonts",
  addProseMirrorPlugins() {
    const scan = (doc: PMNode) => usedFamilies(doc).forEach((family) => void loadFont(family));
    return [
      new Plugin({
        view(view) {
          scan(view.state.doc);
          return { update: (v, prev) => v.state.doc !== prev.doc && scan(v.state.doc) };
        },
      }),
    ];
  },
});

/** Left out of the catalog as the default, but on Google Fonts with every weight and no italics. */
const GEIST: GoogleFont = { family: "Geist", generic: "sans-serif", upright: 0x1ff, italic: 0 };

/** PDF embedding needs TrueType, which Google serves only to clients that can't read WOFF2: the backend asks for it, holding only `text`. */
export async function fontFile(family: string, weight: number, italic: boolean, text: string): Promise<{ bytes: ArrayBuffer; synthetic: boolean } | null> {
  const f = family.toLowerCase() === "geist" ? GEIST : (await googleFonts()).get(family.toLowerCase());
  if (!f) return null;
  const real = italic && f.italic !== 0;
  const mask = real ? f.italic : f.upright;
  const nearest = Array.from({ length: 9 }, (_, n) => (n + 1) * 100)
    .filter((_, n) => mask & (1 << n))
    .reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
  const res = await fetch(`/api/fonts?family=${encodeURIComponent(f.family)}&weight=${nearest}&italic=${real ? 1 : 0}&text=${encodeURIComponent(text)}`);
  if (!res.ok) return null;
  return { bytes: await res.arrayBuffer(), synthetic: italic && !real };
}
