import { type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_MARGINS, MIN_BODY_MM, type Margins, PAGE_MM, type Side, formatCm, marginVars } from "../lib/margins";
import { MM, SHEET, STRIDE } from "../lib/pagination";

const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };
const onX = (side: Side) => side === "left" || side === "right";
/** Pull toward the default so 1 in is easy to land on again. */
const SNAP_MM = 1;
const CM_X = Array.from({ length: PAGE_MM.width / 10 }, (_, i) => i + 1).slice(0, -1);
const CM_Y = Array.from({ length: Math.floor(PAGE_MM.height / 10) }, (_, i) => i + 1);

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
  const label = (side: Side) => <span className="rl-label">{formatCm(value(side))}</span>;

  const marker = (side: Side, sheet: number) => (
    <div
      className={`rl-marker ${side} ${shown?.side === side && (onX(side) || shown.sheet === sheet) ? "on" : ""}`}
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
    <div
      className={`ruled ${shown ? (onX(shown.side) ? "show-x" : "show-y") : ""} ${drag ? (onX(drag.side) ? "dragging-x" : "dragging-y") : ""}`} ref={root} data-margins="" style={marginVars(margins)}>
      <div className="rl-h" ref={(el) => void (tracked.current[0] = el)}>
        <div className="rl-track">
          <div className="rl-margin start" />
          <div className="rl-margin end" />
          <div className="rl-ticks" />
          {CM_X.map((n) => (
            <span key={n} className="rl-num" style={{ left: `${n * 10}mm` }}>
              {n}
            </span>
          ))}
          {marker("left", 0)}
          {marker("right", 0)}
        </div>
      </div>
      <div className="rl-v" ref={(el) => void (tracked.current[1] = el)}>
        <div className="rl-track">
          {Array.from({ length: sheets }, (_, i) => (
            <div key={i} className="rl-sheet" style={{ top: i * STRIDE }}>
              <div className="rl-margin start" />
              <div className="rl-margin end" />
              <div className="rl-ticks" />
              {CM_Y.map((n) => (
                <span key={n} className="rl-num" style={{ top: `${n * 10}mm` }}>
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
      <div className="rl-guides" ref={(el) => void (tracked.current[2] = el)} aria-hidden="true">
        {shown &&
          (onX(shown.side) ? (
            <div className={`rl-guide x ${shown.side}`}>{label(shown.side)}</div>
          ) : (
            Array.from({ length: sheets }, (_, i) => (
              <div key={i} className={`rl-guide y ${shown.side}`} style={{ "--sheet": `${i * STRIDE}px` } as CSSProperties}>
                {i === shown.sheet && label(shown.side)}
              </div>
            ))
          ))}
      </div>
    </div>
  );
}
