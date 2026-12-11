import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { suggestionsKey } from "./suggestions";

/** Geometry in CSS px; must match `.page` (210 × 297 mm) in styles.css. */
export const MM = 96 / 25.4;
export const SHEET = 297 * MM;
export const GAP = 28;
/** Distance from one page's text area to the next, in editor coordinates. */
export const STRIDE = SHEET + GAP;
const NARROW = "(max-width: 900px)";
/** Page padding that ends a sheet (pageBreak.ts); the "top" kind above a page's content lays out as plain lines. */
const FILL = 'p[data-page-fill=""]';
const TOP = 'p[data-page-fill="top"]';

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

interface Layout {
  gaps: PageGap[];
  /** Padding lines folded away: they no longer fit the sheet they pad. */
  folded: number[];
}

/** Padding that stops short of where it should reach, and how many empty lines of its kind would get it there. */
interface Short {
  pos: number;
  lines: number;
  kind: true | "top";
}

interface State extends Layout {
  /** Whether the last transaction was a layout write, so it doesn't schedule another measure. */
  ours: boolean;
}

const key = new PluginKey<State>("pagination");

/** Gap side before any widget at its position: suggestion, frontier and indicator widgets all sit above it. */
const BEFORE_WIDGETS = -2000;
/** Gap side after them: widgets at a block boundary belong to the block before it. */
const AFTER_WIDGETS = 10000;

/**
 * Pushes every block, and every widget (proposals, indicators), that would cross a sheet's bottom
 * margin to the next sheet, and whatever follows page padding. Elements are measured without gaps
 * (natural layout). Tables break between rows instead; any other block taller than a sheet overflows.
 */
function layout(view: EditorView): Layout & { short: Short[]; height: number; pages: number } {
  const dom = view.dom as HTMLElement;
  const origin = dom.getBoundingClientRect().top;
  const margin = pageMargins(dom);
  const body = SHEET - margin.top - margin.bottom;

  const posOf = new Map<Node, number>();
  view.state.doc.forEach((_node, offset) => {
    const el = view.nodeDOM(offset);
    if (el) posOf.set(el, offset);
  });

  const gaps: PageGap[] = [];
  const folded: number[] = [];
  const short: Short[] = [];
  /** The padding run being laid out: where it ends, how low it reaches, its lines and one empty line's height. */
  let pad: { after: number; bottom: number; pageEnd: number; lines: number; line: number; folded: boolean } | null = null;
  const closePad = () => {
    // Only a lone line grows: that is the break the AI writes, as it can't count lines. Longer runs are the writer's.
    if (pad && pad.lines === 1 && !pad.folded && pad.line > 0 && pad.pageEnd - pad.bottom >= pad.line) {
      short.push({ pos: pad.after, lines: Math.floor((pad.pageEnd - pad.bottom) / pad.line), kind: true });
    }
    pad = null;
  };
  /** A run of "top" padding opening a sheet, and how low each sheet's content reaches. */
  type TopRun = { after: number; lines: number; line: number; page: number };
  let topRun: TopRun | null = null;
  const tops: TopRun[] = [];
  const contentBottom = new Map<number, number>();
  let shift = 0;
  let prevBottom = 0;
  let prevMarginBottom = 0;
  let end = 0;
  // Sheets only move forward: a block can start above the one before it (text beside a float
  // starts level with the float's margin), and measuring it on the earlier sheet would break that
  // sheet a second time.
  let minPage = 0;
  let afterFill = false;
  /** Inside padding read as space above a sheet's content. */
  let leading = false;

  /** Lands what starts at `top` on the next sheet's top edge, past anything above that overflowed its sheet. */
  const push = (pos: number, side: number, page: number, top: number, mt: number, gapTop: number, row?: number) => {
    let next = page + 1;
    while (next * STRIDE - mt < gapTop) next++;
    const target = next * STRIDE;
    gaps.push({ pos, side, height: target - mt - gapTop, row });
    minPage = next;
    shift += target - top;
  };

  /** A table stays where it starts and breaks between rows; a row taller than a sheet overflows. */
  const splitRows = (table: HTMLElement, tablePos: number) => {
    const node = view.state.doc.nodeAt(tablePos);
    if (!node) return;
    // A wider span would add phantom columns to the fixed layout and squeeze the real ones.
    let cols = 0;
    node.firstChild?.forEach((cell) => (cols += (cell.attrs.colspan as number) || 1));
    // The row that resumes on a new sheet gains a top border it doesn't have when measured: the gap
    // gives that border's width back, or every later sheet would drift down by it.
    const cell = table.querySelector("td, th");
    const border = cell ? parseFloat(getComputedStyle(cell).borderRightWidth) || 0 : 0;
    let prevRowBottom: number | null = null;
    node.forEach((_row, offset) => {
      const rowPos = tablePos + 1 + offset;
      const tr = view.nodeDOM(rowPos) as HTMLElement | null;
      if (!tr || tr.parentElement?.closest("table") !== table) return;
      const r = tr.getBoundingClientRect();
      const top = r.top - origin + shift;
      const bottom = r.bottom - origin + shift;
      const page = Math.max(Math.floor(top / STRIDE), minPage);
      minPage = page;
      const firstOnPage = top - page * STRIDE < 1;
      if (!firstOnPage && (bottom > page * STRIDE + body + 0.5 || top >= page * STRIDE + body)) {
        push(rowPos, AFTER_WIDGETS, page, top, border, prevRowBottom ?? top, cols);
        prevRowBottom = r.bottom - origin + shift;
      } else {
        prevRowBottom = bottom;
      }
    });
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
    const page = Math.max(Math.floor(top / STRIDE), minPage);
    minPage = page;
    const pageEnd = page * STRIDE + body;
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
    const firstOnPage = top - page * STRIDE < 1;

    const crosses = bottom > pageEnd + 0.5 || top >= pageEnd;
    let fill = side === AFTER_WIDGETS && pos !== undefined && el.matches(FILL);
    // Padding opening a sheet that nothing padded before it is space above that sheet's content, however it is marked:
    // read as a break it would send the content on to the next sheet and leave this one empty.
    if (fill && (leading || (!pad && firstOnPage && !afterFill))) {
      leading = true;
      fill = false;
    } else if (side === AFTER_WIDGETS) {
      leading = false;
    }
    if (fill) {
      afterFill = true;
      pad ??= { after: 0, bottom: 0, pageEnd, lines: 0, line: 0, folded: false };
      pad.lines++;
      // Padding that no longer fits folds away rather than spill a near-empty sheet; a line written on stays and flows.
      if (crosses && !firstOnPage && !el.textContent) {
        folded.push(pos!);
        pad.folded = true;
        shift -= rect.height;
        continue;
      }
      pad.after = pos! + (view.state.doc.nodeAt(pos!)?.nodeSize ?? 0);
      pad.bottom = bottom;
      pad.pageEnd = pageEnd;
      if (!el.textContent) pad.line = rect.height;
    } else if (side === AFTER_WIDGETS) {
      closePad();
    }
    const table = el.tagName === "TABLE" && side === AFTER_WIDGETS && pos !== undefined;
    const broken = afterFill && !fill && side === AFTER_WIDGETS;
    if (broken) afterFill = false;

    const gapsBefore = gaps.length;
    if (broken && pos !== undefined && !firstOnPage) {
      push(pos, side, page, top, mt, prevBottom + prevMarginBottom);
      // Now at the top of its own sheet, a table longer than it still breaks between rows.
      if (table) splitRows(el, pos);
    } else if (crosses && table) {
      splitRows(el, pos!);
    } else if (pos !== undefined && pos > 0 && !firstOnPage && crosses) {
      // The gap sits after the previous element's bottom margin and before this one's top margin.
      push(pos, side, page, top, mt, prevBottom + prevMarginBottom);
    }
    prevBottom = rect.bottom - origin + shift;
    prevMarginBottom = mb;
    end = Math.max(end, prevBottom);
    if (side === AFTER_WIDGETS && pos !== undefined) {
      const empty = !el.textContent;
      if (empty && el.matches(TOP) && (topRun || firstOnPage || gaps.length > gapsBefore)) {
        topRun ??= { after: 0, lines: 0, line: rect.height, page: minPage };
        topRun.lines++;
        topRun.after = pos + (view.state.doc.nodeAt(pos)?.nodeSize ?? 0);
      } else {
        if (topRun) tops.push(topRun);
        topRun = null;
        if (!(empty && el.matches("p[data-page-fill]"))) contentBottom.set(minPage, prevBottom);
      }
    }
  }

  closePad();
  if (topRun) tops.push(topRun);
  // A lone top line is the AI asking for the content centred, as it can't measure it: it grows to half the room left.
  for (const t of tops) {
    const bottom = contentBottom.get(t.page);
    if (t.lines !== 1 || !t.line || bottom === undefined) continue;
    const lines = Math.floor((t.page * STRIDE + body - bottom + t.line) / 2 / t.line) - 1;
    if (lines > 0) short.push({ pos: t.after, lines, kind: "top" });
  }
  const pages = Math.floor(Math.max(end - 1, 0) / STRIDE) + 1;
  return { gaps, folded, short, height: (pages - 1) * STRIDE + body, pages };
}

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
  const origin = view.dom.getBoundingClientRect().top;
  const out: { pos: number; sheet: number; bg: string | null }[] = [];
  view.state.doc.forEach((node, pos) => {
    const el = view.nodeDOM(pos);
    if (!(el instanceof HTMLElement)) return;
    out.push({ pos, sheet: Math.max(0, Math.floor((el.getBoundingClientRect().top - origin + 1) / STRIDE)), bg: node.attrs.pageBg ?? null });
  });
  return out;
}

/** The page each top-level block starts on, from 1, for the AI to read the layout by; null without sheets. */
export function blockPages(view: EditorView): number[] | null {
  if (matchMedia(NARROW).matches) return null;
  const sheets = new Map(blocksBySheet(view).map((b) => [b.pos, b.sheet + 1]));
  const pages: number[] = [];
  view.state.doc.forEach((_node, pos) => pages.push(sheets.get(pos) ?? pages.at(-1) ?? 1));
  return pages;
}

/** The first background set on a block of each sheet (pageBackground.ts). */
export function sheetBackgrounds(view: EditorView, pages: number): (string | null)[] {
  const bgs: (string | null)[] = Array.from({ length: pages }, () => null);
  for (const { sheet, bg } of blocksBySheet(view)) if (bg && sheet < pages) bgs[sheet] ??= bg;
  return bgs;
}

/** Sets sheet `sheet`'s background on the first block starting on it, clearing it from the rest of that sheet. */
export function setSheetBackground(view: EditorView, sheet: number, color: string | null) {
  const blocks = blocksBySheet(view).filter((b) => b.sheet === sheet);
  if (!blocks.length) return;
  const tr = view.state.tr;
  for (const b of blocks) if (b.bg) tr.setNodeAttribute(b.pos, "pageBg", null);
  // Not on padding left over from the sheet before: the layout deletes it once it no longer fits.
  const spill = (pos: number) => view.state.doc.nodeAt(pos)?.attrs.pageFill === true;
  if (color) tr.setNodeAttribute((blocks.find((b) => !spill(b.pos)) ?? blocks[0]).pos, "pageBg", color);
  if (tr.docChanged) view.dispatch(tr);
}

/** Paints a sheet's background without touching the document, until the next layout redraws it from there. */
export function previewSheetBackground(view: EditorView, sheet: number, color: string) {
  const layer = view.dom.closest(".page")?.querySelector<HTMLElement>(":scope > .page-bgs");
  if (!layer) return;
  let el = layer.querySelector<HTMLElement>(`:scope > [data-sheet="${sheet}"]`);
  if (!el) {
    el = sheetLayer(sheet);
    layer.append(el);
  }
  el.style.background = color;
}

function sheetLayer(sheet: number): HTMLElement {
  const el = document.createElement("div");
  el.dataset.sheet = String(sheet);
  Object.assign(el.style, { top: `${sheet * STRIDE}px`, height: `${SHEET}px` });
  return el;
}

/** Sheet backgrounds, behind the text (`.page` isolates them) and under the bands between sheets. */
function drawBackgrounds(dom: HTMLElement, bgs: (string | null)[]) {
  const page = dom.closest<HTMLElement>(".page");
  if (!page) return;
  let layer = page.querySelector<HTMLElement>(":scope > .page-bgs");
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "page-bgs";
    layer.setAttribute("aria-hidden", "true");
    page.prepend(layer);
  }
  layer.replaceChildren(
    ...bgs.flatMap((bg, k) => {
      if (!bg) return [];
      const sheet = sheetLayer(k);
      sheet.style.background = bg;
      return [sheet];
    }),
  );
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

const placeFigures = (dom: HTMLElement) => dom.querySelectorAll<HTMLElement>("figure[data-free][data-top]").forEach(placeOnSheet);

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

const clipFigures = (dom: HTMLElement, sheets: boolean) => {
  placeFigures(dom);
  dom.querySelectorAll<HTMLElement>("figure[data-figure] .fig-box > .fig-art").forEach((art) => clipToSheet(art, sheets));
};

/**
 * The bands between sheets, in a layer over the text column rather than inside the gaps: a block
 * taller than a sheet crosses a boundary with no gap there, and its sheets must still read as A4.
 */
function drawStrips(dom: HTMLElement, pages: number) {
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
  Object.assign(layer.style, { top: `${margin.top}px`, left: `${margin.left}px`, right: `${margin.right}px` });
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
      band.append(label);
      layer.append(band);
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
          init: () => ({ gaps: [], folded: [], ours: false }),
          apply(tr, value) {
            const next = tr.getMeta(key) as Layout | undefined;
            if (next) return { ...next, ours: true };
            if (!tr.docChanged) return value.ours ? { ...value, ours: false } : value;
            return {
              gaps: value.gaps.map((g) => ({ ...g, pos: tr.mapping.map(g.pos) })),
              folded: value.folded.map((pos) => tr.mapping.map(pos)),
              ours: false,
            };
          },
        },
        props: {
          decorations(state) {
            const { gaps = [], folded = [] } = key.getState(state) ?? {};
            const fold = folded.flatMap((pos) => {
              const node = state.doc.nodeAt(pos);
              return node ? [Decoration.node(pos, pos + node.nodeSize, { class: "page-fill-folded" })] : [];
            });
            return DecorationSet.create(state.doc, [
              ...gaps.map((g) =>
                Decoration.widget(g.pos, () => gapWidget(g), {
                  side: g.side,
                  key: `gap:${g.row ?? 0}:${g.pos}:${g.side}:${Math.round(g.height)}`,
                  ignoreSelection: true,
                }),
              ),
              ...fold,
            ]);
          },
        },
        view(view) {
          let frame = 0;
          let fallback = 0;
          const dom = view.dom as HTMLElement;

          const run = () => {
            cancelAnimationFrame(frame);
            clearTimeout(fallback);
            // Late callbacks (fonts, observers, HTML drawings sizing) can land after the editor is gone.
            if (view.isDestroyed) return;
            const current = key.getState(view.state);
            const laidOut = !!(current?.gaps.length || current?.folded.length);
            const none: Layout = { gaps: [], folded: [] };
            if (matchMedia(NARROW).matches) {
              dom.style.minHeight = "";
              drawStrips(dom, 0);
              drawBackgrounds(dom, []);
              if (laidOut) view.dispatch(view.state.tr.setMeta(key, none));
              clipFigures(dom, false);
              return;
            }
            // Clear, measure, re-apply in one frame: nothing paints in between, and the
            // min-height from the last pass keeps the scroll position from collapsing.
            if (laidOut) view.dispatch(view.state.tr.setMeta(key, none));
            let result = layout(view);
            const { paragraph } = view.state.schema.nodes;
            // Padding past its sheet's end leaves the document, so lines moved above a page's content to centre it, or
            // text above grown, never spill a near-empty sheet; a lone break line grows to the sheet's end. Not while
            // the AI is writing: its requests track the blocks they were sent; meanwhile extra lines only fold away.
            // A centring line growing pushes the padding below past the sheet: the next pass trims it.
            for (let pass = 0; pass < 3 && !suggestionsKey.getState(view.state)?.requests.length; pass++) {
              const at = view.state.selection.$from;
              const fix = [
                ...result.short.map(({ pos, lines, kind }) => ({ pos, add: lines, kind })),
                // The line being written on stays, folded, until the cursor leaves it.
                ...result.folded.filter((pos) => !(at.depth && at.before(1) === pos)).map((pos) => ({ pos, add: 0, kind: true as const })),
              ].sort((a, b) => b.pos - a.pos);
              if (!fix.length) break;
              const tr = view.state.tr;
              for (const { pos, add, kind } of fix) {
                if (add) tr.insert(pos, Array.from({ length: add }, () => paragraph.create({ pageFill: kind })));
                else tr.delete(pos, pos + (tr.doc.nodeAt(pos)?.nodeSize ?? 0));
              }
              view.dispatch(tr.setMeta(key, none).setMeta("addToHistory", false));
              result = layout(view);
            }
            const { gaps, folded, height, pages } = result;
            dom.style.minHeight = `${height}px`;
            drawStrips(dom, pages);
            if (gaps.length || folded.length) view.dispatch(view.state.tr.setMeta(key, { gaps, folded }));
            drawBackgrounds(dom, sheetBackgrounds(view, pages));
            clipFigures(dom, true);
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
              placeFigures(dom);
              if (!key.getState(v.state)?.ours) schedule();
            },
            destroy() {
              cancelAnimationFrame(frame);
              clearTimeout(fallback);
              resize.disconnect();
              restyle.disconnect();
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
