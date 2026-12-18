import type { Editor } from "@tiptap/core";
import { type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_MARGINS, MIN_BODY_MM, type Margins, PAGE_MM, type Side, formatCm, marginVars } from "../lib/margins";
import { MM, type PageConfig, SHEET, STRIDE, pageConfigs, setSheetMargins } from "../lib/pagination";

const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };
const onX = (side: Side) => side === "left" || side === "right";
/** Pull toward the default so it is easy to land on again. */
const SNAP_MM = 1;
const CM_X = Array.from({ length: PAGE_MM.width / 10 }, (_, i) => i + 1).slice(0, -1);
const CM_Y = Array.from({ length: Math.floor(PAGE_MM.height / 10) }, (_, i) => i + 1);

// Rulers float over the canvas, tucked behind the toolbar and the left edge with only their markers out;
// hovering or dragging a marker slides its ruler in, carrying the markers with it.
const RULER =
  "pointer-events-none absolute overflow-hidden border-0 border-solid select-none [transition:transform_0.2s_cubic-bezier(0.2,0.7,0.2,1),background-color_0.15s_ease,border-color_0.15s_ease] max-[900px]:hidden print:hidden";
const SHOWN = "transform-none border-line bg-canvas";
const TICKS = "pointer-events-none absolute inset-0";
// Whole class strings, never assembled: Tailwind only generates classes it finds written out.
const TICKS_X =
  "[background:repeating-linear-gradient(90deg,var(--faint)_0_1px,transparent_1px_10mm)_left_bottom_/_100%_5px_no-repeat,repeating-linear-gradient(90deg,var(--line-strong)_0_1px,transparent_1px_2.5mm)_left_bottom_/_100%_3px_no-repeat]";
const TICKS_Y =
  "[background:repeating-linear-gradient(180deg,var(--faint)_0_1px,transparent_1px_10mm)_right_top_/_5px_100%_no-repeat,repeating-linear-gradient(180deg,var(--line-strong)_0_1px,transparent_1px_2.5mm)_right_top_/_3px_100%_no-repeat]";
const NUM = "pointer-events-none absolute font-mono text-[8.5px] leading-none text-faint";
const X_MARKER = "bottom-0 -ml-[7.5px] h-full w-[15px] cursor-col-resize items-end justify-center";
const Y_MARKER = "right-0 -mt-[7.5px] h-[15px] w-full cursor-row-resize items-center justify-end";
const MARKER: Record<Side, string> = {
  left: `${X_MARKER} left-(--m-left)`,
  right: `${X_MARKER} left-[calc(100%-var(--m-right))]`,
  top: `${Y_MARKER} top-(--m-top)`,
  bottom: `${Y_MARKER} top-[calc(100%-var(--m-bottom))]`,
};
const GUIDE: Record<Side, string> = {
  left: "left-[calc(var(--px)+var(--m-left))]",
  right: "left-[calc(var(--px)+var(--pw)-var(--m-right)-1px)]",
  top: "top-[calc(var(--py)+var(--sheet)+var(--m-top))]",
  bottom: "top-[calc(var(--py)+var(--sheet)+297mm-var(--m-bottom)-1px)]",
};
const LABEL: Record<Side, string> = {
  left: "top-[calc(var(--rl)+8px)] right-2",
  right: "top-[calc(var(--rl)+8px)] left-2",
  top: "top-0 left-[calc(var(--px)-8px)] -translate-x-full -translate-y-1/2",
  bottom: "top-0 left-[calc(var(--px)-8px)] -translate-x-full -translate-y-1/2",
};


/** A sheet's own rulers: in the band above it and the gutter to its left, at this distance from it. */
const RL = 20;
/** `.canvas`'s side padding (styles.css), kept above a sheet scrolled to. */
const CANVAS_PAD = 24;
const OFF = 4;
const PAGE_RULER = "pointer-events-none absolute select-none transition-[background-color,box-shadow] duration-150 ease-[ease]";
const PAGE_SHOWN = "bg-bg shadow-[0_0_0_1px_var(--line)]";
const CHIP = "pointer-events-none absolute z-1 rounded-md bg-ink px-[7px] py-[3px] font-mono text-[10px] leading-[1.2] whitespace-nowrap text-white";

/** How long the view follows its block after a margin lands: pagination settles over a few frames. */
const ANCHOR_MS = 600;

/** Where a point of text sits on screen: a caret has no box of its own on an empty line, so its element's stands in. */
function topOf(range: Range): number | null {
  const box = range.getClientRects()[0];
  if (box) return box.top;
  const { startContainer: node, startOffset } = range;
  const el = node instanceof Element ? (node.children[startOffset] ?? node) : node.parentElement;
  return el?.isConnected ? el.getBoundingClientRect().top : null;
}

function rangeAt(x: number, y: number): Range | null {
  if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
  const at = document.caretPositionFromPoint?.(x, y);
  if (!at) return null;
  const range = document.createRange();
  range.setStart(at.offsetNode, at.offset);
  return range;
}

/**
 * A margin lays the whole document out again, and the sheet in view would hold other text: what the reader was
 * looking at stays where it was instead. That is the caret if it is in view, else the text at the middle of the view,
 * as a point in the text rather than a block, so lines that wrap differently above it don't move it. Called before
 * the change; what it returns follows the layout that comes after.
 */
function anchorView(scroller: HTMLElement | null | undefined): () => void {
  const dom = scroller?.querySelector<HTMLElement>(".doc-content");
  if (!scroller || !dom) return () => {};
  const view = scroller.getBoundingClientRect();
  const inView = (range: Range | null | undefined): range is Range => {
    if (!range || !dom.contains(range.startContainer)) return false;
    const top = topOf(range);
    return top !== null && top >= view.top && top <= view.bottom;
  };
  const selection = getSelection();
  const caret = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  const sheet = dom.getBoundingClientRect();
  const middle = rangeAt(sheet.left + sheet.width / 2, view.top + view.height / 2);
  // Ranges follow the DOM as pagination moves it; the selection's own would follow the caret instead.
  const anchor = [caret, middle].find(inView);
  if (!anchor) return () => {};
  const offset = topOf(anchor)! - view.top;
  return () => {
    const correct = () => {
      const top = topOf(anchor);
      if (top !== null) scroller.scrollTop += top - scroller.getBoundingClientRect().top - offset;
    };
    const reflow = new ResizeObserver(correct);
    reflow.observe(dom);
    const repaged = new MutationObserver(correct);
    repaged.observe(dom, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    // The reader scrolling takes over.
    const stop = () => {
      reflow.disconnect();
      repaged.disconnect();
      clearTimeout(timer);
      scroller.removeEventListener("wheel", stop);
      scroller.removeEventListener("touchmove", stop);
    };
    const timer = window.setTimeout(stop, ANCHOR_MS);
    scroller.addEventListener("wheel", stop, { passive: true });
    scroller.addEventListener("touchmove", stop, { passive: true });
  };
}

interface Props {
  margins: Margins;
  onChange: (margins: Margins) => void;
  /** Sheets scaled down to one whole page at a time; a click on one asks to come back to full size there. */
  zoomed?: boolean;
  onZoom?: (zoomed: boolean) => void;
  /** False for a tab behind another: it still resizes with the window, and has no one to show its rulers to. */
  live?: boolean;
  /** The page in focus has margins of its own, and rulers for them on its sheet: these step aside. */
  away?: boolean;
  /** Canvas content: the side panel and the sheet. */
  children: ReactNode;
}

type Mark = { side: Side; sheet: number };

/**
 * Rulers framing the canvas, aligned to the sheet. Margin markers drag the margins of every sheet that hasn't set its
 * own (SheetRulers, on each sheet); while one is hovered or dragged its line runs across the whole view.
 */
export function Rulers({ margins, onChange, zoomed = false, onZoom, live = true, away = false, children }: Props) {
  const canvas = useRef<HTMLDivElement>(null);
  const tracked = useRef<(HTMLDivElement | null)[]>([]);
  const [sheets, setSheets] = useState(1);
  const [hot, setHot] = useState<Mark | null>(null);
  const [drag, setDrag] = useState<(Mark & { value: number }) | null>(null);
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const [zoom, setZoom] = useState<{ k: number; shrink: number } | null>(null);
  /** Where the canvas scrolls to once the zoom lands: a sheet's top, in unscaled sheets. */
  const land = useRef<number | null>(null);

  const page = () => canvas.current?.querySelector<HTMLElement>(":scope > .page") ?? null;

  // Geometry goes on the rulers and guides only: the margins element is watched by pagination.
  useLayoutEffect(() => {
    const scroller = canvas.current;
    if (!scroller || !live) return;
    const sync = () => {
      const sheet = page();
      if (!sheet) return;
      const c = scroller.getBoundingClientRect();
      const p = sheet.getBoundingClientRect();
      // Read before the writes below: after them it would lay the whole document out again, on every frame of a slide.
      const height = sheet.offsetHeight;
      for (const el of tracked.current) {
        el?.style.setProperty("--px", `${p.left - c.left}px`);
        el?.style.setProperty("--py", `${p.top - c.top}px`);
        el?.style.setProperty("--pw", `${p.width}px`);
      }
      setSheets(Math.max(1, Math.round((height - SHEET) / STRIDE) + 1));
    };
    const resize = new ResizeObserver(sync);
    resize.observe(scroller);
    for (const child of Array.from(scroller.children)) resize.observe(child);
    scroller.addEventListener("scroll", sync, { passive: true });
    sync();
    setSheet(page());
    return () => {
      resize.disconnect();
      scroller.removeEventListener("scroll", sync);
    };
  }, [live]);

  /** The sheet the canvas shows at the top of its view, at scale `k`. */
  const sheetInView = (k: number) => {
    const sheet = page();
    const scroller = canvas.current;
    if (!sheet || !scroller) return 0;
    return Math.max(0, Math.round((scroller.scrollTop - sheet.offsetTop + CANVAS_PAD) / (STRIDE * k)));
  };

  function zoomOut() {
    const sheet = page();
    const scroller = canvas.current;
    if (!sheet || !scroller) return;
    land.current = sheetInView(1);
    // Nothing on a scaled sheet is laid out or measured right: it's for looking at, so the text lets go of the caret.
    (document.activeElement as HTMLElement | null)?.blur?.();
    const k = Math.min(1, (scroller.clientHeight - 2 * CANVAS_PAD) / SHEET);
    setZoom({ k, shrink: (1 - k) * sheet.offsetHeight });
  }

  useLayoutEffect(() => {
    if (zoomed === !!zoom) return;
    if (zoomed) return zoomOut();
    land.current ??= sheetInView(zoom!.k);
    setZoom(null);
  }, [zoomed]);

  useLayoutEffect(() => {
    const sheet = page();
    const scroller = canvas.current;
    if (land.current === null || !sheet || !scroller) return;
    scroller.scrollTop = sheet.offsetTop + land.current * STRIDE * (zoom?.k ?? 1) - CANVAS_PAD;
    land.current = null;
  }, [zoom]);

  /** A click on a zoomed-out sheet zooms back in on it. */
  function pick(e: ReactMouseEvent) {
    const sheet = page();
    if (!zoom || !sheet) return;
    const y = e.clientY - sheet.getBoundingClientRect().top;
    land.current = Math.max(0, Math.min(sheets - 1, Math.floor(y / (STRIDE * zoom.k))));
    onZoom?.(false);
  }

  function measure(side: Side, sheet: number, x: number, y: number): number {
    const r = page()!.getBoundingClientRect();
    const top = r.top + sheet * STRIDE;
    const raw = { left: (x - r.left) / MM, right: (r.right - x) / MM, top: (y - top) / MM, bottom: (top + SHEET - y) / MM }[side];
    const max = (onX(side) ? PAGE_MM.width : PAGE_MM.height) - MIN_BODY_MM - margins[OPPOSITE[side]];
    const mm = Math.round(Math.min(Math.max(raw, 0), max) * 2) / 2;
    return Math.abs(mm - DEFAULT_MARGINS[side]) < SNAP_MM ? DEFAULT_MARGINS[side] : mm;
  }

  function start(e: ReactPointerEvent<HTMLDivElement>, side: Side, sheet: number) {
    if (e.button !== 0 || !page()) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    let value = margins[side];
    setDrag({ side, sheet, value });

    // Dragging moves the rulers and guides only, through their own copy of the variable: on the sheet it would lay
    // every page out again each frame, and text would change sheets under the pointer. The document follows on release.
    const shown = () => tracked.current.filter((el) => el !== null);
    const move = (ev: PointerEvent) => {
      value = measure(side, sheet, ev.clientX, ev.clientY);
      for (const el of shown()) el.style.setProperty(`--m-${side}`, `${value}mm`);
      setDrag({ side, sheet, value });
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      setDrag(null);
      for (const el of shown()) el.style.removeProperty(`--m-${side}`);
      if (value === margins[side]) return;
      const follow = anchorView(canvas.current);
      onChange({ ...margins, [side]: value });
      follow();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  const shown: Mark | null = drag ?? (away ? null : hot);
  const value = (side: Side) => (drag?.side === side ? drag.value : margins[side]);
  const label = (side: Side) => (
    <span
      className={`absolute rounded-md bg-ink px-[7px] py-[3px] font-mono text-[10px] leading-[1.2] whitespace-nowrap text-white ${LABEL[side]}`}
    >
      {formatCm(value(side))}
    </span>
  );
  const showX = !!shown && onX(shown.side);
  const showY = !!shown && !onX(shown.side);
  // Everything but the markers stays hidden until its ruler slides in.
  const fade = (show: boolean) => `transition-[opacity,background-color] duration-150 ease-[ease] ${show ? "opacity-100" : "opacity-0"}`;

  const marker = (side: Side, sheet: number) => (
    <div
      className={`pointer-events-auto absolute z-1 flex touch-none transition-colors duration-120 ease-[ease] hover:text-blue ${MARKER[side]} ${shown?.side === side && (onX(side) || shown.sheet === sheet) ? "text-blue" : "text-muted"}`}
      aria-label={`${{ top: "Top", bottom: "Bottom", left: "Left", right: "Right" }[side]} margin: ${formatCm(value(side))}`}
      onPointerDown={(e) => start(e, side, sheet)}
      onPointerEnter={() => setHot({ side, sheet })}
      onPointerLeave={() => setHot(null)}
      onDoubleClick={() => margins[side] !== DEFAULT_MARGINS[side] && onChange({ ...margins, [side]: DEFAULT_MARGINS[side] })}
    >
      {onX(side) ? (
        <svg width="11" height="7" viewBox="0 0 11 7">
          <path d="M0 0H11L5.5 7Z" fill="currentColor" />
        </svg>
      ) : (
        <svg width="7" height="11" viewBox="0 0 7 11">
          <path d="M0 0L7 5.5L0 11Z" fill="currentColor" />
        </svg>
      )}
    </div>
  );

  return (
    // `ruled` stays for the print sheet and the landing's demo.
    <div
      className={`ruled relative z-1 flex min-h-0 flex-1 overflow-hidden [--rl:20px] [--rl-peek:8px] print:block print:h-auto print:overflow-visible print:p-0 ${drag ? (onX(drag.side) ? "cursor-col-resize! **:cursor-col-resize!" : "cursor-row-resize! **:cursor-row-resize!") : ""}`}
      data-margins=""
      data-zoomed={zoom ? "" : undefined}
      style={{ ...marginVars(margins), ...(zoom && ({ "--zoom": zoom.k, "--zoom-shrink": `${zoom.shrink}px` } as CSSProperties)) }}
    >
      <div
        className={`${RULER} top-0 right-0 left-0 z-4 h-(--rl) border-b ${zoom ? "hidden" : ""} ${showX ? SHOWN : `border-transparent bg-transparent ${away ? "[transform:translateY(-100%)]" : "[transform:translateY(calc(var(--rl-peek)-var(--rl)))]"}`}`}
        ref={(el) => void (tracked.current[0] = el)}
      >
        <div className={`absolute top-0 bottom-0 left-[var(--px,0)] w-[var(--pw,210mm)] ${fade(true)} ${showX ? "bg-bg" : ""}`}>
          <div className={`absolute top-0 bottom-0 left-0 w-(--m-left) bg-hover ${fade(showX)}`} />
          <div className={`absolute top-0 right-0 bottom-0 w-(--m-right) bg-hover ${fade(showX)}`} />
          <div className={`${TICKS} ${TICKS_X} ${fade(showX)}`} />
          {CM_X.map((n) => (
            <span key={n} className={`${NUM} top-[3px] -translate-x-1/2 ${fade(showX)}`} style={{ left: `${n * 10}mm` }}>
              {n}
            </span>
          ))}
          {marker("left", 0)}
          {marker("right", 0)}
        </div>
      </div>
      <div
        className={`${RULER} top-0 bottom-0 left-0 z-3 w-(--rl) border-r ${zoom ? "hidden" : ""} ${showY ? SHOWN : `border-transparent bg-transparent ${away ? "[transform:translateX(-100%)]" : "[transform:translateX(calc(var(--rl-peek)-var(--rl)))]"}`}`}
        ref={(el) => void (tracked.current[1] = el)}
      >
        <div className="absolute top-[var(--py,0)] right-0 left-0">
          {Array.from({ length: sheets }, (_, i) => (
            <div key={i} className={`absolute right-0 left-0 h-[297mm] ${fade(true)} ${showY ? "bg-bg" : ""}`} style={{ top: i * STRIDE }}>
              <div className={`absolute top-0 right-0 left-0 h-(--m-top) bg-hover ${fade(showY)}`} />
              <div className={`absolute right-0 bottom-0 left-0 h-(--m-bottom) bg-hover ${fade(showY)}`} />
              <div className={`${TICKS} ${TICKS_Y} ${fade(showY)}`} />
              {CM_Y.map((n) => (
                <span key={n} className={`${NUM} right-[5px] left-0 -translate-y-1/2 text-center ${fade(showY)}`} style={{ top: `${n * 10}mm` }}>
                  {n}
                </span>
              ))}
              {marker("top", i)}
              {marker("bottom", i)}
            </div>
          ))}
        </div>
      </div>
      <div className="canvas" ref={canvas} onClick={zoom ? pick : undefined}>
        {children}
      </div>
      {/* The hovered margin as a line over the whole canvas, through every sheet. */}
      <div
        className={`pointer-events-none absolute inset-0 z-2 overflow-hidden max-[900px]:hidden print:hidden ${zoom ? "hidden" : ""}`}
        ref={(el) => void (tracked.current[2] = el)}
        aria-hidden="true"
      >
        {shown &&
          (onX(shown.side) ? (
            <div className={`absolute top-0 bottom-0 w-px bg-blue ${GUIDE[shown.side]}`}>{label(shown.side)}</div>
          ) : (
            Array.from({ length: sheets }, (_, i) => (
              <div key={i} className={`absolute right-0 left-0 h-px bg-blue ${GUIDE[shown.side]}`} style={{ "--sheet": `${i * STRIDE}px` } as CSSProperties}>
                {i === shown.sheet && label(shown.side)}
              </div>
            ))
          ))}
      </div>
      {sheet && createPortal(<SheetRulers page={sheet} defaults={margins} />, sheet)}
    </div>
  );
}

/** Rulers on each sheet with custom margins (PagePanel turns them on); the rest follow the outer ones. */
function SheetRulers({ page, defaults }: { page: HTMLElement; defaults: Margins }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [sheets, setSheets] = useState(1);
  const [pages, setPages] = useState<PageConfig[]>([]);
  const [hot, setHot] = useState<Mark | null>(null);
  const [drag, setDrag] = useState<(Mark & { value: number }) | null>(null);

  // The page's editor mounts after this does; the sheets and their margins come from its layout.
  useEffect(() => {
    let editor: Editor | null = null;
    let retry = 0;
    const read = () => {
      const pages = editor ? pageConfigs(editor.view) : [];
      setPages(pages);
      setSheets(Math.max(1, pages.length));
    };
    const find = () => {
      editor = (page.querySelector(".ProseMirror") as (HTMLElement & { editor?: Editor }) | null)?.editor ?? null;
      if (!editor) return void (retry = window.setTimeout(find, 50));
      editor.on("transaction", read);
      setEditor(editor);
      read();
    };
    find();
    return () => {
      clearTimeout(retry);
      editor?.off("transaction", read);
    };
  }, [page]);

  const at = (sheet: number) => pages[sheet].margins;
  const apply = (sheet: number, m: Margins) => editor && setSheetMargins(editor.view, sheet, m);

  function measure(side: Side, sheet: number, x: number, y: number): number {
    const r = page.getBoundingClientRect();
    const top = r.top + sheet * STRIDE;
    const raw = { left: (x - r.left) / MM, right: (r.right - x) / MM, top: (y - top) / MM, bottom: (top + SHEET - y) / MM }[side];
    const max = (onX(side) ? PAGE_MM.width : PAGE_MM.height) - MIN_BODY_MM - at(sheet)[OPPOSITE[side]];
    const mm = Math.round(Math.min(Math.max(raw, 0), max) * 2) / 2;
    return Math.abs(mm - defaults[side]) < SNAP_MM ? defaults[side] : mm;
  }

  function start(e: ReactPointerEvent<HTMLDivElement>, side: Side, sheet: number) {
    if (e.button !== 0 || !editor) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const from = at(sheet);
    let value = from[side];
    setDrag({ side, sheet, value });

    // Only the ruler and its guide move; the sheet is laid out with the new margin on release, like the document's.
    const move = (ev: PointerEvent) => {
      const next = measure(side, sheet, ev.clientX, ev.clientY);
      if (next === value) return;
      value = next;
      setDrag({ side, sheet, value });
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      setDrag(null);
      if (value === from[side]) return;
      const follow = anchorView(page.closest<HTMLElement>(".canvas"));
      apply(sheet, { ...from, [side]: value });
      follow();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  const shown: Mark | null = drag ?? hot;
  const value = (side: Side, sheet: number) => (drag?.side === side && drag.sheet === sheet ? drag.value : at(sheet)[side]);
  const fade = (show: boolean) => `transition-opacity duration-150 ease-[ease] ${show ? "opacity-100" : "opacity-0"}`;

  const marker = (side: Side, sheet: number) => (
    <div
      className={`pointer-events-auto absolute z-1 flex touch-none transition-colors duration-120 ease-[ease] hover:text-blue ${onX(side) ? X_MARKER : Y_MARKER} ${shown?.side === side && shown.sheet === sheet ? "text-blue" : "text-muted"}`}
      style={
        side === "left"
          ? { left: `${value(side, sheet)}mm` }
          : side === "right"
            ? { left: `calc(100% - ${value(side, sheet)}mm)` }
            : side === "top"
              ? { top: `${value(side, sheet)}mm` }
              : { top: `calc(100% - ${value(side, sheet)}mm)` }
      }
      aria-label={`Page ${sheet + 1}, ${side} margin: ${formatCm(value(side, sheet))}`}
      onPointerDown={(e) => start(e, side, sheet)}
      onPointerEnter={() => setHot({ side, sheet })}
      onPointerLeave={() => setHot(null)}
      onDoubleClick={() => at(sheet)[side] !== defaults[side] && apply(sheet, { ...at(sheet), [side]: defaults[side] })}
    >
      {onX(side) ? (
        <svg width="11" height="7" viewBox="0 0 11 7">
          <path d="M0 0H11L5.5 7Z" fill="currentColor" />
        </svg>
      ) : (
        <svg width="7" height="11" viewBox="0 0 7 11">
          <path d="M0 0L7 5.5L0 11Z" fill="currentColor" />
        </svg>
      )}
    </div>
  );

  /** The margin being set, as a line across its sheet with its value beside the marker. */
  const guide = (sheet: number) => {
    if (shown?.sheet !== sheet) return null;
    const { side } = shown;
    const v = `${value(side, sheet)}mm`;
    const chip = <span className={`${CHIP} ${onX(side) ? "-top-[26px] left-0 -translate-x-1/2" : "top-0 -left-[30px] -translate-x-full -translate-y-1/2"}`}>{formatCm(value(side, sheet))}</span>;
    return onX(side) ? (
      <div className="pointer-events-none absolute top-0 h-[297mm] w-px bg-blue" style={side === "left" ? { left: v } : { left: `calc(100% - ${v} - 1px)` }}>
        {chip}
      </div>
    ) : (
      <div className="pointer-events-none absolute right-0 left-0 h-px bg-blue" style={side === "top" ? { top: v } : { top: `calc(297mm - ${v} - 1px)` }}>
        {chip}
      </div>
    );
  };

  return (
    <div className="page-rulers pointer-events-none absolute inset-0 z-3 max-[900px]:hidden print:hidden" aria-hidden={!editor}>
      {Array.from({ length: sheets }, (_, i) => {
        if (!pages[i]?.custom || pages[i].locked) return null;
        const showX = shown?.sheet === i && onX(shown.side);
        const showY = shown?.sheet === i && !onX(shown.side);
        return (
          <div key={i} className="absolute right-0 left-0 h-[297mm]" style={{ top: i * STRIDE }}>
            <div className={`${PAGE_RULER} right-0 left-0 ${showX ? PAGE_SHOWN : ""}`} style={{ top: -RL - OFF, height: RL }}>
              <div className={`absolute top-0 bottom-0 left-0 bg-hover ${fade(showX)}`} style={{ width: `${value("left", i)}mm` }} />
              <div className={`absolute top-0 right-0 bottom-0 bg-hover ${fade(showX)}`} style={{ width: `${value("right", i)}mm` }} />
              <div className={`${TICKS} ${TICKS_X} ${fade(showX)}`} />
              {CM_X.map((n) => (
                <span key={n} className={`${NUM} top-[3px] -translate-x-1/2 ${fade(showX)}`} style={{ left: `${n * 10}mm` }}>
                  {n}
                </span>
              ))}
              {marker("left", i)}
              {marker("right", i)}
            </div>
            <div className={`${PAGE_RULER} top-0 bottom-0 ${showY ? PAGE_SHOWN : ""}`} style={{ left: -RL - OFF, width: RL }}>
              <div className={`absolute top-0 right-0 left-0 bg-hover ${fade(showY)}`} style={{ height: `${value("top", i)}mm` }} />
              <div className={`absolute right-0 bottom-0 left-0 bg-hover ${fade(showY)}`} style={{ height: `${value("bottom", i)}mm` }} />
              <div className={`${TICKS} ${TICKS_Y} ${fade(showY)}`} />
              {CM_Y.map((n) => (
                <span key={n} className={`${NUM} right-[5px] left-0 -translate-y-1/2 text-center ${fade(showY)}`} style={{ top: `${n * 10}mm` }}>
                  {n}
                </span>
              ))}
              {marker("top", i)}
              {marker("bottom", i)}
            </div>
            {guide(i)}
          </div>
        );
      })}
    </div>
  );
}
