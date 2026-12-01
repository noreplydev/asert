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
  /** Top-level block (or widget's position) that starts the next page. */
  pos: number;
  /** Before the widget that crosses the sheet (low), or after every widget at a block boundary (high). */
  side: number;
  height: number;
  /** Offset of the visible between-sheets strip inside the gap. */
  strip: number;
  page: number;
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
 * margin to the next sheet. Elements are measured without gaps (natural layout), so one taller
 * than a page simply overflows.
 */
function layout(view: EditorView): { gaps: PageGap[]; height: number } {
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

  for (const el of Array.from(dom.children) as HTMLElement[]) {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const mt = parseFloat(style.marginTop) || 0;
    const mb = parseFloat(style.marginBottom) || 0;
    const top = rect.top - origin + shift;
    const bottom = rect.bottom - origin + shift;
    const page = Math.floor(top / STRIDE);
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

    if (pos !== undefined && pos > 0 && !firstOnPage && (bottom > pageEnd + 0.5 || top >= pageEnd)) {
      const target = (page + 1) * STRIDE;
      // The gap sits after the previous element's bottom margin and before this one's top margin.
      const gapTop = prevBottom + prevMarginBottom;
      gaps.push({
        pos,
        side,
        height: target - mt - gapTop,
        strip: pageEnd + margin.bottom - gapTop,
        page: page + 2,
      });
      shift += target - top;
      prevBottom = bottom + (target - top);
    } else {
      prevBottom = bottom;
    }
    prevMarginBottom = mb;
    end = Math.max(end, prevBottom);
  }

  const pages = Math.floor(Math.max(end - 1, 0) / STRIDE) + 1;
  return { gaps, height: (pages - 1) * STRIDE + body };
}

function gapWidget(gap: PageGap): HTMLElement {
  const el = document.createElement("div");
  el.className = "page-gap";
  el.contentEditable = "false";
  el.style.height = `${gap.height}px`;
  const strip = document.createElement("div");
  strip.className = "page-gap-strip";
  strip.style.top = `${gap.strip}px`;
  strip.style.height = `${GAP}px`;
  strip.textContent = `Página ${gap.page}`;
  el.appendChild(strip);
  return el;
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
                  key: `gap:${g.pos}:${g.side}:${Math.round(g.height)}:${Math.round(g.strip)}:${g.page}`,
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
              if (current.length) view.dispatch(view.state.tr.setMeta(key, []));
              return;
            }
            // Clear, measure, re-apply in one frame: nothing paints in between, and the
            // min-height from the last pass keeps the scroll position from collapsing.
            if (current.length) view.dispatch(view.state.tr.setMeta(key, []));
            const { gaps, height } = layout(view);
            dom.style.minHeight = `${height}px`;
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
            },
          };
        },
      }),
    ];
  },
});
