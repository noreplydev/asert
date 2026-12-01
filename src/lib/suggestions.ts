import { Extension } from "@tiptap/core";
import { DOMParser as PMDOMParser, type Node as PMNode } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Mapping, type StepMap } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { diffWordsWithSpace } from "diff";
import DOMPurify from "dompurify";
import { buildSegments, highlightHunk, isTable, sameKind } from "./diff";
import { figureElement, isFigureLine } from "./figureLine";

/**
 * Claude's proposals live as decorations over the real document instead of a separate review mode:
 * the doc stays editable, each hunk keeps its position through edits, and accepting one is an
 * ordinary (undoable) transaction.
 */

export interface Hunk {
  id: string;
  requestId: number;
  /** Bounds of the original top-level blocks it replaces; from === to for a pure insertion. */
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
  /** What's coming, which picks the placeholder: ghost text, or a frame being sketched. */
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
}

type Meta =
  | { type: "begin"; request: Request }
  | { type: "proposal"; id: number; hunks: Hunk[]; frontier: Request["frontier"]; live: Request["live"] }
  | { type: "live"; id: number; live: Request["live"] }
  | { type: "end"; id: number; keep: boolean }
  | { type: "restore"; hunks: Hunk[] }
  | { type: "remove"; ids: string[] };

export const suggestionsKey = new PluginKey<SuggestionState>("aiSuggestions");

/** Dispatched on the editor DOM when a suggestion's "Editar" is clicked; `detail` is the hunk id. */
export const REFINE_EVENT = "sg-refine";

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

function mapHunks(hunks: Hunk[], tr: Transaction): Hunk[] {
  const out: Hunk[] = [];
  for (const h of hunks) {
    let { from, to } = h;
    let alive = true;
    for (const map of tr.mapping.maps) {
      if (from !== to && touches(map, from, to)) {
        alive = false;
        break;
      }
      from = map.map(from, 1);
      to = map.map(to, -1);
      if (to < from) to = from;
    }
    if (alive) out.push({ ...h, from, to });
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
          init: () => ({ hunks: [], requests: [] }),
          apply(tr, value) {
            let { hunks, requests } = value;
            if (tr.docChanged) {
              hunks = mapHunks(hunks, tr);
              requests = requests.map((r) => trackRequest(r, tr));
            }
            const meta = tr.getMeta(suggestionsKey) as Meta | undefined;
            if (!meta) return hunks === value.hunks && requests === value.requests ? value : { hunks, requests };

            switch (meta.type) {
              case "begin":
                return { hunks, requests: [...requests, meta.request] };
              case "proposal": {
                const request = requests.find((r) => r.id === meta.id);
                if (!request) return { hunks, requests };
                // Blocks already under review are locked: a request never overwrites another's suggestion.
                const kept = hunks.filter((h) => h.requestId !== request.id);
                const fresh = meta.hunks.filter((f) => !kept.some((h) => overlaps(f, h)));
                return {
                  hunks: [...kept, ...fresh].sort((a, b) => a.from - b.from),
                  requests: requests.map((r) => (r === request ? { ...r, frontier: meta.frontier, live: meta.live } : r)),
                };
              }
              case "live":
                return { hunks, requests: requests.map((r) => (r.id === meta.id ? { ...r, live: meta.live } : r)) };
              case "end":
                return {
                  hunks: meta.keep ? hunks : hunks.filter((h) => h.requestId !== meta.id),
                  requests: requests.filter((r) => r.id !== meta.id),
                };
              case "remove":
                return { hunks: hunks.filter((h) => !meta.ids.includes(h.id)), requests };
              case "restore":
                return { hunks: meta.hunks, requests };
            }
          },
        },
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

function sanitize(html: string): string {
  return DOMPurify.sanitize(html, { ADD_ATTR: ["data-type", "data-checked"] });
}

/** Lucide line icons, inlined: widgets are plain DOM, outside React. */
const icon = (paths: string) =>
  `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  x: icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  pencil: icon('<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>'),
  check: icon('<path d="M20 6 9 17l-5-5"/>'),
  fold: icon('<path d="m18 15-6-6-6 6"/>'),
  unfold: icon('<path d="m6 9 6 6 6-6"/>'),
};

/**
 * Words on the suggestion UI. The editor speaks Spanish; the English landing swaps them before it
 * mounts its live demo (they never share a page). `refine: null` drops the button where no prompt answers it.
 */
export const suggestionText = {
  hide: "Ocultar",
  hideTitle: "Plegar la sugerencia: sigue pendiente",
  reject: "Rechazar",
  rejectTitle: "Descartar esta sugerencia",
  refine: "Editar" as string | null,
  refineTitle: "Pedir otro ajuste a esta sugerencia",
  accept: "Aceptar",
  acceptTitle: "Aplicar esta sugerencia",
  changes: (n: number) => (n === 1 ? "Cambio" : "Cambios"),
  chipTitle: "Cambio pendiente: ver la sugerencia",
  writing: "Escribiendo",
};

/** Suggestions folded down to their chip; widgets are rebuilt on every change, so the choice lives here. */
const folded = new Set<string>();

/**
 * Proposals float over the text below instead of taking space in it: the document only moves when
 * one is accepted. The element in the flow is a zero-height anchor; `card` is what shows.
 */
function floating(className: string): { anchor: HTMLElement; card: HTMLElement } {
  const anchor = document.createElement("div");
  anchor.className = className;
  anchor.contentEditable = "false";
  const card = document.createElement("div");
  card.className = "sg-pop";
  anchor.appendChild(card);
  return { anchor, card };
}

/** Stretches of text a suggestion changes, counted the way a reader would: neighbouring words are one change. */
function changeCount(before: string[], after: string[]): number {
  const text = (html: string[]) => html.filter((b) => !isFigureLine(b)).join(" ").replace(/<[^>]*>/g, " ");
  let count = 0;
  let open = false;
  for (const part of diffWordsWithSpace(text(before), text(after))) {
    if (part.added || part.removed) {
      if (!open) count++;
      open = true;
    } else if (/[\p{L}\p{N}]/u.test(part.value)) {
      open = false;
    }
  }
  // A swapped drawing has no words to compare, but it is still a change.
  return Math.max(count, 1);
}

/** Folds every suggestion in the editor, as a document opened with pending changes shows them. */
export function foldAll(view: EditorView) {
  for (const h of suggestionsKey.getState(view.state)?.hunks ?? []) folded.add(h.id);
  view.dom.querySelectorAll<HTMLElement>(".sg-new[data-hunk]").forEach((anchor) => anchor.classList.add("folded"));
}

function setFolded(anchor: HTMLElement, id: string, fold: boolean) {
  if (fold) folded.add(id);
  else folded.delete(id);
  anchor.classList.toggle("folded", fold);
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
    const key = `${requestId}:${b}`;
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

/**
 * `shown` is what the card displays when that differs from the hunk itself: one cell of a table,
 * whose card grows leftwards (`end`) when the cell sits in the table's right half.
 */
function widget(view: EditorView, h: Hunk, shown?: { before: string[]; after: string[]; end: boolean }): HTMLElement {
  const place = shown ? `sg-cell ${shown.end ? "sg-cell-end" : ""}` : "";
  const { anchor, card: el } = floating(`sg-new ${h.streaming ? "streaming" : ""} ${h.after.length === 0 ? "empty" : ""} ${place}`);
  if (shown) h = { ...h, before: shown.before, after: shown.after };
  anchor.dataset.hunk = h.id;

  if (h.after.length) {
    const body = document.createElement("div");
    body.className = "sg-body";
    // Word highlights would land inside a drawing's SVG text; figures show as they are.
    // A table made from text (or back) is all new, even where it reuses words.
    const base = h.before.some(isTable) === h.after.some(isTable) ? h.before : [];
    const marked = highlightHunk(base, h.after).new.map((html, i) => (isFigureLine(h.after[i] ?? "") ? h.after[i] : html));
    fillBlocks(body, marked, revealProgress(h.requestId, h.after));
    el.appendChild(body);
  }

  if (!h.streaming) {
    const actions = document.createElement("div");
    actions.className = "sg-actions";
    const btn = (icon: string, text: string, cls: string, title: string, run: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.title = title;
      b.innerHTML = `${icon}<span>${text}</span>`;
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", run);
      actions.appendChild(b);
    };
    const t = suggestionText;
    btn(ICONS.fold, t.hide, "sg-fold", t.hideTitle, () => setFolded(anchor, h.id, true));
    btn(ICONS.x, t.reject, "sg-reject", t.rejectTitle, () => rejectSuggestions(view, [h.id]));
    // Refining rewrites text; a drawing is regenerated from its selection instead.
    if (t.refine && h.after.length && !h.after.every(isFigureLine)) {
      // The app owns the prompt UI; the widget only announces which suggestion to refine.
      btn(ICONS.pencil, t.refine, "sg-refine", t.refineTitle, () =>
        view.dom.dispatchEvent(new CustomEvent(REFINE_EVENT, { detail: h.id })),
      );
    }
    const sep = document.createElement("span");
    sep.className = "sg-sep";
    actions.appendChild(sep);
    btn(ICONS.check, t.accept, "sg-accept", t.acceptTitle, () => acceptSuggestions(view, [h.id]));
    const row = document.createElement("div");
    row.className = "sg-foot";
    row.appendChild(actions);
    el.appendChild(row);

    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "sg-chip";
    chip.title = t.chipTitle;
    const n = changeCount(h.before, h.after);
    chip.innerHTML = `<span class="sg-chip-count">${n}</span><span>${t.changes(n)}</span>${ICONS.unfold}`;
    chip.addEventListener("mousedown", (e) => e.preventDefault());
    chip.addEventListener("click", () => setFolded(anchor, h.id, false));
    anchor.appendChild(chip);
    if (folded.has(h.id)) anchor.classList.add("folded");
  }
  return anchor;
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

interface CellChange {
  row: number;
  col: number;
  /** Cells in its row. */
  cols: number;
  /** The cell's inner HTML (its blocks) on each side. */
  before: string;
  after: string;
}

/** The one cell that differs between a hunk's old and new table, when the tables match otherwise. */
function changedCell(h: Hunk): CellChange | null {
  if (h.before.length !== 1 || h.after.length !== 1 || !isTable(h.before[0]) || !isTable(h.after[0])) return null;
  const rows = (html: string) =>
    Array.from(new globalThis.DOMParser().parseFromString(html, "text/html").querySelectorAll("table > tbody > tr")).map((tr) =>
      Array.from(tr.children),
    );
  const a = rows(h.before[0]);
  const b = rows(h.after[0]);
  if (a.length !== b.length) return null;
  let change: CellChange | null = null;
  for (let r = 0; r < a.length; r++) {
    if (a[r].length !== b[r].length) return null;
    for (let c = 0; c < a[r].length; c++) {
      if (a[r][c].outerHTML === b[r][c].outerHTML) continue;
      if (change) return null;
      change = { row: r, col: c, cols: a[r].length, before: a[r][c].innerHTML, after: b[r][c].innerHTML };
    }
  }
  return change;
}

/** The live cell node at a change's row and column, and its position. */
function cellAt(table: PMNode, tablePos: number, change: CellChange): { node: PMNode; pos: number } | null {
  if (change.row >= table.childCount) return null;
  let pos = tablePos + 1;
  for (let r = 0; r < change.row; r++) pos += table.child(r).nodeSize;
  const row = table.child(change.row);
  if (change.col >= row.childCount) return null;
  pos += 1;
  for (let c = 0; c < change.col; c++) pos += row.child(c).nodeSize;
  return { node: row.child(change.col), pos };
}

function buildDecorations(state: EditorState): DecorationSet {
  const plugin = suggestionsKey.getState(state);
  if (!plugin) return DecorationSet.empty;
  const decos: Decoration[] = [];
  const doc = state.doc;

  for (const h of plugin.hunks) {
    const nodes: { node: PMNode; pos: number }[] = [];
    doc.nodesBetween(h.from, h.to, (node, pos) => {
      if (pos >= h.from && pos + node.nodeSize <= h.to) nodes.push({ node, pos });
      return false;
    });
    // A table where only one cell changed is reviewed in that cell, not as a whole new table.
    const cell = nodes.length === 1 && nodes[0].node.type.name === "table" ? changedCell(h) : null;
    const at = cell && cellAt(nodes[0].node, nodes[0].pos, cell);
    if (cell && at) {
      const old = textRuns(at.node, at.pos);
      const next = textRuns(parseBlocks(state, [cell.after]), 0).text;
      for (const [from, to] of removedRanges(old.text, next)) {
        decos.push(Decoration.inline(old.at(from), old.at(to), { class: "sg-del" }));
      }
      decos.push(Decoration.node(at.pos, at.pos + at.node.nodeSize, { class: "sg-old-cell" }));
      decos.push(
        Decoration.widget(at.pos + at.node.nodeSize - 1, (view) => widget(view, h, { before: [cell.before], after: [cell.after], end: cell.col >= cell.cols / 2 }), {
          side: 1,
          key: `${h.id}:cell:${h.streaming}:${cell.after.length}:${cell.after.slice(-40)}`,
          ignoreSelection: true,
          stopEvent: () => true,
        }),
      );
      continue;
    }
    // A redrawn figure is reviewed inside its own frame (old/new toggle), not struck with a widget below.
    if (nodes.length === 1 && nodes[0].node.type.name === "figure" && h.after.length === 1 && isFigureLine(h.after[0])) {
      const { node, pos } = nodes[0];
      decos.push(Decoration.node(pos, pos + node.nodeSize, {}, { figureReview: { id: h.id, line: h.after[0] } }));
      continue;
    }

    // A block edited in place gets word marks; blocks removed outright are struck whole.
    const paired = nodes.length === 1 && h.before.length === 1 && h.after.length === 1 && sameKind(h.before[0], h.after[0]);
    if (paired) {
      const old = textRuns(nodes[0].node, nodes[0].pos);
      const next = textRuns(parseBlocks(state, h.after).firstChild ?? nodes[0].node, 0).text;
      for (const [from, to] of removedRanges(old.text, next)) {
        decos.push(Decoration.inline(old.at(from), old.at(to), { class: "sg-del" }));
      }
    }

    for (const { node, pos } of nodes) {
      decos.push(Decoration.node(pos, pos + node.nodeSize, { class: paired ? "sg-old" : "sg-old sg-gone" }));
    }

    decos.push(
      Decoration.widget(h.to, (view) => widget(view, h), {
        side: 1,
        key: `${h.id}:${h.streaming}:${h.after.join("").length}:${h.after.join("").slice(-40)}`,
        ignoreSelection: true,
        stopEvent: () => true,
      }),
    );
  }

  for (const req of plugin.requests) {
    if (req.rewrite && req.target && req.target.to > req.target.from) {
      doc.nodesBetween(req.target.from, req.target.to, (node, pos) => {
        if (pos >= req.target!.from && pos + node.nodeSize <= req.target!.to && node.type.name !== "figure") {
          // The block Claude is going through shows its progress instead of fading with the rest.
          const hosting = req.live && req.live.from >= pos && req.live.to <= pos + node.nodeSize;
          decos.push(Decoration.node(pos, pos + node.nodeSize, { class: hosting ? "sg-live-host" : "sg-target" }));
        }
        return false;
      });
    }
    if (req.live) decos.push(...liveMarks(doc, req.live));
    if (req.frontier?.after.length) {
      const f = req.frontier;
      // One card for everything streamed so far: separate floating cards at one spot would stack.
      // Rebuilt per block, it doesn't restart the reveal: revealProgress keys it by content.
      decos.push(
        Decoration.widget(
          f.pos,
          () => {
            const { anchor, card } = floating("sg-new streaming");
            fillBlocks(card, f.after, revealProgress(req.id, f.after));
            return anchor;
          },
          { side: -1000, key: `${req.id}:frontier:${f.after.length}:${f.after.join("").length}`, ignoreSelection: true },
        ),
      );
    }
    // Redrawing a figure: it keeps its frame and animates inside it, instead of a ghost paragraph below.
    const redrawn = req.target && !req.frontier ? doc.nodeAt(req.target.from) : null;
    if (redrawn?.type.name === "figure") {
      decos.push(Decoration.node(req.target!.from, req.target!.from + redrawn.nodeSize, {}, { figureRedraw: req.label }));
    } else {
      // Writing into an empty block: the indicator takes that line's place instead of sitting under it.
      // Only a text block counts as empty: a drawing has no text either, but its indicator goes below it.
      const intoEmpty =
        req.target && doc.nodeAt(req.target.from)?.isTextblock && doc.textBetween(req.target.from, req.target.to).trim() === "";
      const at = req.frontier?.pos ?? (intoEmpty ? req.target?.from : req.target?.to);
      const source: PMNode[] = [];
      if (req.rewrite && req.target && !intoEmpty && !req.frontier) {
        doc.nodesBetween(req.target.from, req.target.to, (node, pos) => {
          if (pos >= req.target!.from && pos + node.nodeSize <= req.target!.to && node.type.name !== "figure") source.push(node);
          return false;
        });
      }
      if (at !== undefined) {
        decos.push(
          Decoration.widget(
            at,
            () => (req.kind === "figure" ? drawingIndicator(req.label) : writingIndicator(req.label, source)),
            { side: -1, key: `writing:${req.id}:${source.length ? "caption" : "ghost"}`, ignoreSelection: true },
          ),
        );
      }
    }
  }
  return DecorationSet.create(doc, decos);
}

/** Ghost paragraph shape: each line's share of the column. */
const GHOST_LINES = [0.94, 0.86, 0.58];
const LETTERS = "abcdefghijklmnopqrstuvwxyzáéíóúñ";
/** Pixels per second each line drifts left, and how often letters flip. */
const DRIFT_PX = 14;
const FLIPS_PER_SEC = 6;
const FLIP_RATE = 0.04;

function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** A run of made-up words, different for each line. */
function wordStream(row: number, length = 260): string {
  let out = "";
  let i = 0;
  while (out.length < length) {
    const len = 2 + Math.floor(rand(row * 1000 + i) * 8);
    for (let k = 0; k < len; k++) out += LETTERS[Math.floor(rand(row * 7919 + i * 31 + k) * LETTERS.length)];
    out += " ";
    i++;
  }
  return out;
}

/** A few letters swapped per tick, like text still settling. */
function flip(words: string, row: number, tick: number): string {
  let out = "";
  for (let g = 0; g < words.length; g++) {
    const c = words[g];
    out += c !== " " && rand(g * 13 + tick * 7 + row) < FLIP_RATE ? LETTERS[Math.floor(rand(g + tick) * LETTERS.length)] : c;
  }
  return out;
}

/** A few lines of drifting, half-formed words (the paragraph that hasn't arrived yet) over "Escribiendo█". */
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

/** Rewriting a selection: the selection itself breathes in place (`.sg-target`), so only the caption goes under it. */
function captionIndicator(label: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "sg-writing sg-writing-caption";
  el.contentEditable = "false";
  const caption = document.createElement("div");
  caption.className = "sg-writing-label";
  caption.textContent = label;
  caption.insertAdjacentHTML("beforeend", '<span class="sg-caret">█</span>');
  el.appendChild(caption);
  return floatChildren(el);
}

/** Moves an indicator's content into a layer over the text, leaving a zero-height anchor in the flow. */
function floatChildren(el: HTMLElement): HTMLElement {
  const layer = document.createElement("div");
  layer.className = "sg-float";
  layer.append(...Array.from(el.childNodes));
  el.appendChild(layer);
  return el;
}

function writingIndicator(label: string, source: PMNode[] = []): HTMLElement {
  // Made-up words under the user's text read as Claude scrambling it; they only fill an empty spot.
  if (source.some((n) => n.textContent.trim())) return captionIndicator(label);
  const el = document.createElement("div");
  el.className = "sg-writing";
  el.contentEditable = "false";
  const lines = GHOST_LINES.map((share, i) => {
    const row = document.createElement("div");
    row.className = "sg-ghost";
    row.style.width = `${share * 100}%`;
    const text = document.createElement("span");
    row.appendChild(text);
    el.appendChild(row);
    return { text, words: wordStream(i) };
  });
  const caption = document.createElement("div");
  caption.className = "sg-writing-label";
  caption.textContent = label;
  caption.insertAdjacentHTML("beforeend", '<span class="sg-caret">█</span>');
  el.appendChild(caption);

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  let seen = false;
  let lastTick = -1;
  const frame = (now: number) => {
    // ProseMirror drops the widget without notice; stop once it has left the page.
    if (!el.isConnected) {
      if (!seen && now - start < 5000) requestAnimationFrame(frame);
      return;
    }
    seen = true;
    const t = reduced ? 0 : (now - start) / 1000;
    const tick = Math.floor(t * FLIPS_PER_SEC);
    lines.forEach(({ text, words }, i) => {
      // Two copies side by side so the drift wraps without a seam.
      if (tick !== lastTick) {
        const w = flip(words, i, tick);
        text.textContent = w + w;
      }
      const loop = text.offsetWidth / 2;
      text.style.transform = `translateX(${-((t * DRIFT_PX + i * 37) % loop)}px)`;
    });
    lastTick = tick;
    if (!reduced) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return floatChildren(el);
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

/** Diffs the (partial or final) proposal against the snapshot and places the hunks in the live doc. */
export function updateProposal(view: EditorView, id: number, proposal: string[], final: boolean) {
  const req = suggestionsKey.getState(view.state)?.requests.find((r) => r.id === id);
  if (!req) return;
  const starts = blockStarts(req.base);
  const segments = buildSegments(req.blocks.join("\n"), proposal.join("\n"));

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
      frontier = { pos: placed.from, after: seg.after };
      // The open line rewrites the first original block its closed lines haven't paired with.
      const k = oldIndex - seg.before.length + seg.after.length;
      if (seg.after.length < seg.before.length) {
        liveRange = { from: req.mapping.map(starts[k], 1), to: req.mapping.map(starts[k + 1], -1) };
      }
      return;
    }
    if (from0 !== to0 && (fromR.deleted || toR.deleted || req.dirty.some((d) => overlaps(d, placed)))) return;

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
  view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "proposal", id, hunks, frontier, live } satisfies Meta));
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

export function acceptSuggestions(view: EditorView, ids?: string[]) {
  const all = suggestionsKey.getState(view.state)?.hunks ?? [];
  const chosen = all.filter((h) => !h.streaming && (!ids || ids.includes(h.id)));
  if (!chosen.length) return;
  let tr = view.state.tr;
  // Back to front so earlier positions stay valid.
  for (const h of [...chosen].sort((a, b) => b.from - a.from)) {
    tr = tr.replaceWith(h.from, h.to, parseBlocks(view.state, h.after).content);
  }
  tr.setMeta(suggestionsKey, { type: "remove", ids: chosen.map((h) => h.id) } satisfies Meta);
  view.dispatch(tr);
  view.focus();
}

export function rejectSuggestions(view: EditorView, ids?: string[]) {
  const all = suggestionsKey.getState(view.state)?.hunks ?? [];
  const chosen = all.filter((h) => !h.streaming && (!ids || ids.includes(h.id)));
  if (!chosen.length) return;
  view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "remove", ids: chosen.map((h) => h.id) } satisfies Meta));
}

/** Brings a suggestion's original to the middle of the view, leaving it folded or open as it was. */
export function revealSuggestion(view: EditorView, h: Hunk) {
  // A one-cell suggestion lives in its cell: centre that, not the whole table.
  const cell = view.dom.querySelector(`.sg-new[data-hunk="${CSS.escape(h.id)}"]`)?.closest("td, th");
  const dom = cell ?? view.nodeDOM(h.from) ?? view.domAtPos(h.from).node;
  const el = dom instanceof HTMLElement ? dom : dom.parentElement;
  el?.scrollIntoView({ block: "center", behavior: "smooth" });
}

/** The hunk's place in the live document as top-level block indices: where it starts, how many it replaces. */
export function hunkBlocks(state: EditorState, h: Hunk): { start: number; count: number } {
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
 * A suggestion as saved with the document: block indices plus the exact HTML it replaces,
 * since editor positions don't survive a reload.
 */
export interface StoredSuggestion {
  id: string;
  requestId: number;
  start: number;
  before: string[];
  after: string[];
  /** For pure insertions, which have no original text to find: the block they follow. */
  prev?: string;
}

/** `serialize` is blocks.ts's serializeBlock, passed in because blocks.ts already depends on this module. */
export function storeSuggestions(state: EditorState, serialize: (node: PMNode) => string): StoredSuggestion[] {
  const hunks = suggestionsKey.getState(state)?.hunks ?? [];
  return hunks
    .filter((h) => !h.streaming)
    .map((h) => {
      const { start } = hunkBlocks(state, h);
      const sg: StoredSuggestion = { id: h.id, requestId: h.requestId, start, before: h.before, after: h.after };
      if (!h.before.length && start > 0) sg.prev = serialize(state.doc.child(start - 1));
      return sg;
    });
}

/**
 * Puts saved suggestions back. Each one is placed where its original text still is (at the
 * saved index, else wherever that text now appears); one whose text is gone is dropped.
 */
export function restoreSuggestions(view: EditorView, stored: StoredSuggestion[], blocks: string[]) {
  const starts = blockStarts(view.state.doc);
  const matches = (at: number, before: string[]) => before.every((b, k) => blocks[at + k] === b);
  const taken = new Set<number>();

  const hunks: Hunk[] = [];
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
    hunks.push({
      id: sg.id,
      requestId: sg.requestId,
      from: starts[at],
      to: starts[at + sg.before.length],
      before: sg.before,
      after: sg.after,
      streaming: false,
    });
    // A document opens readable: earlier suggestions wait as chips, not cards over its text.
    folded.add(sg.id);
  }
  view.dispatch(view.state.tr.setMeta(suggestionsKey, { type: "restore", hunks: hunks.sort((a, b) => a.from - b.from) } satisfies Meta));
}

/** Whether a range touches blocks that already carry a pending suggestion (and so can't be edited by Claude again). */
/**
 * Whether a request in flight covers this range (a request with no target covers the whole
 * document). Two requests never work on the same blocks.
 */
export function busyWith(state: EditorState, from: number, to: number): boolean {
  return (suggestionsKey.getState(state)?.requests ?? []).some(
    (r) => !r.target || (r.target.from < Math.max(to, from + 1) && from < Math.max(r.target.to, r.target.from + 1)),
  );
}

/** Why a range can't be edited right now: Claude is working on it, or its proposal awaits review. */
export function lockedBy(state: EditorState, from: number, to: number): "request" | "review" | null {
  if (busyWith(state, from, to)) return "request";
  return inReview(state, from, to) ? "review" : null;
}

export function inReview(state: EditorState, from: number, to: number): boolean {
  const hunks = suggestionsKey.getState(state)?.hunks ?? [];
  return hunks.some((h) => h.from < h.to && h.from < Math.max(to, from + 1) && from < h.to);
}
