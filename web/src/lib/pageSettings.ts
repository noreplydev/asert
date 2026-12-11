import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Mapping } from "@tiptap/pm/transform";
import { Plugin, type Transaction } from "@tiptap/pm/state";
import { formatMargins, parseMargins } from "./margins";
import { suggestionsKey } from "./suggestions";

const SETTINGS = ["pageBg", "pageMargins"] as const;
/** On a transaction that sets or clears page settings on purpose: nothing to carry over. */
export const SETTING_META = "pageSetting";

/** Whether a step rewrote the whole document, as loading one does: its old blocks have no successor. */
const replacesAll = (tr: Transaction) =>
  tr.steps.some((step, i) => {
    const { from, to } = step as unknown as { from?: number; to?: number };
    return from === 0 && to === tr.docs[i].content.size;
  });

/** Top-level block the content at `pos` now starts with: the one beginning there, else the next. */
function successor(doc: PMNode, pos: number): number | null {
  let found: number | null = null;
  doc.forEach((_node, offset) => {
    if (found === null && offset >= pos) found = offset;
  });
  return found;
}

/**
 * Editing away the block carrying a page's settings (backspace in an emptied title turns it back into a
 * paragraph with no attributes; deleting the empty line above the content removes it) hands them to the block that now
 * starts where it did, so the page keeps its background and margins.
 */
const keepSettings = new Plugin({
  appendTransaction(trs, old, state) {
    if (!trs.some((tr) => tr.docChanged)) return null;
    if (trs.some((tr) => tr.getMeta(SETTING_META) || tr.getMeta(suggestionsKey) || replacesAll(tr))) return null;
    const mapping = new Mapping();
    for (const tr of trs) mapping.appendMapping(tr.mapping);
    const tr = state.tr;
    old.doc.forEach((node, offset) => {
      if (!SETTINGS.some((a) => node.attrs[a])) return;
      // Still there, maybe pushed down by blocks inserted before it.
      const self = state.doc.nodeAt(mapping.map(offset, 1));
      if (self && SETTINGS.every((a) => self.attrs[a] === node.attrs[a])) return;
      // Content merged into the block before maps into its middle: the page then starts at the block after it.
      const pos = successor(state.doc, mapping.map(offset, -1));
      const next = pos === null ? null : tr.doc.nodeAt(pos);
      if (pos === null || !next) return;
      for (const a of SETTINGS) {
        if (node.attrs[a] && !next.attrs[a] && a in next.attrs) tr.setNodeAttribute(pos, a, node.attrs[a]);
      }
    });
    return tr.docChanged ? tr : null;
  },
});

let probe: CanvasRenderingContext2D | null = null;

/** Any CSS colour as #rrggbb (what the PDF paints), or null: a canvas normalises what it is given. */
function toHex(value: string | null): string | null {
  if (!value) return null;
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) return null;
  // An invalid colour leaves fillStyle as it was: two different starting points tell it apart.
  const read = (start: string) => {
    probe!.fillStyle = start;
    probe!.fillStyle = value.trim();
    return probe!.fillStyle;
  };
  const hex = read("#000000");
  return hex === read("#ffffff") && /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
}

/**
 * A sheet's background and margins, carried by a block that starts on it (pagination.ts applies them) rather than
 * by page number: they stay with the page's content when text above pushes it on to another sheet.
 */
export const PageSettings = Extension.create({
  name: "pageSettings",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading", "bulletList", "orderedList", "taskList", "blockquote", "codeBlock", "horizontalRule", "table", "figure"],
        attributes: {
          pageBg: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el) => toHex(el.getAttribute("data-page-bg")),
            renderHTML: (attrs) => (attrs.pageBg ? { "data-page-bg": attrs.pageBg } : {}),
          },
          pageMargins: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el) => {
              const m = parseMargins(el.getAttribute("data-page-margins"));
              return m && formatMargins(m);
            },
            renderHTML: (attrs) => (attrs.pageMargins ? { "data-page-margins": attrs.pageMargins } : {}),
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [keepSettings];
  },
});
