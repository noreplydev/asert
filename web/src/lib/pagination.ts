import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

/** Geometry in CSS px; must match `.page` (210 × 297 mm) in styles.css. */
export const MM = 96 / 25.4;
export const SHEET = 297 * MM;
export const GAP = 28;
/** Distance from one page's text area to the next, in editor coordinates. */
export const STRIDE = SHEET + GAP;
const NARROW = "(max-width: 900px)";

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

interface State {
  gaps: PageGap[];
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
 * margin to the next sheet. Elements are measured without gaps (natural layout). Tables break
 * between rows instead; any other block taller than a sheet overflows.
 */
function layout(view: EditorView): { gaps: PageGap[]; height: number; pages: number } {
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
    const table = el.tagName === "TABLE" && side === AFTER_WIDGETS && pos !== undefined;

    if (crosses && table) {
      splitRows(el, pos!);
    } else if (pos !== undefined && pos > 0 && !firstOnPage && crosses) {
      // The gap sits after the previous element's bottom margin and before this one's top margin.
      push(pos, side, page, top, mt, prevBottom + prevMarginBottom);
    }
    prevBottom = rect.bottom - origin + shift;
    prevMarginBottom = mb;
    end = Math.max(end, prevBottom);
  }

  const pages = Math.floor(Math.max(end - 1, 0) / STRIDE) + 1;
  return { gaps, height: (pages - 1) * STRIDE + body, pages };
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
  const strips = Array.from({ length: Math.max(0, pages - 1) }, (_, k) => {
    const strip = document.createElement("div");
    strip.className = "page-gap-strip";
    strip.style.top = `${k * STRIDE + body + margin.bottom}px`;
    strip.style.height = `${GAP}px`;
    strip.textContent = `Página ${k + 2}`;
    return strip;
  });
  layer.replaceChildren(...strips);
}

export const Pagination = Extension.create({
  name: "pagination",

  addProseMirrorPlugins() {
    return [
      new Plugin<State>({
        key,
        state: {
          init: () => ({ gaps: [], ours: false }),
          apply(tr, value) {
            const next = tr.getMeta(key) as PageGap[] | undefined;
            if (next) return { gaps: next, ours: true };
            if (!tr.docChanged) return value.ours ? { ...value, ours: false } : value;
            return {
              gaps: value.gaps.map((g) => ({ ...g, pos: tr.mapping.map(g.pos) })),
              ours: false,
            };
          },
        },
        props: {
          decorations(state) {
            const gaps = key.getState(state)?.gaps ?? [];
            return DecorationSet.create(
              state.doc,
              gaps.map((g) =>
                Decoration.widget(g.pos, () => gapWidget(g), {
                  side: g.side,
                  key: `gap:${g.row ?? 0}:${g.pos}:${g.side}:${Math.round(g.height)}`,
                  ignoreSelection: true,
                }),
              ),
            );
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
            const current = key.getState(view.state)?.gaps ?? [];
            if (matchMedia(NARROW).matches) {
              dom.style.minHeight = "";
              drawStrips(dom, 1);
              if (current.length) view.dispatch(view.state.tr.setMeta(key, []));
              return;
            }
            // Clear, measure, re-apply in one frame: nothing paints in between, and the
            // min-height from the last pass keeps the scroll position from collapsing.
            if (current.length) view.dispatch(view.state.tr.setMeta(key, []));
            const { gaps, height, pages } = layout(view);
            dom.style.minHeight = `${height}px`;
            drawStrips(dom, pages);
            if (gaps.length) view.dispatch(view.state.tr.setMeta(key, gaps));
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
          schedule();

          return {
            update(v) {
              if (!key.getState(v.state)?.ours) schedule();
            },
            destroy() {
              cancelAnimationFrame(frame);
              clearTimeout(fallback);
              resize.disconnect();
              restyle.disconnect();
              window.removeEventListener("resize", schedule);
              dom.closest(".page")?.querySelector(":scope > .page-strips")?.remove();
            },
          };
        },
      }),
    ];
  },
});
