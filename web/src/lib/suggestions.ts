import { Extension } from "@tiptap/core";
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import { DOMParser as PMDOMParser, DOMSerializer, Fragment, type Node as PMNode, Slice } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Mapping, type StepMap } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { diffWordsWithSpace } from "diff";
import DOMPurify from "dompurify";
import { align, alike, buildSegments, comparable, highlightHunk, isBlank, matchUp } from "./diff";
import { figureElement, isFigureLine } from "./figureLine";
import { isLocked, lockedLines } from "./lockedPages";
import { throbber } from "./throbber";

/**
 * A finished proposal goes into the document at once, as one undoable step, and each of its hunks stays marked until
 * settled: accepting drops the mark, rejecting puts back what was there. Neighbours share one control (`Review`), whose
 * details settle each changed block, list item or row on its own (`Change`). While Claude writes, its hunks are only
 * decorations over the original.
 */

export interface Hunk {
  id: string;
  requestId: number;
  /** Bounds of the top-level blocks under change: the originals while streaming, then what replaced them. Empty where nothing is left. */
  from: number;
  to: number;
  before: string[];
  after: string[];
  streaming: boolean;
}

interface Request {
  id: number;
  base: PMNode;
  blocks: string[];
  /** Maps positions in `base` to the live document. */
  mapping: Mapping;
  /** Ranges (live coordinates) the user edited since the request began; hunks over them are dropped. */
  dirty: { from: number; to: number }[];
  /** Live range of the blocks Claude is rewriting, shown while streaming. */
  target: { from: number; to: number } | null;
  /** Whether the target itself is being rewritten (dimmed) or only anchors new content after it. */
  rewrite: boolean;
  /** Shown under the placeholder lines while Claude works. */
  label: string;
  /** What's coming, which picks the placeholder: a caption, or a frame being sketched. */
  kind: "text" | "figure";
  frontier: { pos: number; after: string[] } | null;
  /**
   * The original block (or table cell) Claude is rewriting right now, live coordinates, and the plain
   * text of what it has written for it so far: marked over the original as it streams.
   */
  live: { from: number; to: number; text: string; fixed?: boolean } | null;
}

export interface SuggestionState {
  hunks: Hunk[];
  /** Every request in flight; they run side by side on blocks that don't overlap. */
  requests: Request[];
  /** The hunk whose review has its details open. */
  original: string | null;
}

type Meta =
  | { type: "begin"; request: Request }
  | { type: "proposal"; id: number; hunks: Hunk[]; frontier: Request["frontier"]; live: Request["live"] }
  | { type: "live"; id: number; live: Request["live"] }
  | { type: "end"; id: number; keep: boolean }
  | { type: "restore"; hunks: Hunk[] }
  /** `hunks`: the ones left, already placed, when settling these changed the document. */
  | { type: "remove"; ids: string[]; hunks?: Hunk[] }
  /** A hunk with one of its changes settled. */
  | { type: "settle"; hunk: Hunk }
  | { type: "original"; id: string | null };

export const suggestionsKey = new PluginKey<SuggestionState>("aiSuggestions");

const parser = (state: EditorState) => PMDOMParser.fromSchema(state.schema);

function parseBlocks(state: EditorState, html: string[]): PMNode {
  const body = new globalThis.DOMParser().parseFromString(html.join(""), "text/html").body;
  return parser(state).parse(body);
}

function touches(map: StepMap, from: number, to: number): boolean {
  let hit = false;
  map.forEach((start, end) => {
    if (start < to && end > from) hit = true;
  });
  return hit;
}

/** Whether a change leaves an applied hunk nothing to mark: all of it replaced, or undone. */
function replaced(map: StepMap, from: number, to: number, undo: boolean): boolean {
  if (from === to && !undo) return false;
  let hit = false;
  map.forEach((start, end) => {
    if (start <= from && end >= to) hit = true;
  });
  return hit;
}

const betweenBlocks = (doc: PMNode, pos: number) => doc.resolve(pos).depth === 0;

/** An applied hunk follows the writer's edits inside it; one joined to a neighbouring block has no bounds to go back to. */
function mapHunks(hunks: Hunk[], tr: Transaction): Hunk[] {
  const out: Hunk[] = [];
  const undo = isHistoryTransaction(tr);
  for (const h of hunks) {
    let { from, to } = h;
    let alive = true;
    for (const map of tr.mapping.maps) {
      if (h.streaming ? from !== to && touches(map, from, to) : replaced(map, from, to, undo)) {
        alive = false;
        break;
      }
      from = map.map(from, 1);
      to = map.map(to, -1);
      if (to < from) to = from;
    }
    if (alive && (h.streaming || (betweenBlocks(tr.doc, from) && betweenBlocks(tr.doc, to)))) out.push({ ...h, from, to });
  }
  return out;
}

function trackRequest(req: Request, tr: Transaction): Request {
  const mapping = req.mapping.slice();
  let dirty = req.dirty;
  let target = req.target;
  let live = req.live;
  for (const map of tr.mapping.maps) {
    mapping.appendMap(map);
    dirty = dirty.map((r) => ({ from: map.map(r.from, -1), to: map.map(r.to, 1) }));
    map.forEach((_s, _e, newStart, newEnd) => dirty.push({ from: newStart, to: Math.max(newEnd, newStart + 1) }));
    if (target) target = { from: map.map(target.from, 1), to: map.map(target.to, -1) };
    if (live) live = { ...live, from: map.map(live.from, 1), to: map.map(live.to, -1) };
  }
  return { ...req, mapping, dirty, target, live };
}

const overlaps = (a: { from: number; to: number }, b: { from: number; to: number }) =>
  a.from < b.to && b.from < a.to;

export const AiSuggestions = Extension.create({
  name: "aiSuggestions",

  addProseMirrorPlugins() {
    return [
      new Plugin<SuggestionState>({
        key: suggestionsKey,
        state: {
          init: () => ({ hunks: [], requests: [], original: null }),
          apply(tr, value) {
            let { hunks, requests } = value;
            if (tr.docChanged) {
              hunks = mapHunks(hunks, tr);
              requests = requests.map((r) => trackRequest(r, tr));
            }
            const next = { ...value, hunks, requests };
            const meta = tr.getMeta(suggestionsKey) as Meta | undefined;
            if (!meta) return tr.docChanged ? next : value;

            switch (meta.type) {
              case "begin":
                return { ...next, requests: [...requests, meta.request] };
              case "proposal": {
                const request = requests.find((r) => r.id === meta.id);
                if (!request) return next;
                const others = hunks.filter((h) => h.requestId !== request.id);
                // A change over one still under review builds on it, so it settles it. Until then the other's marks stay.
                const final = meta.hunks.every((h) => !h.streaming);
                const kept = final ? others.filter((h) => !meta.hunks.some((f) => overlaps(f, h))) : others;
                const fresh = final ? meta.hunks : meta.hunks.filter((f) => !kept.some((h) => overlaps(f, h)));
                return {
                  ...next,
                  hunks: [...kept, ...fresh].sort((a, b) => a.from - b.from),
                  requests: requests.map((r) => (r === request ? { ...r, frontier: meta.frontier, live: meta.live } : r)),
                };
              }
              case "live":
                return { ...next, requests: requests.map((r) => (r.id === meta.id ? { ...r, live: meta.live } : r)) };
              case "end":
                return {
                  ...next,
                  hunks: meta.keep ? hunks : hunks.filter((h) => h.requestId !== meta.id),
                  requests: requests.filter((r) => r.id !== meta.id),
                };
              case "remove":
                return { ...next, hunks: meta.hunks ?? hunks.filter((h) => !meta.ids.includes(h.id)) };
              case "restore":
                return { ...next, hunks: meta.hunks };
              case "settle":
                return { ...next, hunks: hunks.map((h) => (h.id === meta.hunk.id ? meta.hunk : h)) };
              case "original":
                return { ...next, original: meta.id };
            }
          },
        },
        view: placePills,
        props: {
          decorations: (state) => buildDecorations(state),
        },
      }),
    ];
  },
});

// ---- decorations -------------------------------------------------------------------------

function textRuns(node: PMNode, pos: number): { text: string; at: (offset: number) => number } {
  const runs: { start: number; pos: number; len: number }[] = [];
  let text = "";
  node.descendants((child, childPos) => {
    // Separate textblocks so words from adjacent list items don't fuse in the word diff.
    if (child.isTextblock && text) text += "\n";
    if (child.isText) {
      runs.push({ start: text.length, pos: pos + 1 + childPos, len: child.text!.length });
      text += child.text;
    }
  });
  const at = (offset: number) => {
    const run = runs.find((r) => offset >= r.start && offset <= r.start + r.len) ?? runs[runs.length - 1];
    return run ? run.pos + (offset - run.start) : pos + 1;
  };
  return { text, at };
}

/** As blocks.ts's serializeBlock, which can't be imported: blocks.ts depends on this module. */
function toHtml(node: PMNode): string {
  const wrap = document.createElement("div");
  wrap.replaceChildren(DOMSerializer.fromSchema(node.type.schema).serializeNode(node));
  return wrap.innerHTML.replace(/\n/g, "&#10;");
}

// ---- changes within a hunk ------------------------------------------------------------------

/** One changed item of a list or table. Positions are relative to the start of its hunk, old ones to `before` parsed. */
interface Piece {
  from: number;
  to: number;
  oldFrom: number;
  oldTo: number;
  old: PMNode[];
  /** A table row reviewed as one: its changed cells. */
  cells?: { from: number; now: PMNode; old: PMNode }[];
}

/** The least that can be settled: a whole hunk, or one piece of it. */
interface Change {
  id: string;
  from: number;
  to: number;
  hunk: Hunk;
  piece: Piece | null;
}

/** What gets one control in the margin. */
export interface Review {
  id: string;
  requestId: number;
  from: number;
  to: number;
  hunks: Hunk[];
  changes: Change[];
}

const role = (node: PMNode): string | undefined => node.type.spec.tableRole;
const isCell = (node: PMNode) => /cell$/.test(role(node) ?? "");
const children = (node: PMNode): PMNode[] => Array.from({ length: node.childCount }, (_, i) => node.child(i));

function compareNodes(old: PMNode, now: PMNode, oldFrom: number, from: number): Piece[] {
  if (old.eq(now)) return [];
  const whole: Piece = { from, to: from + now.nodeSize, oldFrom, oldTo: oldFrom + old.nodeSize, old: [old] };
  if (!old.sameMarkup(now) || now.isTextblock || now.isLeaf || isCell(now)) return [whole];
  // A column added or dropped touches every row: the table is the change.
  if (role(now) === "table" && old.firstChild?.childCount !== now.firstChild?.childCount) return [whole];
  if (role(now) === "row" && old.childCount !== now.childCount) return [whole];
  const pieces = compareChildren(old, now, oldFrom + 1, from + 1);
  // A row holds one line of the margin, so one control.
  if (role(now) === "row" && pieces.length > 1) {
    return [{ ...whole, cells: pieces.map((p) => ({ from: p.from, now: now.nodeAt(p.from - from - 1)!, old: p.old[0] })) }];
  }
  return pieces;
}

function compareChildren(oldParent: PMNode, nowParent: PMNode, oldAt: number, at: number): Piece[] {
  const olds = children(oldParent);
  const nows = children(nowParent);
  const out: Piece[] = [];
  let i = 0;
  let j = 0;
  const size = (nodes: PMNode[]) => nodes.reduce((n, x) => n + x.nodeSize, 0);
  const skip = (toI: number, toJ: number) => {
    oldAt += size(olds.slice(i, toI));
    at += size(nows.slice(j, toJ));
    i = toI;
    j = toJ;
  };
  const pair = () => {
    out.push(...compareNodes(olds[i], nows[j], oldAt, at));
    skip(i + 1, j + 1);
  };
  // Items with too little in common to tell which is which pair in order; what is left over was added or removed.
  const settle = (toI: number, toJ: number) => {
    while (i < toI && j < toJ) pair();
    if (i < toI) out.push({ from: at, to: at, oldFrom: oldAt, oldTo: oldAt + size(olds.slice(i, toI)), old: olds.slice(i, toI) });
    skip(toI, j);
    while (j < toJ) {
      out.push({ from: at, to: at + nows[j].nodeSize, oldFrom: oldAt, oldTo: oldAt, old: [] });
      skip(i, j + 1);
    }
  };
  // Cells belong to their column, whatever text another one shares with them.
  const kept = role(nowParent) === "row" ? [] : matchUp(olds, nows, (x, y) => x.eq(y));
  for (const [a, b] of [...kept, [olds.length, nows.length]]) {
    if (a - i !== b - j) {
      const alikes = matchUp(olds.slice(i, a), nows.slice(j, b), (x, y) => x.type === y.type && alike(x.textContent, y.textContent));
      for (const [x, y] of alikes.map(([x, y]) => [i + x, j + y])) {
        settle(x, y);
        pair();
      }
    }
    settle(a, b);
    skip(Math.min(a + 1, olds.length), Math.min(b + 1, nows.length));
  }
  return out;
}

function count(doc: PMNode, node: PMNode): number {
  let n = 0;
  doc.descendants((x) => {
    if (x.eq(node)) n++;
  });
  return n;
}

/** Decorations are rebuilt on every transaction; the comparison only when its block or its original changed. */
const compared = new WeakMap<PMNode, { before: string[]; pieces: Piece[] }>();

/** The changes inside a list or table rewritten as one block; empty when the hunk is a single change. */
function piecesOf(state: EditorState, h: Hunk): Piece[] {
  const now = h.before.length === 1 && h.from < h.to ? state.doc.nodeAt(h.from) : null;
  if (!now || now.isTextblock || now.isLeaf || h.from + now.nodeSize !== h.to) return [];
  const cached = compared.get(now);
  if (cached?.before === h.before) return cached.pieces;
  const before = parseBlocks(state, h.before);
  const after = parseBlocks(state, h.after);
  const all = before.childCount === 1 ? compareNodes(before.child(0), now, 0, 0) : [];
  // Text the proposal kept and the writer changed since is theirs, not something to review.
  const proposed = all.filter((p) => p.old.length !== 1 || count(after, p.old[0]) < count(before, p.old[0]));
  let pieces = proposed.length ? proposed : all;
  if (pieces.some((p) => p.from === 0)) pieces = [];
  compared.set(now, { before: h.before, pieces });
  return pieces;
}

function changesIn(state: EditorState, h: Hunk): Change[] {
  const pieces = piecesOf(state, h);
  if (!pieces.length) return [{ id: h.id, from: h.from, to: h.to, hunk: h, piece: null }];
  return pieces.map((piece) => ({
    id: `${h.id}#${piece.oldFrom}-${piece.from}`,
    from: h.from + piece.from,
    to: h.from + piece.to,
    hunk: h,
    piece,
  }));
}

/** A redrawn figure is reviewed inside its own frame (previous/new toggle), with no control beside it. */
function redrawnFigure(state: EditorState, h: Hunk): PMNode | null {
  const node = h.before.length === 1 && isFigureLine(h.before[0]) && h.from < h.to ? state.doc.nodeAt(h.from) : null;
  return node?.type.name === "figure" && h.from + node.nodeSize === h.to ? node : null;
}

/** About what fits on one line, where a control of its own would run into the next one's. */
const ONE_LINE = 90;

/** Whether `h` shares the control of `prev`, which it follows with nothing in between: a title with its text, or what went with what stayed. */
function joins(state: EditorState, prev: Hunk, h: Hunk): boolean {
  if (prev.to !== h.from || prev.requestId !== h.requestId || redrawnFigure(state, prev) || redrawnFigure(state, h)) return false;
  if (removes(prev.before, prev.after) || removes(h.before, h.after)) return true;
  const above = state.doc.resolve(h.from).nodeBefore;
  return !!above?.isTextblock && above.content.size > 0 && above.textContent.length < ONE_LINE;
}

/** Everything waiting to be accepted or rejected, in reading order. */
export function pendingReviews(state: EditorState): Review[] {
  const groups: Hunk[][] = [];
  for (const h of suggestionsKey.getState(state)?.hunks ?? []) {
    if (h.streaming) continue;
    const last = groups.at(-1);
    if (last && joins(state, last.at(-1)!, h)) last.push(h);
    else groups.push([h]);
  }
  return groups.map((hunks) => {
    const changes = hunks.flatMap((h) => changesIn(state, h));
    return { id: changes[0].id, requestId: hunks[0].requestId, from: hunks[0].from, to: hunks.at(-1)!.to, hunks, changes };
  });
}

function sanitize(html: string): string {
  return DOMPurify.sanitize(html, { ADD_ATTR: ["data-type", "data-checked"] });
}

/** Lucide line icons, inlined: widgets are plain DOM, outside React. */
const icon = (paths: string) =>
  `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  back: icon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  check: icon('<path d="M20 6 9 17l-5-5"/>'),
  details: icon('<path d="m6 9 6 6 6-6"/>'),
  cross: icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
};

/** Words on the suggestion UI, kept apart so a page can replace them. */
export const suggestionText = {
  details: "Details",
  detailsTitle: "Show what changed",
  reject: "Reject",
  rejectTitle: "Undo this change: put back what was there",
  accept: "Accept",
  acceptTitle: "Keep this change",
  writing: "Writing",
  blankLines: (n: number) => (n === 1 ? "1 empty line" : `${n} empty lines`),
};

/**
 * Cards and bars float over the text below instead of taking space in it. The element in the flow is a zero-height
 * anchor; `card` is what shows.
 */
function floating(className: string, requestId: number): { anchor: HTMLElement; card: HTMLElement } {
  const anchor = document.createElement("div");
  anchor.className = className;
  anchor.contentEditable = "false";
  const card = document.createElement("div");
  card.className = "sg-pop";
  anchor.appendChild(card);
  grow(card, requestId);
  return { anchor, card };
}

/** Last height of each request's card: every update builds a new one, which grows from there. */
const cardHeights = new Map<number, number>();

function grow(card: HTMLElement, requestId: number) {
  // Runs once the widget is in the DOM, before paint, so the new height never flashes.
  queueMicrotask(() => {
    if (!card.isConnected) return;
    const to = card.offsetHeight;
    const from = cardHeights.get(requestId);
    cardHeights.set(requestId, to);
    if (from === undefined || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    card.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${to}px`, overflow: "hidden" }], {
      duration: 260,
      easing: "cubic-bezier(0.2, 0.7, 0.2, 1)",
    });
  });
}

/**
 * Widgets are rebuilt on every change (and a streamed block is re-wrapped into its final hunk),
 * so animation is keyed by request + block content: a block animates the first time it shows up.
 */
const entered = new Map<string, number>();

/** Whole reveal stays under this, however long the block. */
const REVEAL_MS = 900;
const WORD_STAGGER_MS = 38;
const WORD_MS = 340;

/**
 * Per block, how far into its reveal it is (ms), or null once it's done. A block rebuilt mid-reveal
 * (streamed, then wrapped into its final hunk) picks up where it was instead of popping in.
 */
function revealProgress(requestId: number, blocks: string[]): (number | null)[] {
  const now = performance.now();
  return blocks.map((b) => {
    // By text: a line streamed and the same line in the final reply may differ in markup alone.
    const key = `${requestId}:${b.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()}`;
    const first = entered.get(key);
    if (first === undefined) {
      entered.set(key, now);
      return 0;
    }
    return now - first < REVEAL_MS + WORD_MS ? now - first : null;
  });
}

/**
 * Wraps each word in a span that scales and fades in after the one before it. Spaces stay
 * outside the spans so lines still wrap normally; highlight runs fade in with their first word.
 */
function revealWords(root: HTMLElement, elapsed: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  const count = texts.reduce((n, t) => n + (t.data.match(/\S+/g)?.length ?? 0), 0);
  const step = Math.min(WORD_STAGGER_MS, REVEAL_MS / Math.max(count, 1));
  let i = 0;
  for (const t of texts) {
    const frag = document.createDocumentFragment();
    for (const part of t.data.split(/(\s+)/)) {
      if (!part) continue;
      if (!part.trim()) {
        frag.append(part);
        continue;
      }
      const w = document.createElement("span");
      w.className = "sg-word";
      w.style.animationDelay = `${Math.round(i++ * step - elapsed)}ms`;
      w.textContent = part;
      frag.append(w);
    }
    t.replaceWith(frag);
  }
  root.querySelectorAll<HTMLElement>(".w-ins").forEach((run) => {
    const first = run.querySelector<HTMLElement>(".sg-word");
    run.classList.add("sg-run");
    run.style.animationDelay = first?.style.animationDelay ?? "0ms";
  });
}

/** One element per proposed block; blocks seen for the first time reveal word by word. */
function fillBlocks(body: HTMLElement, html: string[], progress: (number | null)[]) {
  html.forEach((block, i) => {
    const elapsed = progress[i];
    // Drawings are built, not sanitized as HTML: their markup may only run inside the sandboxed frame.
    if (isFigureLine(block)) {
      const fig = figureElement(block);
      if (!fig) return;
      if (elapsed !== null) {
        fig.classList.add("sg-figure-in");
        fig.style.animationDelay = `${-elapsed}ms`;
      }
      body.append(fig);
      return;
    }
    const holder = document.createElement("div");
    holder.innerHTML = sanitize(block);
    if (elapsed !== null) {
      holder.querySelectorAll<HTMLElement>(":scope > *").forEach((el) => {
        revealWords(el, elapsed);
      });
    }
    body.append(...holder.childNodes);
  });
}

/** Empty lines that place something on its page would read as nothing, or fill the card with it: each run says its count. */
function countBlanks(body: HTMLElement, after: string[]) {
  const blocks = Array.from(body.children) as HTMLElement[];
  if (blocks.length !== after.length) return;
  const all = after.every(isBlank);
  for (let i = 0; i < after.length; i++) {
    let end = i;
    while (end < after.length && isBlank(after[end])) end++;
    const run = end - i;
    if (run > 1 || (run && all)) {
      blocks[i].dataset.blanks = suggestionText.blankLines(run);
      for (const el of blocks.slice(i + 1, end)) el.remove();
    }
    i = Math.max(i, end - 1);
  }
}

/** A card as Claude writes: what it has closed so far, over the original. */
function streamingCard(h: Hunk): HTMLElement {
  const { anchor, card } = floating("sg-new streaming", h.requestId);
  anchor.dataset.hunk = h.id;
  if (!h.after.length) return anchor;
  const body = document.createElement("div");
  const edits = comparable(h.before, h.after);
  body.className = edits ? "sg-body" : "sg-body fresh";
  // Word highlights would land inside a drawing's SVG text; figures show as they are.
  // A replacement is all new, even where it reuses words.
  const marked = highlightHunk(edits ? h.before : [], h.after).new.map((html, i) => (isFigureLine(h.after[i] ?? "") ? h.after[i] : html));
  fillBlocks(body, marked, revealProgress(h.requestId, h.after));
  countBlanks(body, h.after);
  card.appendChild(body);
  return anchor;
}

/** Text taken out, with at most empty lines left in its place: the page alone wouldn't say what went. */
const removes = (before: string[], after: string[]) => !after.length || (after.every(isBlank) && !before.every(isBlank));

/** What a change put out of the document, less the spacing that went with it: that only pads the card. */
function trimBlanks(before: string[]): string[] {
  const texts = before.flatMap((b, i) => (isBlank(b) ? [] : [i]));
  return texts.length ? before.slice(texts[0], texts[texts.length - 1] + 1) : before;
}

/** The empty line a text was written into is nothing to go back and read. */
const readable = (h: Hunk) => h.before.some((b) => !isBlank(b)) || h.before.length > 1 || (h.before.length > 0 && !h.after.length);

/** List items and cells show as what they hold: their own element means nothing outside its list or table. */
const contents = (nodes: PMNode[]): string[] => nodes.flatMap((n) => (n.isTextblock || n.isLeaf ? [toHtml(n)] : children(n).map(toHtml)));

/** What was there before a change, laid over what replaced it: the new text has been read by then. */
function originalCard(requestId: number, old: string[], after: string[], place: string): HTMLElement {
  const { anchor, card } = floating(`sg-new ${place}`, requestId);
  const before = trimBlanks(old);
  const body = document.createElement("div");
  body.className = "sg-body fresh";
  const marked = comparable(before, after) ? highlightHunk(before, after).old.map((html, i) => (isFigureLine(before[i] ?? "") ? before[i] : html)) : before;
  fillBlocks(body, marked, marked.map(() => null));
  countBlanks(body, before);
  card.appendChild(body);
  return anchor;
}

function actionButton(into: HTMLElement, icon: string, label: string, cls: string, title: string, run: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.title = title;
  b.setAttribute("aria-label", label);
  b.innerHTML = icon;
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", run);
  into.appendChild(b);
  return b;
}

/** A change as its details tell it: what was there and what is there now, one pair per changed cell. */
function comparison(state: EditorState, { hunk, piece, from, to }: Change): { old: string[]; now: string[] }[] {
  if (piece?.cells) return piece.cells.map((c) => ({ old: contents([c.old]), now: contents([c.now]) }));
  const nodes = within(state.doc, from, to).map((n) => n.node);
  if (!piece) return [{ old: trimBlanks(hunk.before), now: trimBlanks(nodes.map(toHtml)) }];
  const rows = piece.old.length && role(piece.old[0]) === "row" ? [`<table><tbody>${piece.old.map(toHtml).join("")}</tbody></table>`] : contents(piece.old);
  return [{ old: rows, now: contents(nodes) }];
}

/** Settles one change from the details, which stay open on the ones left. */
function settleInDetails(view: EditorView, review: Review, change: Change, settle: (view: EditorView, ids: string[]) => void) {
  const scrolled = view.dom.querySelector(".sg-details .sg-body")?.scrollTop ?? 0;
  settle(view, [change.id]);
  const left = suggestionsKey.getState(view.state)?.hunks ?? [];
  const open = review.hunks.find((h) => left.some((l) => l.id === h.id));
  if (open) view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "original", id: open.id } satisfies Meta));
  view.dom.querySelector(".sg-details .sg-body")?.scrollTo(0, scrolled);
}

/** Every change of a review, each with its own quiet pair of actions, laid over the text it is about. */
function detailsCard(view: EditorView, review: Review): HTMLElement {
  const { anchor, card } = floating("sg-new sg-over sg-details", review.requestId);
  const t = suggestionText;
  const body = document.createElement("div");
  body.className = "sg-body";
  for (const change of review.changes) {
    const row = document.createElement("div");
    row.className = "sg-row";
    const text = document.createElement("div");
    text.className = "sg-row-text";
    for (const { old, now } of comparison(view.state, change)) {
      const marked = highlightHunk(old, now);
      const side = (cls: string, blocks: string[], html: string[]) => {
        if (blocks.every(isBlank)) return;
        const part = document.createElement("div");
        part.className = cls;
        fillBlocks(part, html.map((b, i) => (isFigureLine(blocks[i] ?? "") ? blocks[i] : b)), html.map(() => null));
        text.appendChild(part);
      };
      side("sg-was", old, marked.old);
      side("sg-now", now, marked.new);
    }
    if (!text.childElementCount) text.textContent = t.blankLines(Math.max(change.hunk.before.length, change.hunk.after.length));
    const actions = document.createElement("div");
    actions.className = "sg-row-actions";
    actionButton(actions, ICONS.cross, t.reject, "sg-row-reject", t.rejectTitle, () => settleInDetails(view, review, change, rejectSuggestions));
    actionButton(actions, ICONS.check, t.accept, "sg-row-accept", t.acceptTitle, () => settleInDetails(view, review, change, acceptSuggestions));
    row.append(text, actions);
    body.appendChild(row);
  }
  card.appendChild(body);
  return anchor;
}

/** Reviews whose pill has shown: one rebuilt for them doesn't pop in again. */
const pilled = new Set<string>();

/** In the sheet's margin, level with the first of its changes: settles them all. */
function reviewPill(view: EditorView, review: Review, opened: boolean, readable: boolean): HTMLElement {
  const ids = review.hunks.map((h) => h.id);
  const anchor = document.createElement("div");
  anchor.className = "sg-side";
  anchor.contentEditable = "false";
  anchor.dataset.hunk = review.id;
  const pill = document.createElement("div");
  pill.className = `sg-actions ${ids.some((id) => pilled.has(id)) ? "" : "sg-enter"}`;
  for (const id of ids) pilled.add(id);
  anchor.appendChild(pill);

  const t = suggestionText;
  actionButton(pill, ICONS.back, t.reject, "sg-reject", t.rejectTitle, () => rejectSuggestions(view, ids));
  actionButton(pill, ICONS.check, t.accept, "sg-accept", t.acceptTitle, () => acceptSuggestions(view, ids));
  if (readable) {
    const toggle = () => view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "original", id: opened ? null : ids[0] } satisfies Meta));
    actionButton(pill, ICONS.details, t.details, "sg-toggle", t.detailsTitle, toggle).setAttribute("aria-expanded", String(opened));
  }
  return anchor;
}

/** A pill and the gap to the next: its full size, and the one that fits beside the text on a phone. */
const PILL = { width: 92, height: 34 };
const TIGHT_PILL = { width: 70, height: 24 };

/** Keeps each pill level with the first line of its changes, and clear of the others. */
function placePills(view: EditorView) {
  let frame = 0;
  const place = () => {
    frame = 0;
    // Seen zoomed out, the sheet is scaled, and so is every box measured on it.
    const scale = view.dom.getBoundingClientRect().width / view.dom.offsetWidth || 1;
    const targets = new Map(
      [...view.dom.querySelectorAll<HTMLElement>("[data-change]")].reverse().map((el) => [el.dataset.change, el] as const),
    );
    const pills = [...view.dom.querySelectorAll<HTMLElement>(".sg-side")]
      .map((anchor) => {
        const pill = anchor.firstElementChild as HTMLElement;
        const own = anchor.getBoundingClientRect().top / scale;
        const target = targets.get(anchor.dataset.hunk);
        const line = target?.matches("p, h1, h2, h3, h4") ? target : (target?.querySelector<HTMLElement>("p, h1, h2, h3, h4") ?? target);
        // Where text only went there is no line, just the mark of where it was.
        const height = line?.offsetHeight ? parseFloat(getComputedStyle(line).lineHeight) || pill.offsetHeight : 0;
        const top = line ? line.getBoundingClientRect().top / scale : own;
        return { pill, own, middle: top + height / 2 };
      })
      .sort((a, b) => a.middle - b.middle);
    const room = (innerWidth - view.dom.getBoundingClientRect().right) / scale;
    const tight = room < PILL.width + 12;
    const { width, height } = tight ? TIGHT_PILL : PILL;
    // One that doesn't fit at its line goes beside the one in its way: moved down, it would push every other off its line. A phone has no room for that.
    const floors = room < TIGHT_PILL.width * 2 ? [-Infinity] : [-Infinity, -Infinity];
    for (const { pill, own, middle } of pills) {
      pill.classList.toggle("sg-tight", tight);
      const y = middle - pill.offsetHeight / 2 + pill.offsetTop;
      const free = floors.findIndex((f) => f <= y + 1);
      const column = free < 0 ? floors.indexOf(Math.min(...floors)) : free;
      const at = free < 0 ? floors[column] : y;
      pill.style.translate = `${column * width}px ${Math.round(at - own - pill.offsetTop)}px`;
      floors[column] = at + height;
    }
  };
  const schedule = () => {
    frame ||= requestAnimationFrame(place);
  };
  const resized = new ResizeObserver(schedule);
  resized.observe(view.dom);
  return {
    update: schedule,
    destroy() {
      cancelAnimationFrame(frame);
      resized.disconnect();
    },
  };
}

/** Removed ranges in `old`; ranges separated only by spaces or punctuation merge into one run. */
function removedRanges(old: string, next: string): [number, number][] {
  const ranges: [number, number][] = [];
  let offset = 0;
  for (const part of diffWordsWithSpace(old, next)) {
    if (part.added) continue;
    const end = offset + part.value.length;
    if (part.removed && part.value.trim()) {
      const last = ranges[ranges.length - 1];
      if (last && !/[\p{L}\p{N}]/u.test(old.slice(last[1], offset))) last[1] = end;
      else ranges.push([offset, end]);
    }
    offset = end;
  }
  // A struck run shouldn't end on a space that survives in the new text.
  for (const r of ranges) while (r[1] > r[0] && /\s/.test(old[r[1] - 1])) r[1]--;
  return ranges;
}

/**
 * Claude writes in order, so what it has written so far aligns with the start of the original: words
 * it kept go soft, words it dropped are struck, and what it hasn't reached yet is left as it is.
 */
function liveMarks(doc: PMNode, live: NonNullable<Request["live"]>): Decoration[] {
  const node = doc.nodeAt(live.from);
  if (!node || live.from + node.nodeSize !== live.to || !live.text) return [];
  const old = textRuns(node, live.from);
  const parts = diffWordsWithSpace(old.text, live.text);
  let reached = -1;
  parts.forEach((part, i) => {
    if (!part.removed) reached = i;
  });
  const decos: Decoration[] = [];
  let offset = 0;
  parts.forEach((part, i) => {
    if (part.added) return;
    const end = offset + part.value.length;
    if (i <= reached && part.value.trim()) {
      decos.push(Decoration.inline(old.at(offset), old.at(end), { class: part.removed ? "sg-del" : "sg-kept" }));
    }
    offset = end;
  });
  return decos;
}

/** Plain text of a streaming block's HTML, up to its last whole word: a half-written word would strike its original. */
export function streamedText(html: string): string {
  const body = new globalThis.DOMParser().parseFromString(html.replace(/<[^>]*$/, ""), "text/html").body;
  const text = body.textContent ?? "";
  return /[\s.,;:!?)»”]$/.test(text) ? text : text.replace(/\S+$/, "");
}

const WORD = /[\p{L}\p{N}]/u;

/** Runs of `now` that `old` doesn't have. Commas and stops alone are speckle, unless they are all that changed. */
function addedRanges(now: string, old: string): [number, number][] {
  const ranges = removedRanges(now, old).flatMap(([from, to]) =>
    // Per line, so a stop ending one isn't carried by the words that open the next.
    [...now.slice(from, to).matchAll(/\S(?:.*\S)?/g)].map((m): [number, number] => [from + m.index, from + m.index + m[0].length]),
  );
  const worded = ranges.filter(([from, to]) => WORD.test(now.slice(from, to)));
  return worded.length ? worded : ranges;
}

type Placed = { node: PMNode; pos: number };

const textOf = (nodes: PMNode[]) => nodes.map((n) => textRuns(n, 0).text).join("\n");

/** Marks words `old` doesn't have, diffed as one text so a phrase moved between blocks counts as kept. False when nothing sets them apart. */
function markWords(decos: Decoration[], nodes: Placed[], old: string): boolean {
  const now = nodes.map(({ node, pos }) => textRuns(node, pos));
  let marked = false;
  let start = 0;
  const ranges = addedRanges(now.map((o) => o.text).join("\n"), old);
  for (const o of now) {
    for (const [from, to] of ranges) {
      const a = Math.max(from - start, 0);
      const b = Math.min(to - start, o.text.length);
      if (a >= b) continue;
      marked = true;
      decos.push(Decoration.inline(o.at(a), o.at(b), { class: "sg-add" }));
    }
    start += o.text.length + 1;
  }
  return marked;
}

const WIDGET = { side: -1, ignoreSelection: true, stopEvent: () => true };

function reviewMarks(state: EditorState, review: Review, opened: boolean): Decoration[] {
  const { hunks, changes } = review;
  const figure = redrawnFigure(state, hunks[0]);
  if (figure) return [Decoration.node(review.from, review.to, {}, { figureReview: { id: hunks[0].id, line: hunks[0].before[0] } })];
  const several = changes.length > 1;
  const decos = hunks.flatMap((h) => appliedMarks(state, h, opened && !several));
  const hasMore = several || (changes[0].piece ? !!textOf(changes[0].piece.old).trim() : readable(hunks[0]));
  const key = changes.map((c) => c.id).join();
  // The pill hangs from the top of its review, and `placePills` takes it down to the first change: a list or a row has no margin to anchor one in.
  decos.push(Decoration.widget(review.from, (view) => reviewPill(view, review, opened, hasMore), { ...WIDGET, key: `${key}:pill:${opened}:${hasMore}` }));
  if (opened && several) {
    const text = textOf(within(state.doc, review.from, review.to).map((n) => n.node));
    decos.push(Decoration.widget(review.from, (view) => detailsCard(view, review), { ...WIDGET, key: `${key}:details:${text}` }));
  }
  return decos;
}

/** Marks what an applied hunk put in the document: its new words, or whole blocks where there is nothing to tell them from. `opened`: with the original over it. */
function appliedMarks(state: EditorState, h: Hunk, opened: boolean): Decoration[] {
  const decos: Decoration[] = [];
  const whole = ({ node, pos }: Placed, attrs: Record<string, string>) => decos.push(Decoration.node(pos, pos + node.nodeSize, attrs));
  const card = (id: string, pos: number, old: string[], after: string[], place: string) =>
    decos.push(Decoration.widget(pos, () => originalCard(h.requestId, old, after, place), { ...WIDGET, key: `${id}:original:${pos}` }));

  const changes = changesIn(state, h);
  if (changes[0].piece) {
    for (const c of changes) {
      const piece = c.piece!;
      const nodes = within(state.doc, c.from, c.to);
      const old = textOf(piece.old);
      const cells = piece.cells ?? (nodes.length === 1 && isCell(nodes[0].node) ? [{ from: piece.from, now: nodes[0].node, old: piece.old[0] }] : null);
      if (cells) {
        for (const cell of cells) {
          const at = { node: cell.now, pos: h.from + cell.from };
          markWords(decos, [at], textOf([cell.old]));
          whole(at, { class: "sg-new-cell", "data-change": c.id });
          const $at = state.doc.resolve(at.pos);
          const end = $at.index() >= $at.parent.childCount / 2;
          if (opened) card(c.id, at.pos + 1, contents([cell.old]), contents([cell.now]), `sg-over sg-cell ${end ? "sg-cell-end" : ""}`);
        }
        continue;
      }
      if (!nodes.length) {
        const $at = state.doc.resolve(c.from);
        const row = role($at.parent) === "table";
        // A table takes no element between its rows: the one beside the gap carries the mark.
        if (row && $at.nodeBefore) whole({ node: $at.nodeBefore, pos: c.from - $at.nodeBefore.nodeSize }, { class: "sg-cut-after", "data-change": c.id });
        else if (row && $at.nodeAfter) whole({ node: $at.nodeAfter, pos: c.from }, { class: "sg-cut-before", "data-change": c.id });
        else decos.push(Decoration.widget(c.from, () => cutMark(c.id), { ...WIDGET, key: `${c.id}:cut` }));
        const gone = row ? [`<table><tbody>${piece.old.map(toHtml).join("")}</tbody></table>`] : contents(piece.old);
        if (opened) card(c.id, row ? h.to : c.from, gone, [], "");
        continue;
      }
      const worded = !!old.trim() && markWords(decos, nodes, old);
      nodes.forEach((n, i) => {
        if (i === 0 || !worded) whole(n, { class: worded ? "" : "sg-new-block", ...(i === 0 && { "data-change": c.id }) });
      });
      if (opened) card(c.id, nodes[0].node.isTextblock ? c.from : c.from + 1, contents(piece.old), contents(nodes.map((n) => n.node)), "sg-over");
    }
    return decos;
  }

  const nodes = within(state.doc, h.from, h.to);
  const cut = removes(h.before, h.after);
  const worded = comparable(h.before, h.after) && !h.before.every(isBlank) && markWords(decos, nodes, textRuns(parseBlocks(state, h.before), 0).text);
  if (cut) decos.push(Decoration.widget(h.from, () => cutMark(h.id), { ...WIDGET, key: `${h.id}:cut` }));
  else {
    const empty = ({ node }: Placed) => node.isTextblock && !node.content.size;
    const all = nodes.every(empty);
    const first = nodes.find((n) => all || !empty(n));
    for (const n of nodes) {
      const tint = !worded && (all || !empty(n));
      if (tint || n === first) whole(n, { class: tint ? "sg-new-block" : "", ...(n === first && { "data-change": h.id }) });
    }
  }
  // Where text only went, nothing took its place to be covered.
  if (opened) card(h.id, h.from, h.before, h.after, cut ? "" : "sg-over");
  return decos;
}

/** Sibling nodes filling [from, to). */
function within(doc: PMNode, from: number, to: number): Placed[] {
  const out: Placed[] = [];
  for (let pos = from; pos < to; ) {
    const node = doc.nodeAt(pos);
    if (!node) break;
    out.push({ node, pos });
    pos += node.nodeSize;
  }
  return out;
}

/** Where text went. */
function cutMark(id: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "sg-cut-mark";
  el.contentEditable = "false";
  el.dataset.change = id;
  return el;
}

function buildDecorations(state: EditorState): DecorationSet {
  const plugin = suggestionsKey.getState(state);
  if (!plugin) return DecorationSet.empty;
  const decos: Decoration[] = [];
  const doc = state.doc;

  // While a request writes one card shows, its frontier's or else its newest change's,
  // since every card hangs over the text below it and the next one would land on top.
  const newest = new Map<number, string>();
  for (const h of plugin.hunks) {
    const req = plugin.requests.find((r) => r.id === h.requestId);
    if (!req) continue;
    newest.set(h.requestId, req.frontier?.after.length ? "" : h.id);
  }

  for (const g of pendingReviews(state)) decos.push(...reviewMarks(state, g, g.hunks.some((h) => h.id === plugin.original)));

  for (const h of plugin.hunks) {
    if (!h.streaming) continue;
    // Only the one being written gets a card; the rest stay marked, faded.
    const current = (newest.get(h.requestId) ?? h.id) === h.id;
    const waiting = current ? "" : " sg-waiting";
    const nodes: { node: PMNode; pos: number }[] = [];
    doc.nodesBetween(h.from, h.to, (node, pos) => {
      if (pos >= h.from && pos + node.nodeSize <= h.to) nodes.push({ node, pos });
      return false;
    });
    // Word marks, diffed across the blocks as one text so a phrase moved between them still counts as kept;
    // only blocks with nothing to diff against (removed, or text turned table) are struck whole.
    const marked = comparable(h.before, h.after);
    if (marked) {
      const olds = nodes.map(({ node, pos }) => textRuns(node, pos));
      const next = textRuns(parseBlocks(state, h.after), 0).text;
      const starts = olds.map((_, i) => olds.slice(0, i).reduce((n, o) => n + o.text.length + 1, 0));
      for (const [from, to] of removedRanges(olds.map((o) => o.text).join("\n"), next)) {
        olds.forEach((o, i) => {
          const a = Math.max(from - starts[i], 0);
          const b = Math.min(to - starts[i], o.text.length);
          if (a < b) decos.push(Decoration.inline(o.at(a), o.at(b), { class: "sg-del" }));
        });
      }
    }

    for (const { node, pos } of nodes) {
      decos.push(Decoration.node(pos, pos + node.nodeSize, { class: (marked ? "sg-old" : "sg-old sg-gone") + waiting }));
    }

    if (!current) continue;
    decos.push(
      Decoration.widget(h.to, () => streamingCard(h), {
        side: 1,
        key: `${h.id}:${h.after.join("").length}:${h.after.join("").slice(-40)}`,
        ignoreSelection: true,
        stopEvent: () => true,
      }),
    );
  }

  for (const req of plugin.requests) {
    let host: number | null = null;
    if (req.rewrite && req.target && req.target.to > req.target.from) {
      doc.nodesBetween(req.target.from, req.target.to, (node, pos) => {
        if (pos >= req.target!.from && pos + node.nodeSize <= req.target!.to && node.type.name !== "figure") {
          // The block Claude is going through shows its progress instead of fading with the rest.
          const hosting = req.live && req.live.from >= pos && req.live.to <= pos + node.nodeSize;
          if (hosting) host = pos;
          decos.push(Decoration.node(pos, pos + node.nodeSize, { class: hosting ? "sg-live-host" : "sg-target" }));
        }
        return false;
      });
    }
    if (req.live) decos.push(...liveMarks(doc, req.live));
    // With a card up, a caption floated at the same spot would sit on its text; the margin throbber says it all.
    const inCard = !!req.frontier?.after.length && req.kind !== "figure";
    if (req.frontier?.after.length) {
      const f = req.frontier;
      // One card for everything streamed so far: separate floating cards at one spot would stack.
      // Rebuilt per block, it doesn't restart the reveal: revealProgress keys it by content.
      decos.push(
        Decoration.widget(
          f.pos,
          () => {
            const { anchor, card } = floating("sg-new streaming", req.id);
            const body = document.createElement("div");
            body.className = "sg-body";
            fillBlocks(body, f.after, revealProgress(req.id, f.after));
            card.appendChild(body);
            return anchor;
          },
          { side: -1000, key: `${req.id}:frontier:${f.after.length}:${f.after.join("").length}`, ignoreSelection: true },
        ),
      );
    }
    // Redrawing a figure: it keeps its frame and animates inside it, instead of a caption below.
    const redrawn = req.target && !req.frontier ? doc.nodeAt(req.target.from) : null;
    if (redrawn?.type.name === "figure") {
      decos.push(Decoration.node(req.target!.from, req.target!.from + redrawn.nodeSize, {}, { figureRedraw: req.label }));
    } else {
      // Writing into an empty block: the indicator takes that line's place instead of sitting under it.
      // Only a text block counts as empty: a drawing has no text either, but its indicator goes below it.
      const intoEmpty =
        req.target && doc.nodeAt(req.target.from)?.isTextblock && doc.textBetween(req.target.from, req.target.to).trim() === "";
      const at = req.frontier?.pos ?? (intoEmpty ? req.target?.from : req.target?.to);
      // Text in progress gets a throbber in the margin of the line being written; a caption under it
      // would sit on the very text it reports on.
      let line = host ?? (intoEmpty || (req.rewrite && req.target) ? req.target!.from : at);
      let block = line !== undefined && req.kind !== "figure" ? doc.nodeAt(line) : null;
      // A table has no line of its own (its progress shows in the cells): its first cell's puts the throbber in the margin by its top edge.
      if (block?.type.name === "table") {
        const tablePos = line!;
        let first: number | null = null;
        block.descendants((node, pos) => {
          if (first === null && node.isTextblock) first = tablePos + 1 + pos;
          return first === null;
        });
        if (first !== null) {
          line = first;
          block = doc.nodeAt(first);
        }
      }
      if (block?.isTextblock) {
        decos.push(Decoration.node(line!, line! + block.nodeSize, { class: "sg-throb-host" }));
        decos.push(
          Decoration.widget(
            line! + 1,
            () => {
              const el = document.createElement("span");
              el.className = "sg-throb";
              el.contentEditable = "false";
              el.appendChild(throbber(req.label));
              return el;
            },
            { side: -1, key: `throb:${req.id}`, ignoreSelection: true },
          ),
        );
      } else if (at !== undefined && !inCard) {
        decos.push(
          Decoration.widget(
            at,
            () => (req.kind === "figure" ? drawingIndicator(req.label) : writingIndicator(req.label)),
            { side: -1, key: `writing:${req.id}`, ignoreSelection: true },
          ),
        );
      }
    }
  }
  return DecorationSet.create(doc, decos);
}

/**
 * Placeholder for a drawing on its way: a frame shaped like one, on the same dot grid as a redraw,
 * where a box, a circle and the arrow between them keep sketching themselves in.
 */
function drawingIndicator(label: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "sg-drawing";
  el.contentEditable = "false";
  el.innerHTML = `<svg class="sg-sketch" viewBox="0 0 240 90" aria-hidden="true">
    <rect pathLength="1" x="16" y="22" width="66" height="46" rx="6"/>
    <path pathLength="1" d="M90 45 H140"/>
    <path pathLength="1" d="M132 38 L141 45 L132 52"/>
    <circle pathLength="1" cx="186" cy="45" r="26"/>
  </svg>`;
  const caption = document.createElement("div");
  caption.className = "sg-writing-label sg-drawing-label";
  caption.textContent = label;
  caption.insertAdjacentHTML("beforeend", '<span class="sg-caret">█</span>');
  el.appendChild(caption);
  return el;
}

/** Just the caption: a rewrite's selection already breathes in place (`.sg-target`), and an empty spot has nothing to show yet. */
function writingIndicator(label: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "sg-writing sg-writing-caption";
  el.contentEditable = "false";
  el.appendChild(writingCaption(label));
  return floatChildren(el);
}

function writingCaption(label: string): HTMLElement {
  const caption = document.createElement("div");
  caption.className = "sg-writing-label";
  caption.textContent = label;
  caption.insertAdjacentHTML("beforeend", '<span class="sg-caret">█</span>');
  return caption;
}

/** Moves an indicator's content into a layer over the text, leaving a zero-height anchor in the flow. */
function floatChildren(el: HTMLElement): HTMLElement {
  const layer = document.createElement("div");
  layer.className = "sg-float";
  layer.append(...Array.from(el.childNodes));
  el.appendChild(layer);
  return el;
}

// ---- commands -----------------------------------------------------------------------------

// Time-based so ids from requests saved in an earlier session never collide with new ones.
let nextRequest = Date.now();

function blockStarts(doc: PMNode): number[] {
  const starts: number[] = [];
  doc.forEach((_node, offset) => starts.push(offset));
  starts.push(doc.content.size);
  return starts;
}

/** Snapshots the document so the eventual proposal can be placed even if the user keeps typing. */
export function beginRequest(
  view: EditorView,
  blocks: string[],
  target: { start: number; end: number } | null,
  { rewrite = true, label = suggestionText.writing, kind = "text" }: { rewrite?: boolean; label?: string; kind?: "text" | "figure" } = {},
) {
  const base = view.state.doc;
  const starts = blockStarts(base);
  const request: Request = {
    id: nextRequest++,
    base,
    blocks,
    mapping: new Mapping(),
    dirty: [],
    target: target ? { from: starts[target.start], to: starts[target.end + 1] } : null,
    rewrite,
    label,
    kind,
    frontier: null,
    live: null,
  };
  view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "begin", request } satisfies Meta));
  return request.id;
}

/** `html` in place of [from, to). Parsing nothing yields an empty paragraph: wanted only when the whole document goes. */
function swap(tr: Transaction, state: EditorState, from: number, to: number, html: string[]): Transaction {
  if (!html.length && !(from === 0 && to === tr.doc.content.size)) return from < to ? tr.delete(from, to) : tr;
  return tr.replaceWith(from, to, parseBlocks(state, html).content);
}

/** Writes hunks placed over their originals into the document; returns them placed over what replaced those. */
function applyHunks(tr: Transaction, state: EditorState, hunks: Hunk[]): Hunk[] {
  let shift = 0;
  return hunks.map((h) => {
    const size = tr.doc.content.size;
    const from = h.from + shift;
    swap(tr, state, from, h.to + shift, h.after);
    const grown = tr.doc.content.size - size;
    shift += grown;
    return { ...h, from, to: h.to + shift, streaming: false };
  });
}

/**
 * Diffs the (partial or final) proposal against the snapshot and places the hunks in the live doc: over it while
 * partial, into it once final.
 */
export function updateProposal(view: EditorView, id: number, proposal: string[], final: boolean) {
  const req = suggestionsKey.getState(view.state)?.requests.find((r) => r.id === id);
  if (!req) return;
  const starts = blockStarts(req.base);
  const segments = buildSegments(req.blocks.join("\n"), proposal.join("\n"));
  const locked = lockedLines(req.blocks);

  const hunks: Hunk[] = [];
  let frontier: Request["frontier"] = null;
  let liveRange: { from: number; to: number } | null = null;
  let oldIndex = 0;

  segments.forEach((seg, i) => {
    if (seg.kind === "same") {
      oldIndex += seg.blocks.length;
      return;
    }
    const from0 = starts[oldIndex];
    const to0 = starts[oldIndex + seg.before.length];
    oldIndex += seg.before.length;

    const fromR = req.mapping.mapResult(from0, 1);
    const toR = req.mapping.mapResult(to0, -1);
    const placed = { from: fromR.pos, to: Math.max(fromR.pos, toR.pos) };

    // While streaming, a trailing hunk is blocks Claude hasn't reached yet, not a deletion.
    if (!final && i === segments.length - 1) {
      // The open line rewrites the first original block its closed lines haven't paired with.
      const k = oldIndex - seg.before.length + seg.after.length;
      if (seg.after.length < seg.before.length) {
        liveRange = { from: req.mapping.map(starts[k], 1), to: req.mapping.map(starts[k + 1], -1) };
      }
      // Under the originals covered so far, as the finished hunk's card will be: anchored above them, it
      // would jump down once the proposal settles.
      const covered = req.mapping.map(starts[Math.min(k, oldIndex)], -1);
      frontier = { pos: Math.max(covered, liveRange?.to ?? placed.from), after: seg.after };
      return;
    }
    if (from0 !== to0 && (fromR.deleted || toR.deleted || req.dirty.some((d) => overlaps(d, placed)))) return;
    // Whatever came back, a locked page stays as it is: nothing replaced on it, nothing put between its blocks.
    const at = oldIndex - seg.before.length;
    const onLocked = seg.before.length
      ? seg.before.some((_, k) => isLocked(locked, at + k))
      : locked.some((s) => at > s.start && at < s.start + s.count);
    if (onLocked) return;

    hunks.push({
      id: `${req.id}:${seg.id}`,
      requestId: req.id,
      ...placed,
      before: seg.before,
      after: seg.after,
      streaming: !final,
    });
  });

  // A fixed range (a table cell) outlives proposals; otherwise it follows Claude to the next block.
  // Assigned inside the callback above, so TypeScript can't follow it there.
  const range = liveRange as { from: number; to: number } | null;
  const live = final ? null : req.live?.fixed ? req.live : range ? { ...range, text: "" } : null;
  const tr = view.state.tr;
  // Its own undo step: one ⌘Z takes the proposal back and leaves what was typed before it.
  const placed = final ? applyHunks(closeHistory(tr), view.state, hunks) : hunks;
  view.dispatch(tr.setMeta(suggestionsKey, { type: "proposal", id, hunks: placed, frontier, live } satisfies Meta));
}

/** Before any line closes, Claude is on the first block it was asked to rewrite. */
function firstTarget(doc: PMNode, req: Request): { from: number; to: number } | null {
  if (!req.rewrite || !req.target) return null;
  const node = doc.nodeAt(req.target.from);
  return node && node.type.name !== "figure" ? { from: req.target.from, to: req.target.from + node.nodeSize } : null;
}

/**
 * What Claude has written so far for the block it's on (HTML of the open line). `within`, in the
 * coordinates of the document the request began on, pins the marks to one node, such as a table cell.
 */
export function updateLive(view: EditorView, id: number, html: string, within?: { from: number; to: number }) {
  const req = suggestionsKey.getState(view.state)?.requests.find((r) => r.id === id);
  if (!req) return;
  const range = within ? { from: req.mapping.map(within.from, 1), to: req.mapping.map(within.to, -1), fixed: true } : (req.live ?? firstTarget(view.state.doc, req));
  if (!range) return;
  const text = streamedText(html);
  if (req.live && req.live.text === text && req.live.from === range.from && req.live.to === range.to) return;
  view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "live", id, live: { ...range, text } } satisfies Meta));
}

export function endRequest(view: EditorView, id: number, keep: boolean) {
  view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "end", id, keep } satisfies Meta));
}

const chosen = (view: EditorView, ids?: string[]) =>
  (suggestionsKey.getState(view.state)?.hunks ?? []).filter((h) => !h.streaming && (!ids || ids.includes(h.id)));

const pieceById = (view: EditorView, ids?: string[]) => (ids?.length === 1 ? pendingReviews(view.state)
        .flatMap((g) => g.changes)
        .find((c) => c.id === ids[0] && c.piece) : undefined);

/** Settles one change inside a hunk, which goes on with the rest: kept, it becomes part of the original; else the original comes back. */
function settlePiece(view: EditorView, { hunk, piece, from, to }: Change, keep: boolean) {
  const { state } = view;
  const { oldFrom, oldTo, old } = piece!;
  const tr = keep ? state.tr : closeHistory(state.tr);
  let before = parseBlocks(state, hunk.before);
  if (keep) before = before.replace(oldFrom, oldTo, new Slice(state.doc.slice(from, to).content, 0, 0));
  else tr.replace(from, to, new Slice(Fragment.from(old), 0, 0));
  const now = tr.doc.nodeAt(hunk.from)!;
  const meta: Meta = before.child(0).eq(now)
    ? { type: "remove", ids: [hunk.id] }
    : { type: "settle", hunk: { ...hunk, to: hunk.from + now.nodeSize, before: keep ? [toHtml(before.child(0))] : hunk.before, after: [toHtml(now)] } };
  view.dispatch(tr.setMeta(suggestionsKey, meta));
}

/** Keeps changes as they stand in the document: only their marks go. */
export function acceptSuggestions(view: EditorView, ids?: string[]) {
  const piece = pieceById(view, ids);
  if (piece) {
    settlePiece(view, piece, true);
    return view.focus();
  }
  const hunks = chosen(view, ids);
  if (!hunks.length) return;
  view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "remove", ids: hunks.map((h) => h.id) } satisfies Meta));
  view.focus();
}

/** Puts back what changes replaced, with anything typed into them since. */
export function rejectSuggestions(view: EditorView, ids?: string[]) {
  const piece = pieceById(view, ids);
  if (piece) return settlePiece(view, piece, false);
  const all = suggestionsKey.getState(view.state)?.hunks ?? [];
  const gone = new Set(chosen(view, ids).map((h) => h.id));
  if (!gone.size) return;
  const tr = closeHistory(view.state.tr);
  // Placed here rather than mapped: removals side by side share one position, and only their order tells them apart.
  let shift = 0;
  const left: Hunk[] = [];
  for (const h of all) {
    const from = h.from + shift;
    const to = h.to + shift;
    if (!gone.has(h.id)) {
      left.push({ ...h, from, to });
      continue;
    }
    const size = tr.doc.content.size;
    swap(tr, view.state, from, to, h.before);
    shift += tr.doc.content.size - size;
  }
  view.dispatch(tr.setMeta(suggestionsKey, { type: "remove", ids: [...gone], hunks: left } satisfies Meta));
}

/** Brings a review to the middle of the view. */
export function revealSuggestion(view: EditorView, h: Review) {
  const dom = h.from < h.to ? view.nodeDOM(h.from) : null;
  const el = dom instanceof HTMLElement ? dom : view.dom.querySelector(`.sg-side[data-hunk="${CSS.escape(h.id)}"]`);
  el?.scrollIntoView({ block: el.getBoundingClientRect().height < innerHeight * 0.6 ? "center" : "start", behavior: "smooth" });
}

/** The hunk's place in the live document as top-level block indices: where it starts, how many it covers. */
function hunkBlocks(state: EditorState, h: Hunk): { start: number; count: number } {
  let start = state.doc.childCount;
  let count = 0;
  let found = false;
  state.doc.forEach((node, offset, index) => {
    if (!found && offset >= h.from) {
      start = index;
      found = true;
    }
    if (offset >= h.from && offset + node.nodeSize <= h.to) count++;
  });
  return { start, count };
}

// ---- persistence ----------------------------------------------------------------------------

/**
 * A suggestion as saved with the document: block indices plus the exact HTML it sits on,
 * since editor positions don't survive a reload.
 */
export interface StoredSuggestion {
  id: string;
  requestId: number;
  start: number;
  /** What the document holds there. */
  before: string[];
  /** What settling it the other way would put there: the original once `applied`, else the proposal. */
  after: string[];
  /** Missing on those saved when a proposal waited outside the document until accepted. */
  applied?: true;
  /** For those on no text of their own to find: the block they follow. */
  prev?: string;
}

/** `serialize` is blocks.ts's serializeBlock, passed in because blocks.ts already depends on this module. */
export function storeSuggestions(state: EditorState, serialize: (node: PMNode) => string): StoredSuggestion[] {
  const hunks = suggestionsKey.getState(state)?.hunks ?? [];
  return hunks
    .filter((h) => !h.streaming)
    .map((h) => {
      const { start, count } = hunkBlocks(state, h);
      const live = Array.from({ length: count }, (_, k) => serialize(state.doc.child(start + k)));
      const sg: StoredSuggestion = { id: h.id, requestId: h.requestId, start, before: live, after: h.before, applied: true };
      if (!live.length && start > 0) sg.prev = serialize(state.doc.child(start - 1));
      return sg;
    });
}

/**
 * Puts saved suggestions back. Each one is placed where its text still is (at the saved index, else wherever that text
 * now appears); one whose text is gone is dropped. Those saved before proposals went straight in are applied now.
 */
export function restoreSuggestions(view: EditorView, stored: StoredSuggestion[], blocks: string[]) {
  const starts = blockStarts(view.state.doc);
  const matches = (at: number, before: string[]) => before.every((b, k) => blocks[at + k] === b);
  const taken = new Set<number>();

  const hunks: (Hunk & { waiting: boolean })[] = [];
  for (const sg of stored) {
    let at = sg.start;
    if (sg.before.length) {
      if (!matches(at, sg.before)) at = blocks.findIndex((_b, i) => !taken.has(i) && matches(i, sg.before));
      if (at < 0) continue;
    } else {
      if (sg.prev !== undefined && blocks[at - 1] !== sg.prev) {
        const i = blocks.indexOf(sg.prev);
        if (i >= 0) at = i + 1;
      }
      if (at > blocks.length) continue;
    }
    for (let k = 0; k < sg.before.length; k++) taken.add(at + k);
    // Those saved when a run of rewritten blocks was one change come apart too.
    const pairs = sg.applied ? align(sg.after, sg.before) : align(sg.before, sg.after);
    pairs.forEach((pair, k) => {
      const end = at + (sg.applied ? pair.after : pair.before).length;
      hunks.push({
        id: pairs.length > 1 ? `${sg.id}.${k}` : sg.id,
        requestId: sg.requestId,
        from: starts[at],
        to: starts[end],
        ...pair,
        streaming: false,
        waiting: !sg.applied,
      });
      at = end;
    });
  }
  const tr = view.state.tr;
  let shift = 0;
  const placed = hunks
    .sort((a, b) => a.from - b.from)
    .map(({ waiting, ...h }): Hunk => {
      const at = { ...h, from: h.from + shift, to: h.to + shift };
      if (!waiting) return at;
      const [applied] = applyHunks(tr, view.state, [at]);
      shift += applied.to - at.to;
      return applied;
    });
  view.dispatch(tr.setMeta(suggestionsKey, { type: "restore", hunks: placed } satisfies Meta).setMeta("addToHistory", false));
}

/**
 * Whether a request in flight covers this range (a request with no target covers the whole
 * document). Two requests never work on the same blocks.
 */
export function busyWith(state: EditorState, from: number, to: number): boolean {
  return (suggestionsKey.getState(state)?.requests ?? []).some(
    (r) => !r.target || (r.target.from < Math.max(to, from + 1) && from < Math.max(r.target.to, r.target.from + 1)),
  );
}
