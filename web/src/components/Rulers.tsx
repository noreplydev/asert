import { type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_MARGINS, MIN_BODY_MM, type Margins, PAGE_MM, type Side, formatCm, marginVars } from "../lib/margins";
import { MM, SHEET, STRIDE } from "../lib/pagination";

const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };
const onX = (side: Side) => side === "left" || side === "right";
/** Pull toward the default so 1 in is easy to land on again. */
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

interface Props {
  margins: Margins;
  onChange: (margins: Margins) => void;
  /** Canvas content: the side panel and the sheet. */
  children: ReactNode;
}

type Mark = { side: Side; sheet: number };

/**
 * Rulers framing the canvas, aligned to the sheet. Margin markers drag the app-wide margins; while one
 * is hovered or dragged its line runs across the whole view, through every sheet.
 */
export function Rulers({ margins, onChange, children }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const tracked = useRef<(HTMLDivElement | null)[]>([]);
  const [sheets, setSheets] = useState(1);
  const [hot, setHot] = useState<Mark | null>(null);
  const [drag, setDrag] = useState<(Mark & { value: number }) | null>(null);

  const page = () => canvas.current?.querySelector<HTMLElement>(":scope > .page") ?? null;

  // Geometry goes on the rulers and guides only: the margins element is watched by pagination.
  useLayoutEffect(() => {
    const scroller = canvas.current;
    if (!scroller) return;
    const sync = () => {
      const sheet = page();
      if (!sheet) return;
      const c = scroller.getBoundingClientRect();
      const p = sheet.getBoundingClientRect();
      for (const el of tracked.current) {
        el?.style.setProperty("--px", `${p.left - c.left}px`);
        el?.style.setProperty("--py", `${p.top - c.top}px`);
        el?.style.setProperty("--pw", `${p.width}px`);
      }
      setSheets(Math.max(1, Math.round((sheet.offsetHeight - SHEET) / STRIDE) + 1));
    };
    const resize = new ResizeObserver(sync);
    resize.observe(scroller);
    for (const child of Array.from(scroller.children)) resize.observe(child);
    scroller.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => {
      resize.disconnect();
      scroller.removeEventListener("scroll", sync);
    };
  }, []);

  function measure(side: Side, sheet: number, x: number, y: number): number {
    const r = page()!.getBoundingClientRect();
    const top = r.top + sheet * STRIDE;
    const raw = { left: (x - r.left) / MM, right: (r.right - x) / MM, top: (y - top) / MM, bottom: (top + SHEET - y) / MM }[side];
    const max = (onX(side) ? PAGE_MM.width : PAGE_MM.height) - MIN_BODY_MM - margins[OPPOSITE[side]];
    const mm = Math.round(Math.min(Math.max(raw, 0), max) * 2) / 2;
    return Math.abs(mm - DEFAULT_MARGINS[side]) < SNAP_MM ? DEFAULT_MARGINS[side] : mm;
  }

  function start(e: ReactPointerEvent<HTMLDivElement>, side: Side, sheet: number) {
    if (e.button !== 0 || !page() || !root.current) return;
    e.preventDefault();
    const el = root.current;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    let value = margins[side];
    setDrag({ side, sheet, value });

    // The variable is written directly while dragging; app state (and storage) only on release.
    const move = (ev: PointerEvent) => {
      value = measure(side, sheet, ev.clientX, ev.clientY);
      el.style.setProperty(`--m-${side}`, `${value}mm`);
      setDrag({ side, sheet, value });
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      setDrag(null);
      if (value !== margins[side]) onChange({ ...margins, [side]: value });
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  const shown: Mark | null = drag ?? hot;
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
      aria-label={`Margen ${{ top: "superior", bottom: "inferior", left: "izquierdo", right: "derecho" }[side]}: ${formatCm(value(side))}`}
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
      ref={root}
      data-margins=""
      style={marginVars(margins)}
    >
      <div
        className={`${RULER} top-0 right-0 left-0 z-4 h-(--rl) border-b ${showX ? SHOWN : "border-transparent bg-transparent [transform:translateY(calc(var(--rl-peek)-var(--rl)))]"}`}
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
        className={`${RULER} top-0 bottom-0 left-0 z-3 w-(--rl) border-r ${showY ? SHOWN : "border-transparent bg-transparent [transform:translateX(calc(var(--rl-peek)-var(--rl)))]"}`}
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
      <div className="canvas" ref={canvas}>
        {children}
      </div>
      {/* The hovered margin as a line over the whole canvas, through every sheet. */}
      <div
        className="pointer-events-none absolute inset-0 z-2 overflow-hidden max-[900px]:hidden print:hidden"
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
    </div>
  );
}
