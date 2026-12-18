import { Extension } from "@tiptap/core";
import { Fragment, type Node as PMNode, Slice } from "@tiptap/pm/model";
import { AttrStep, Mapping, type Step } from "@tiptap/pm/transform";
import { type EditorState, Plugin, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { formatMargins, parseMargins } from "./margins";
import { formatPageImage, parsePageImage } from "./pageImage";
import { suggestionsKey } from "./suggestions";

const SETTINGS = ["pageBg", "pageImage", "pageMargins"] as const;
export type PageSetting = (typeof SETTINGS)[number];
/** Whether a block carries any of its page's settings. */
export const carriesSettings = (attrs: Record<string, unknown>) => SETTINGS.some((a) => attrs[a]);
/** On a transaction that sets or clears page settings on purpose: nothing to carry over. */
export const SETTING_META = "pageSetting";
/** On the transaction locking or unlocking a page: the one change a locked page takes. */
export const LOCK_META = "pageLock";

/** A locked page: `count` top-level blocks from the one carrying `pageLocked`, by index and by position. */
export interface LockedSpan {
  index: number;
  count: number;
  from: number;
  to: number;
}

/** The locked pages of a document, each block in at most one: a span cut short by the next one ends there. */
export function lockedSpans(doc: PMNode): LockedSpan[] {
  const spans: LockedSpan[] = [];
  let open: LockedSpan | null = null;
  let end = 0;
  doc.forEach((node, pos, index) => {
    const count = node.attrs.pageLocked as number | null;
    if (count) {
      spans.push((open = { index, count: 1, from: pos, to: pos + node.nodeSize }));
      end = index + count;
    } else if (open && index < end) {
      open.count++;
      open.to = pos + node.nodeSize;
    } else open = null;
  });
  return spans;
}

/** Lock steps: what locking, unlocking and undoing either write, the margins locking pins included. */
const isLockStep = (step: Step) => step instanceof AttrStep && (step.attr === "pageLocked" || step.attr === "pageMargins");

/**
 * Whether a step reaches into a locked page: any of its blocks, or between two of them. Its outer edges stay open, so
 * text can still go right before or after it.
 */
function touchesLock(tr: Transaction, exempt: boolean): boolean {
  return tr.steps.some((step, i) => {
    if (exempt && isLockStep(step)) return false;
    const spans = lockedSpans(tr.docs[i]);
    if (!spans.length) return false;
    // Mark and attribute steps map no positions: their own range says where they act.
    const s = step as unknown as { from?: number; to?: number; pos?: number };
    const from = s.from ?? s.pos;
    const to = s.to ?? (s.pos === undefined ? undefined : s.pos + 1);
    if (from === undefined || to === undefined) return false;
    return spans.some(({ from: a, to: b }) => (from === to ? from > a && from < b : from < b && to > a));
  });
}

/**
 * A locked page takes no edit, from typing to the layout's own padding fixes, and no pointer: its drawings and tables
 * can't be dragged either. Locking, unlocking and their undo get through; whatever else they carry doesn't.
 */
const lockPages = new Plugin({
  filterTransaction: (tr) => {
    if (!tr.docChanged) return true;
    const locking = !!tr.getMeta(LOCK_META) || tr.steps.some((step) => step instanceof AttrStep && step.attr === "pageLocked");
    return !touchesLock(tr, locking);
  },
  props: {
    decorations: (state: EditorState) => {
      const decos: Decoration[] = [];
      for (const span of lockedSpans(state.doc)) {
        let pos = span.from;
        for (let k = 0; k < span.count; k++) {
          const node = state.doc.nodeAt(pos)!;
          decos.push(Decoration.node(pos, pos + node.nodeSize, { contenteditable: "false", class: "page-locked" }));
          pos += node.nodeSize;
        }
      }
      return decos.length ? DecorationSet.create(state.doc, decos) : DecorationSet.empty;
    },
    // A copy of a locked page's first block would lock whatever follows where it's pasted.
    transformPasted: (slice) => {
      let found = false;
      slice.content.forEach((node) => (found ||= !!node.attrs.pageLocked));
      if (!found) return slice;
      const content: PMNode[] = [];
      slice.content.forEach((node) => content.push(node.attrs.pageLocked ? node.type.create({ ...node.attrs, pageLocked: null }, node.content, node.marks) : node));
      return new Slice(Fragment.fromArray(content), slice.openStart, slice.openEnd);
    },
  },
});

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
      if (!carriesSettings(node.attrs)) return;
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
 * A sheet's background, image and margins, carried by a block that starts on it (pagination.ts applies them) rather than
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
          pageImage: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el) => {
              const image = parsePageImage(el.getAttribute("data-page-image"));
              return image && formatPageImage(image);
            },
            renderHTML: (attrs) => (attrs.pageImage ? { "data-page-image": attrs.pageImage } : {}),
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
          // On the page's first block, with how many blocks the page holds: what is locked is that content, wherever it lands.
          pageLocked: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el) => {
              const n = Number(el.getAttribute("data-page-locked"));
              return Number.isInteger(n) && n > 0 ? n : null;
            },
            renderHTML: (attrs) => (attrs.pageLocked ? { "data-page-locked": String(attrs.pageLocked) } : {}),
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [keepSettings, lockPages];
  },
});
