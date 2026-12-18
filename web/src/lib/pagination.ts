import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { TableMap } from "@tiptap/pm/tables";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { type Margins, PAGE_MM, formatMargins, parseMargins, sameMargins } from "./margins";
import { parsePageImage, placeImage } from "./pageImage";
import { LOCK_META, type PageSetting, SETTING_META, carriesSettings, lockedSpans } from "./pageSettings";
import type { PageLayout } from "./protocol";

/** Geometry in CSS px; must match `.page` (210 × 297 mm) in styles.css. */
export const MM = 96 / 25.4;
export const SHEET = 297 * MM;
export const SHEET_W = 210 * MM;
export const GAP = 28;
/** Distance from one page's text area to the next, in editor coordinates. */
export const STRIDE = SHEET + GAP;
export const NARROW = "(max-width: 900px)";

/** The sheet's margins in px, read from the `.page` padding that holds the editor. */
export function pageMargins(dom: HTMLElement): { top: number; right: number; bottom: number; left: number } {
  const page = dom.closest<HTMLElement>(".page");
  const style = page ? getComputedStyle(page) : null;
  const px = (v: string | undefined) => parseFloat(v ?? "") || 0;
  return {
    top: px(style?.paddingTop),
    right: px(style?.paddingRight),
    bottom: px(style?.paddingBottom),
    left: px(style?.paddingLeft),
  };
}

interface PageGap {
  /** Top-level block (or widget's position) that starts the next page, or a table row. */
  pos: number;
  /** Before the widget that crosses the sheet (low), or after every widget at a block boundary (high). */
  side: number;
  height: number;
  /** Between two rows of a table taller than a sheet: the gap has to be a row itself, spanning this many columns. */
  row?: number;
}

/**
 * Everything a sheet is laid out by, resolved: its margins are its own or the document's, which only `custom` tells
 * apart, so nothing reading them falls back to anything.
 */
export interface PageConfig {
  margins: Margins;
  bg: string | null;
  /** As the block carries it (pageImage.ts), so layouts compare it as a string. */
  image: string | null;
  custom: boolean;
  locked: boolean;
}

/** A top-level block, the sheet it starts on and that sheet's side margins, mm. */
interface Side {
  pos: number;
  sheet: number;
  left: number;
  right: number;
}

interface Layout {
  gaps: PageGap[];
  sides: Side[];
  pages: PageConfig[];
}

/** Margins a ruler is being dragged to, laid out in place of the sheet's own until release writes them. */
interface Preview {
  sheet: number;
  margins: Margins | null;
}

const PREVIEW = "sheetMarginsPreview";

interface State extends Layout {
  /** Whether the last transaction was a layout write, so it doesn't schedule another measure. */
  ours: boolean;
  preview?: Preview;
}

const key = new PluginKey<State>("pagination");

/** Gap side before any widget at its position: suggestion, frontier and indicator widgets all sit above it. */
const BEFORE_WIDGETS = -2000;
/** Gap side after them: widgets at a block boundary belong to the block before it. */
const AFTER_WIDGETS = 10000;

/**
 * Pushes every block, and every widget (proposals, indicators), that would cross a sheet's bottom
 * margin to the next sheet. Elements are measured without gaps (natural layout). Tables break between
 * rows instead, once their first row fits; any other block taller than a sheet overflows.
 */
function layout(view: EditorView, sheets: PageConfig[], preview?: Preview): Layout & { height: number } {
  const dom = view.dom as HTMLElement;
  const origin = dom.getBoundingClientRect().top;
  const base = defaultMargins(dom);
  const own: (Margins | null)[] = [];
  const bgs: (string | null)[] = [];
  const images: (string | null)[] = [];
  const locks: boolean[] = [];
  /** Each top-level block's locked page, by the index of its first block; -1 outside one. */
  const lockOf = new Map<number, number>();
  for (const span of lockedSpans(view.state.doc)) {
    let pos = span.from;
    for (let k = 0; k < span.count; k++) {
      lockOf.set(pos, span.index);
      pos += view.state.doc.nodeAt(pos)!.nodeSize;
    }
  }
  let prevLock = -1;
  const mm = (k: number) => (sheets[k]?.custom ? sheets[k].margins : base);
  /** Where the editor's own top sits: sheet 0's text, which the page's padding is set to. */
  const t0 = mm(0).top * MM;
  // In editor coordinates, measured from sheet 0's text.
  const textTop = (k: number) => k * STRIDE + mm(k).top * MM - t0;
  const textEnd = (k: number) => k * STRIDE + SHEET - mm(k).bottom * MM - t0;
  /** The sheet a block starting at `y` is laid out on: below its text's end, it crosses on to the next. */
  const pageAt = (y: number) => {
    let k = Math.max(0, Math.floor((y + t0) / STRIDE));
    while (k > 0 && textTop(k) > y + 0.5) k--;
    return k;
  };
  const sides: { pos: number; page: number }[] = [];

  const posOf = new Map<Node, number>();
  view.state.doc.forEach((_node, offset) => {
    const el = view.nodeDOM(offset);
    if (el) posOf.set(el, offset);
  });

  const gaps: PageGap[] = [];
  let shift = 0;
  let prevBottom = 0;
  let prevMarginBottom = 0;
  let end = 0;
  // Sheets only move forward: a block can start above the one before it (text beside a float
  // starts level with the float's margin), and measuring it on the earlier sheet would break that
  // sheet a second time.
  let minPage = 0;

  /** Lands what starts at `top` on the next sheet's top edge, past anything above that overflowed its sheet. */
  const push = (pos: number, side: number, page: number, top: number, mt: number, gapTop: number, row?: number) => {
    let next = page + 1;
    while (textTop(next) - mt < gapTop) next++;
    const target = textTop(next);
    gaps.push({ pos, side, height: target - mt - gapTop, row });
    minPage = next;
    shift += target - top;
  };

  /**
   * Breaks a table between rows; a row taller than a sheet overflows. When not even the first fits, `move` takes the
   * whole table on: a gap above the first row would leave the table's empty top on the sheet before.
   */
  const splitRows = (table: HTMLElement, tablePos: number, move?: () => void) => {
    const node = view.state.doc.nodeAt(tablePos);
    if (!node) return;
    // A wider span would add phantom columns to the fixed layout and squeeze the real ones.
    const map = TableMap.get(node);
    const cols = map.width;
    // A row a cell above reaches into can't start a sheet: the break would cut that cell in two.
    const continues = (r: number) => r > 0 && map.map.slice(r * cols, (r + 1) * cols).some((cell, c) => cell === map.map[(r - 1) * cols + c]);
    // The row that resumes on a new sheet gains a top border it doesn't have when measured: the gap
    // gives that border's width back, or every later sheet would drift down by it.
    const cell = table.querySelector("td, th");
    const border = cell ? parseFloat(getComputedStyle(cell).borderRightWidth) || 0 : 0;
    const rows: { pos: number; tr: HTMLElement | null }[] = [];
    node.forEach((_row, offset) => {
      const tr = view.nodeDOM(tablePos + 1 + offset) as HTMLElement | null;
      rows.push({ pos: tablePos + 1 + offset, tr: tr?.parentElement?.closest("table") === table ? tr : null });
    });
    let prevRowBottom: number | null = null;
    for (let i = 0; i < rows.length; i++) {
      const { pos: rowPos, tr } = rows[i];
      let last = i;
      while (last + 1 < rows.length && continues(last + 1)) last++;
      const end = rows[last].tr ?? tr;
      i = last;
      if (!tr || !end) continue;
      const top = tr.getBoundingClientRect().top - origin + shift;
      const bottom = end.getBoundingClientRect().bottom - origin + shift;
      const page = Math.max(pageAt(top), minPage);
      minPage = page;
      const firstOnPage = top - textTop(page) < 1;
      if (!firstOnPage && (bottom > textEnd(page) + 0.5 || top >= textEnd(page))) {
        if (prevRowBottom !== null) push(rowPos, AFTER_WIDGETS, page, top, border, prevRowBottom, cols);
        else move?.();
        prevRowBottom = end.getBoundingClientRect().bottom - origin + shift;
      } else {
        prevRowBottom = bottom;
      }
    }
  };

  for (const el of Array.from(dom.children) as HTMLElement[]) {
    // Proposals and progress float over the text (zero-height anchors): nothing to place on a sheet.
    if (el.matches(".sg-new, .sg-writing")) continue;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const mt = parseFloat(style.marginTop) || 0;
    const mb = parseFloat(style.marginBottom) || 0;
    const top = rect.top - origin + shift;
    const bottom = rect.bottom - origin + shift;
    const page = Math.max(pageAt(top), minPage);
    minPage = page;
    const pageEnd = textEnd(page);
    let pos = posOf.get(el);
    let side = AFTER_WIDGETS;
    // A decoration widget has no node: it moves by a gap placed at its position, just before it.
    if (pos === undefined) {
      try {
        pos = view.posAtDOM(el, 0);
        side = BEFORE_WIDGETS;
      } catch {
        pos = undefined;
      }
    }
    const firstOnPage = top - textTop(page) < 1;

    const crosses = bottom > pageEnd + 0.5 || top >= pageEnd;
    const node = side === AFTER_WIDGETS && pos !== undefined ? view.state.doc.nodeAt(pos) : null;
    // A locked page is its own sheet: what comes before or after it, another locked page too, never shares one.
    const lock = node ? (lockOf.get(pos!) ?? -1) : prevLock;
    const lockEdge = lock !== prevLock;
    prevLock = lock;
    const table = el.tagName === "TABLE" && side === AFTER_WIDGETS && pos !== undefined;
    /** The sheet this block starts on once placed. */
    let start = page;
    // The gap sits after the previous element's bottom margin and before this one's top margin.
    const move = () => {
      push(pos!, side, page, top, mt, prevBottom + prevMarginBottom);
      start = minPage;
    };
    if (lockEdge && pos !== undefined && !firstOnPage) {
      move();
      // Now at the top of its own sheet, a table longer than it still breaks between rows.
      if (table) splitRows(el, pos);
    } else if (crosses && table) {
      splitRows(el, pos!, firstOnPage ? undefined : move);
    } else if (pos !== undefined && pos > 0 && !firstOnPage && crosses) {
      move();
    }
    if (side === AFTER_WIDGETS && pos !== undefined) {
      sides.push({ pos, page: start });
      const m = parseMargins(node?.attrs.pageMargins);
      if (m) own[start] ??= m;
      if (node?.attrs.pageBg) bgs[start] ??= node.attrs.pageBg;
      if (node?.attrs.pageImage) images[start] ??= node.attrs.pageImage;
      if (lock >= 0) locks[start] = true;
    }
    prevBottom = rect.bottom - origin + shift;
    prevMarginBottom = mb;
    end = Math.max(end, prevBottom);
  }

  const count = pageAt(Math.max(end - 1, 0)) + 1;
  if (preview) own[preview.sheet] = preview.margins;
  const pages = Array.from({ length: count }, (_, k): PageConfig => ({ margins: own[k] ?? base, bg: bgs[k] ?? null, image: images[k] ?? null, custom: !!own[k], locked: !!locks[k] }));
  return {
    gaps,
    sides: sides.map(({ pos, page }) => ({ pos, sheet: page, left: pages[page].margins.left, right: pages[page].margins.right })),
    pages,
    // The page's padding below is the default bottom margin.
    height: (count - 1) * STRIDE + SHEET - t0 - base.bottom * MM,
  };
}

/** The margins every sheet has unless it sets its own, in mm: the page's variables (Rulers, the PDF's layout). */
export function defaultMargins(dom: HTMLElement): Margins {
  const page = dom.closest<HTMLElement>(".page");
  const style = page ? getComputedStyle(page) : null;
  const mm = (side: keyof Margins) => {
    const v = style?.getPropertyValue(`--m-${side}`).trim() ?? "";
    return v.endsWith("mm") ? parseFloat(v) : pageMargins(dom)[side] / MM;
  };
  return { top: mm("top"), right: mm("right"), bottom: mm("bottom"), left: mm("left") };
}

/** Lays out until the sheets' margins hold still: which block opens a sheet depends on them. */
function settle(view: EditorView, pages: PageConfig[], preview?: Preview) {
  let result = layout(view, pages, preview);
  for (let pass = 0; pass < 3 && !samePages(result.pages, pages); pass++) {
    pages = result.pages;
    result = layout(view, pages, preview);
  }
  return result;
}

export const samePage = (a: PageConfig, b: PageConfig) =>
  a.custom === b.custom && a.locked === b.locked && a.bg === b.bg && a.image === b.image && sameMargins(a.margins, b.margins);

const samePages = (a: PageConfig[], b: PageConfig[]) => a.length === b.length && a.every((p, k) => samePage(p, b[k]));

const sameSides = (a: Side[], b: Side[]) =>
  a.length === b.length && a.every((s, k) => s.pos === b[k].pos && s.sheet === b[k].sheet && s.left === b[k].left && s.right === b[k].right);

function gapWidget(gap: PageGap): HTMLElement {
  if (gap.row) {
    // Inside the table's <tbody>, where only a row is valid.
    const tr = document.createElement("tr");
    tr.className = "page-gap page-gap-row";
    tr.contentEditable = "false";
    const td = document.createElement("td");
    td.colSpan = gap.row;
    td.style.height = `${gap.height}px`;
    tr.appendChild(td);
    return tr;
  }
  const el = document.createElement("div");
  el.className = "page-gap";
  el.contentEditable = "false";
  el.style.height = `${gap.height}px`;
  return el;
}

/** Each top-level block with the sheet it starts on (0-based), read from the laid-out DOM. */
export function blocksBySheet(view: EditorView): { pos: number; sheet: number; bg: string | null }[] {
  // From the sheet's edge, not the editor's: sheets with their own top margin start their text elsewhere.
  const origin = (view.dom.closest(".page") ?? view.dom).getBoundingClientRect().top;
  const out: { pos: number; sheet: number; bg: string | null }[] = [];
  view.state.doc.forEach((node, pos) => {
    const el = view.nodeDOM(pos);
    if (!(el instanceof HTMLElement)) return;
    out.push({ pos, sheet: Math.max(0, Math.floor((el.getBoundingClientRect().top - origin + 1) / STRIDE)), bg: node.attrs.pageBg ?? null });
  });
  return out;
}

/** An empty line of ordinary text: what the space on a sheet is counted in. */
const emptyLine = (dom: HTMLElement) => parseFloat(getComputedStyle(dom).fontSize) * 1.7;

const isEmptyLine = (node: PMNode) => node.type.name === "paragraph" && !node.content.size;

/** The sheet `el` ends on, and how many `line`s fit between it and that sheet's bottom margin. */
function below(view: EditorView, el: HTMLElement, line: number): { sheet: number; lines: number } {
  const origin = (view.dom.closest(".page") ?? view.dom).getBoundingClientRect().top;
  const bottom = el.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(el).marginBottom) || 0) - origin;
  const sheet = Math.max(0, Math.floor((bottom - 1) / STRIDE));
  const margins = pageConfigs(view)[sheet]?.margins ?? defaultMargins(view.dom as HTMLElement);
  return { sheet, lines: Math.max(0, Math.floor((sheet * STRIDE + SHEET - margins.bottom * MM - bottom + 0.5) / line)) };
}

/** The layout as the AI reads it: it writes empty lines to place things, and sees none of the page. Null without sheets. */
export function pageLayout(view: EditorView): PageLayout | null {
  if (matchMedia(NARROW).matches) return null;
  const line = emptyLine(view.dom as HTMLElement);
  const starts = new Map(blocksBySheet(view).map((b) => [b.pos, b.sheet]));
  const pages: number[] = [];
  const left: number[] = [];
  const configs = pageConfigs(view);
  const sheets = configs.map(() => ({ above: 0, free: 0, content: false }));
  view.state.doc.forEach((node, pos) => {
    const el = view.nodeDOM(pos);
    const sheet = starts.get(pos) ?? (pages.at(-1) ?? 1) - 1;
    const room = el instanceof HTMLElement ? below(view, el, line) : { sheet, lines: 0 };
    pages.push(sheet + 1);
    left.push(room.lines);
    const on = sheets[sheet];
    if (!on) return;
    if (!isEmptyLine(node)) {
      on.content = true;
      // Where it ends: a table can run on to later sheets.
      const last = sheets[room.sheet];
      if (last) Object.assign(last, { content: true, free: room.lines });
    } else if (!on.content) on.above++;
  });
  const { margins } = configs[0] ?? { margins: defaultMargins(view.dom as HTMLElement) };
  return {
    pages,
    left,
    centred: sheets.map((s) => (s.content ? Math.floor((s.above + s.free) / 2) : 0)),
    lines: Math.floor(((PAGE_MM.height - margins.top - margins.bottom) * MM) / line),
    // Geist at the body size averages half an em a character.
    chars: Math.round(((PAGE_MM.width - margins.left - margins.right) * MM) / (parseFloat(getComputedStyle(view.dom).fontSize) * 0.5)),
  };
}

/** Each sheet's background, from its config. */
export const sheetBackgrounds = (view: EditorView, pages: number): (string | null)[] =>
  Array.from({ length: pages }, (_, k) => pageConfigs(view)[k]?.bg ?? null);

/** Sets sheet `sheet`'s background on the first block starting on it, clearing it from the rest of that sheet. */
export const setSheetBackground = (view: EditorView, sheet: number, color: string | null) => setSheetSetting(view, sheet, "pageBg", color);

/** Sets sheet `sheet`'s background image (pageImage.ts's format), null to remove it. */
export const setSheetImage = (view: EditorView, sheet: number, image: string | null) => setSheetSetting(view, sheet, "pageImage", image);

/** A sheet's own margins in mm, null to keep the page's. */
export const setSheetMargins = (view: EditorView, sheet: number, margins: Margins | null) =>
  setSheetSetting(view, sheet, "pageMargins", margins && formatMargins(margins));

/** Lays a sheet out with `margins` without touching the document, so nothing is saved until the drag ends; undefined stops. */
export const previewSheetMargins = (view: EditorView, preview: Preview | undefined) => view.dispatch(view.state.tr.setMeta(PREVIEW, preview ?? null));

/** Each sheet's config from the last layout; none without sheets (narrow screens). */
export const pageConfigs = (view: EditorView): PageConfig[] => key.getState(view.state)?.pages ?? [];

/** Width of the text column on the sheet holding `pos`, px: what a figure in flow there takes its share of. */
export function columnAt(view: EditorView, pos: number): number {
  const dom = view.dom as HTMLElement;
  const at = view.state.doc.resolve(Math.min(pos, view.state.doc.content.size));
  const el = at.depth ? view.nodeDOM(at.before(1)) : null;
  const side = el instanceof HTMLElement ? pageSides(el) : null;
  return side ? dom.clientWidth - side.left - side.right : dom.clientWidth;
}

/** An element's page's side margins in px (the `--page-l`/`--page-r` its block carries), or null without sheets. */
export function pageSides(el: Element): { left: number; right: number } | null {
  const css = getComputedStyle(el);
  const px = (v: string) => parseFloat(v) * (v.trim().endsWith("mm") ? MM : 1);
  const l = css.getPropertyValue("--page-l");
  const r = css.getPropertyValue("--page-r");
  return l && r ? { left: px(l), right: px(r) } : null;
}

/**
 * Sets one of a sheet's settings on the block already carrying the others, else the first block starting on it, and
 * clears it from the rest of that sheet: a sheet's settings travel together.
 */
function setSheetSetting(view: EditorView, sheet: number, attr: PageSetting, value: string | null) {
  const blocks = blocksBySheet(view).filter((b) => b.sheet === sheet);
  if (!blocks.length) return;
  const tr = view.state.tr;
  const attrs = (pos: number) => view.state.doc.nodeAt(pos)?.attrs ?? {};
  for (const b of blocks) if (attrs(b.pos)[attr]) tr.setNodeAttribute(b.pos, attr, null);
  const carrier = blocks.find((b) => carriesSettings(attrs(b.pos))) ?? blocks[0];
  if (value) tr.setNodeAttribute(carrier.pos, attr, value);
  if (tr.docChanged) view.dispatch(tr.setMeta(SETTING_META, true));
}

/**
 * Deletes the blocks that start on a sheet, its settings with them. One that only runs onto it from the sheet before
 * stays: it's that sheet's too.
 */
export function deleteSheet(view: EditorView, sheet: number) {
  const on = (key.getState(view.state)?.sides ?? []).filter((s) => s.sheet === sheet).map((s) => s.pos);
  if (!on.length) return;
  const last = Math.max(...on);
  const tr = view.state.tr.delete(Math.min(...on), last + view.state.doc.nodeAt(last)!.nodeSize);
  // A setting meta: the page's own settings go with it rather than on to the next page.
  view.dispatch(closeHistory(tr).setMeta(SETTING_META, true).scrollIntoView());
}

/**
 * Locks a sheet as it's laid out now: its first block carries how many blocks start on it. Locking also pins the
 * margins it has on it, so the document's changing can't reflow it; unlocking drops them again where they're the
 * document's.
 */
export function setSheetLocked(view: EditorView, sheet: number, locked: boolean) {
  const config = pageConfigs(view)[sheet];
  const on = (key.getState(view.state)?.sides ?? []).filter((s) => s.sheet === sheet).map((s) => s.pos);
  if (!config || !on.length) return;
  const doc = view.state.doc;
  const tr = view.state.tr;
  const base = defaultMargins(view.dom as HTMLElement);
  if (locked) {
    const first = Math.min(...on);
    const last = Math.max(...on);
    let count = 0;
    doc.forEach((_node, pos) => void (pos >= first && pos <= last && count++));
    tr.setNodeAttribute(first, "pageLocked", count);
    const carrier = on.find((pos) => doc.nodeAt(pos)?.attrs.pageMargins) ?? first;
    if (!config.custom) tr.setNodeAttribute(carrier, "pageMargins", formatMargins(config.margins));
  } else {
    const span = lockedSpans(doc).find((s) => on.includes(s.from));
    if (!span) return;
    tr.setNodeAttribute(span.from, "pageLocked", null);
    const carrier = on.find((pos) => doc.nodeAt(pos)?.attrs.pageMargins);
    if (carrier !== undefined && sameMargins(config.margins, base)) tr.setNodeAttribute(carrier, "pageMargins", null);
  }
  // Its own undo step: grouped with typing just before, undoing would reach into the page it locked.
  view.dispatch(closeHistory(tr).setMeta(LOCK_META, true).setMeta(SETTING_META, true));
}

/** Paints a sheet's background without touching the document, until the next layout redraws it from there. */
export const previewSheetBackground = (view: EditorView, sheet: number, bg: string) => previewSheet(view, sheet, { bg });

/** As previewSheetBackground, for its image. */
export const previewSheetImage = (view: EditorView, sheet: number, image: string) => previewSheet(view, sheet, { image });

function previewSheet(view: EditorView, sheet: number, patch: Partial<Pick<PageConfig, "bg" | "image">>) {
  const layer = backgroundLayer(view.dom as HTMLElement);
  const config = pageConfigs(view)[sheet];
  if (layer && config) drawSheet(layer, sheet, { ...config, ...patch });
}

/** Each sheet's background, behind the text (`.page` isolates them) and under the bands between sheets. */
function backgroundLayer(dom: HTMLElement): HTMLElement | null {
  const page = dom.closest<HTMLElement>(".page");
  if (!page) return null;
  let layer = page.querySelector<HTMLElement>(":scope > .page-bgs");
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "page-bgs";
    layer.setAttribute("aria-hidden", "true");
    page.prepend(layer);
  }
  return layer;
}

// Updated in place: a layout lands on every keystroke, and an image put back each time would decode, and flash, again.
function drawSheet(layer: HTMLElement, k: number, { bg, image, locked }: PageConfig) {
  let el = layer.querySelector<HTMLElement>(`:scope > [data-sheet="${k}"]`);
  if (!bg && !image) return el?.remove();
  if (!el) {
    el = document.createElement("div");
    el.dataset.sheet = String(k);
    Object.assign(el.style, { top: `${k * STRIDE}px`, height: `${SHEET}px` });
    layer.append(el);
  }
  el.style.background = bg ?? "";
  el.toggleAttribute("data-locked", locked);
  const placed = parsePageImage(image);
  let img = el.querySelector("img");
  if (!placed) return img?.remove();
  if (!img) {
    img = document.createElement("img");
    img.alt = "";
    el.append(img);
  }
  if (img.getAttribute("src") !== placed.src) img.src = placed.src;
  const { left, top, width, height } = placeImage(placed, SHEET_W, SHEET);
  Object.assign(img.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, opacity: String(placed.opacity / 100) });
}

function drawBackgrounds(dom: HTMLElement, pages: PageConfig[]) {
  const layer = backgroundLayer(dom);
  if (!layer) return;
  for (const el of Array.from(layer.children) as HTMLElement[]) if (Number(el.dataset.sheet) >= pages.length) el.remove();
  pages.forEach((config, k) => drawSheet(layer, k, config));
}

/** An element's top on the page and the top of the sheet holding it, in page px; one in a gap belongs to the next sheet. */
export function sheetOf(el: Element): { top: number; sheet: number } | null {
  const page = el.closest(".page");
  if (!page) return null;
  const top = el.getBoundingClientRect().top - page.getBoundingClientRect().top;
  return { top, sheet: Math.max(0, Math.floor((top + GAP) / STRIDE)) * STRIDE };
}

/** A free figure keeps its spot on its sheet (`data-top`) however the text before its anchor grows or shrinks. */
export function placeOnSheet(fig: HTMLElement) {
  const top = parseFloat(fig.dataset.top ?? "");
  const at = Number.isFinite(top) && fig.hasAttribute("data-free") ? sheetOf(fig) : null;
  if (at) fig.style.setProperty("--fig-y", `${at.sheet + top - at.top}px`);
}

const placeFigures = (view: EditorView) => view.dom.querySelectorAll<HTMLElement>("figure[data-free][data-top]").forEach(placeOnSheet);

/**
 * Cuts a figure's drawing at the edges of the sheet it starts on, as paper would: one grown past the sheet
 * or hanging off it shows only what lies on it. Without sheets (narrow screens) nothing is cut.
 */
export function clipToSheet(art: HTMLElement, sheets = !matchMedia(NARROW).matches) {
  const p = art.closest<HTMLElement>(".page")?.getBoundingClientRect();
  const r = art.getBoundingClientRect();
  const at = sheetOf(art);
  if (!sheets || !p || !at || !r.width) return void art.style.removeProperty("clip-path");
  const { top, sheet: sheetTop } = at;
  // Signed: negative where the drawing stops short of the sheet's edge, so the cut is always the sheet itself.
  let [t, right, b, left] = [sheetTop - top, r.right - p.right, top + r.height - sheetTop - SHEET, p.left - r.left];
  if (Math.max(t, right, b, left) <= 0) return void art.style.removeProperty("clip-path");
  // clip-path is drawn before the mirror's transform: the sides swap.
  if (art.closest("figure[data-flip]")) [right, left] = [left, right];
  art.style.clipPath = `inset(${t}px ${right}px ${b}px ${left}px)`;
}

const clipFigures = (view: EditorView, sheets: boolean) => {
  placeFigures(view);
  view.dom.querySelectorAll<HTMLElement>("figure[data-figure] .fig-box > .fig-art").forEach((art) => clipToSheet(art, sheets));
};

/**
 * The bands between sheets, in a layer over the text column rather than inside the gaps: a block
 * taller than a sheet crosses a boundary with no gap there, and its sheets must still read as A4.
 */
const LOCK_ICON = (open: boolean) =>
  `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="${open ? "M7 11V7a5 5 0 0 1 9.9-1" : "M7 11V7a5 5 0 0 1 10 0v4"}"/></svg>`;

function drawStrips(dom: HTMLElement, configs: PageConfig[]) {
  const pages = configs.length;
  const page = dom.closest<HTMLElement>(".page");
  if (!page) return;
  let layer = page.querySelector<HTMLElement>(":scope > .page-strips");
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "page-strips";
    layer.setAttribute("aria-hidden", "true");
    page.appendChild(layer);
  }
  const margin = pageMargins(dom);
  Object.assign(layer.style, { top: `${margin.top}px`, left: "0", right: "0" });
  const body = SHEET - margin.top - margin.bottom;
  // Updated in place, not rebuilt: a layout lands on most view updates (a click blurring the editor is one), and a
  // label swapped between press and release loses the click that opens its settings (PagePanel.tsx).
  while (layer.children.length > pages) layer.lastElementChild!.remove();
  for (let k = 0; k < pages; k++) {
    let band = layer.children[k] as HTMLElement | undefined;
    if (!band) {
      band = document.createElement("div");
      // The first sheet has no band above it: its number sits where one would be.
      band.className = k ? "page-gap-strip" : "page-first";
      const label = document.createElement("button");
      label.type = "button";
      label.className = "page-label";
      label.dataset.page = String(k + 1);
      label.textContent = `Page ${k + 1}`;
      const lock = document.createElement("button");
      lock.type = "button";
      lock.className = "page-lock";
      lock.dataset.page = String(k + 1);
      const tag = document.createElement("span");
      tag.className = "page-tag";
      tag.append(label, lock);
      band.append(tag);
      layer.append(band);
    }
    const lock = band.querySelector<HTMLElement>(".page-lock")!;
    const locked = configs[k].locked;
    if (lock.getAttribute("aria-pressed") !== String(locked)) {
      lock.setAttribute("aria-pressed", String(locked));
      lock.title = locked ? `Unlock page ${k + 1}` : `Lock page ${k + 1}`;
      lock.setAttribute("aria-label", lock.title);
      lock.innerHTML = LOCK_ICON(!locked);
    }
    band.style.top = `${k ? (k - 1) * STRIDE + body + margin.bottom : -margin.top - GAP}px`;
    band.style.height = `${GAP}px`;
  }
}

export const Pagination = Extension.create({
  name: "pagination",

  addProseMirrorPlugins() {
    return [
      new Plugin<State>({
        key,
        state: {
          init: () => ({ gaps: [], sides: [], pages: [], ours: false }),
          apply(tr, value) {
            const preview = tr.getMeta(PREVIEW) as Preview | null | undefined;
            if (preview !== undefined) return { ...value, preview: preview ?? undefined, ours: false };
            const next = tr.getMeta(key) as Layout | undefined;
            if (next) return { ...next, preview: value.preview, ours: true };
            if (!tr.docChanged) return value.ours ? { ...value, ours: false } : value;
            return {
              gaps: value.gaps.map((g) => ({ ...g, pos: tr.mapping.map(g.pos) })),
              sides: value.sides.flatMap((s) => {
                const r = tr.mapping.mapResult(s.pos);
                return r.deleted ? [] : [{ ...s, pos: r.pos }];
              }),
              pages: value.pages,
              preview: value.preview,
              ours: false,
            };
          },
        },
        props: {
          decorations(state) {
            const { gaps = [], sides = [] } = key.getState(state) ?? {};
            const shift = sides.flatMap(({ pos, left, right }) => {
              const node = state.doc.nodeAt(pos);
              return node ? [Decoration.node(pos, pos + node.nodeSize, { style: `--page-l: ${left}mm; --page-r: ${right}mm` })] : [];
            });
            return DecorationSet.create(state.doc, [
              ...gaps.map((g) =>
                Decoration.widget(g.pos, () => gapWidget(g), {
                  side: g.side,
                  key: `gap:${g.row ?? 0}:${g.pos}:${g.side}:${Math.round(g.height)}`,
                  ignoreSelection: true,
                }),
              ),
              ...shift,
            ]);
          },
        },
        view(view) {
          let frame = 0;
          let fallback = 0;
          const dom = view.dom as HTMLElement;
          /** Layouts in a row that changed a block's side margins: past a few, a block between two sheets of different widths is flipping. */
          let churn = 0;

          const run = () => {
            cancelAnimationFrame(frame);
            clearTimeout(fallback);
            // Late callbacks (fonts, observers, HTML drawings sizing) can land after the editor is gone. Zoomed out
            // (Rulers.tsx), every box measures scaled: the layout holds until the zoom's undone, which reruns it.
            if (view.isDestroyed || dom.closest("[data-zoomed]")) return;
            const current = key.getState(view.state);
            const laidOut = !!current?.gaps.length;
            const sheets = current?.pages ?? [];
            // Side margins stay while measuring: they set the lines' lengths, so every height.
            const none: Layout = { gaps: [], sides: current?.sides ?? [], pages: sheets };
            const page = dom.closest<HTMLElement>(".page");
            if (matchMedia(NARROW).matches) {
              dom.style.minHeight = "";
              page?.style.removeProperty("padding-top");
              page?.removeAttribute("data-sheets");
              // One column, no sheets: nobody's margins but the screen's.
              if (laidOut || current?.sides.length || sheets.length) view.dispatch(view.state.tr.setMeta(key, { gaps: [], sides: [], pages: [] }));
              drawStrips(dom, []);
              drawBackgrounds(dom, []);
              clipFigures(view, false);
              return;
            }
            // Clear, measure, re-apply in one frame: nothing paints in between, and the
            // min-height from the last pass keeps the scroll position from collapsing.
            if (laidOut) view.dispatch(view.state.tr.setMeta(key, none));
            const preview = current?.preview;
            const { gaps, height, pages, ...result } = settle(view, sheets, preview);
            let { sides } = result;
            if (sameSides(sides, none.sides)) churn = 0;
            else if (++churn > 3) sides = none.sides;
            // Sheet 0's top margin is the page's padding: the editor's coordinates start at its text. Its sides are each
            // block's, by its sheet's config: the editor spans the whole sheet.
            const padding = `${pages[0].margins.top}mm`;
            if (page && page.style.paddingTop !== padding) page.style.paddingTop = padding;
            page?.setAttribute("data-sheets", "");
            dom.style.minHeight = `${height}px`;
            drawStrips(dom, pages);
            const changed = gaps.length || !sameSides(sides, none.sides) || !samePages(pages, sheets);
            if (changed) view.dispatch(view.state.tr.setMeta(key, { gaps, sides, pages }));
            drawBackgrounds(dom, pages);
            clipFigures(view, true);
            watch();
          };
          const schedule = () => {
            cancelAnimationFrame(frame);
            clearTimeout(fallback);
            // rAF lands before the next paint; the timeout covers background tabs, where rAF stalls.
            frame = requestAnimationFrame(run);
            fallback = window.setTimeout(run, 200);
          };

          const resize = new ResizeObserver(schedule);
          resize.observe(dom);
          // Each block too: once the editor spans several sheets its own box rarely changes size, but
          // a block growing (a drawing being resized mid-drag) must push what follows to the next sheet.
          // Gap widgets are left out: they're rebuilt every pass, and each new one would trigger another.
          const watched = new Set<Element>();
          function watch() {
            for (const el of watched) {
              if (el.parentElement !== dom) {
                resize.unobserve(el);
                watched.delete(el);
              }
            }
            for (const el of Array.from(dom.children)) {
              if (!watched.has(el) && !el.classList.contains("page-gap")) {
                resize.observe(el);
                watched.add(el);
              }
            }
          }
          // Top and bottom margins are inline variables on an ancestor and don't resize the editor.
          const toggleLock = (e: MouseEvent) => {
            const lock = (e.target as Element).closest<HTMLElement>(".page-lock");
            if (!lock || !view.editable) return;
            setSheetLocked(view, Number(lock.dataset.page) - 1, lock.getAttribute("aria-pressed") !== "true");
          };
          const sheetHost = dom.closest<HTMLElement>(".page");
          sheetHost?.addEventListener("click", toggleLock);
          const restyle = new MutationObserver(schedule);
          const owner = dom.closest("[data-margins]") ?? dom.closest(".page");
          if (owner) restyle.observe(owner, { attributes: true, attributeFilter: ["style"] });
          window.addEventListener("resize", schedule);
          document.fonts?.ready.then(schedule);
          // `ready` settles once; a Google font the document picks up later still changes every line it sets.
          document.fonts?.addEventListener("loadingdone", schedule);
          schedule();

          return {
            update(v) {
              // Now, not at the next layout: an Enter would otherwise carry free figures along for a frame.
              if (!dom.closest("[data-zoomed]")) placeFigures(view);
              if (key.getState(v.state)?.ours) return;
              churn = 0;
              schedule();
            },
            destroy() {
              cancelAnimationFrame(frame);
              clearTimeout(fallback);
              resize.disconnect();
              restyle.disconnect();
              sheetHost?.removeEventListener("click", toggleLock);
              window.removeEventListener("resize", schedule);
              document.fonts?.removeEventListener("loadingdone", schedule);
              dom.closest(".page")?.querySelector(":scope > .page-strips")?.remove();
            },
          };
        },
      }),
    ];
  },
});
