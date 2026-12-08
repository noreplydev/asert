import { Pipette } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Hsv = { h: number; s: number; v: number };

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
const RECENT_KEY = "asert.colors.recent";
const RECENT_MAX = 8;

export function normalizeHex(input: string): string | null {
  const m = input.trim().match(HEX);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

function hexToHsv(hex: string): Hsv {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex({ h, s, v }: Hsv): string {
  const f = (k: number) => {
    const x = (k + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(x, 4 - x, 1))) * 255);
  };
  return `#${[f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function readRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((c): c is string => typeof c === "string" && !!normalizeHex(c)) : [];
  } catch {
    return [];
  }
}

function remember(color: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([color, ...readRecent().filter((c) => c !== color)].slice(0, RECENT_MAX)));
  } catch {
    // Private mode or full storage: recents are a convenience.
  }
}

/** Calls `onMove` with the pointer's 0–1 position inside `el` until the button is released. */
function drag(el: HTMLElement, e: ReactPointerEvent, onMove: (x: number, y: number) => void, onEnd: () => void) {
  // Keeps the editor's selection: the picker applies to it.
  e.preventDefault();
  const move = (ev: PointerEvent) => {
    const r = el.getBoundingClientRect();
    onMove(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)));
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    onEnd();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  move(e.nativeEvent);
}

const GRID = "grid grid-cols-[repeat(8,22px)] gap-1.5";
const THUMB =
  "pointer-events-none absolute size-3.5 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.25),0_1px_3px_rgba(0,0,0,0.3)]";
const CHECKER = "bg-[conic-gradient(#eee_25%,#fff_0_50%,#eee_0_75%,#fff_0)] bg-size-[8px_8px]";
// A red slash: the "no colour" chip.
const NONE =
  "bg-[linear-gradient(to_top_right,transparent_calc(50%-0.75px),var(--del-rail)_calc(50%-0.75px),var(--del-rail)_calc(50%+0.75px),transparent_calc(50%+0.75px)),linear-gradient(var(--bg),var(--bg))]";

interface PanelProps {
  value: string | null;
  presets?: (string | null)[];
  /** Label for the `null` preset: what clearing the colour means here. */
  noneLabel?: string;
  /** `done`: the choice is final (a preset or a typed hex); dragging reports false. */
  onChange: (color: string | null, done: boolean) => void;
  /** A drag also reports done once, on release, and a done choice leaves the popover open: one edit per drag. */
  settle?: boolean;
}

/** Presets, then a saturation/brightness field, a hue strip, hex entry and recent custom colours. */
export function ColorPanel({ value, presets = [], noneLabel = "Sin color", onChange, settle = false }: PanelProps) {
  const current = value ? normalizeHex(value) : null;
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(current ?? "#0d5bff"));
  const [draft, setDraft] = useState(current ?? "");
  const [recent, setRecent] = useState(readRecent);
  const field = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const latest = useRef(hsv);

  // Follow outside changes, but not the echo of our own: greys carry no hue, and round-tripping would lose it.
  useEffect(() => {
    if (current && current !== hsvToHex(latest.current)) {
      const next = hexToHsv(current);
      latest.current = next;
      setHsv(next);
    }
    setDraft(current ?? "");
  }, [current]);

  const apply = (next: Hsv) => {
    latest.current = next;
    setHsv(next);
    const hex = hsvToHex(next);
    setDraft(hex);
    onChange(hex, false);
  };
  const keep = () => {
    const hex = hsvToHex(latest.current);
    remember(hex);
    setRecent(readRecent());
    if (settle) onChange(hex, true);
  };
  const commitDraft = () => {
    const hex = normalizeHex(draft);
    if (!hex) return setDraft(current ?? "");
    remember(hex);
    onChange(hex, true);
  };
  const eyeDropper = typeof window !== "undefined" && "EyeDropper" in window;

  return (
    <div className="flex w-[218px] flex-col gap-2.5" onMouseDown={(e) => e.target instanceof HTMLInputElement || e.preventDefault()}>
      {presets.length > 0 && (
        <div className={GRID}>
          {presets.map((c) => (
            <Chip key={c ?? "none"} color={c} on={current === (c && normalizeHex(c))} label={c ?? noneLabel} onPick={() => onChange(c, true)} />
          ))}
        </div>
      )}
      <div
        ref={field}
        className="relative h-32 cursor-crosshair touch-none rounded-lg before:absolute before:inset-0 before:rounded-[inherit] before:bg-[linear-gradient(to_top,#000,transparent),linear-gradient(to_right,#fff,rgba(255,255,255,0))]"
        style={{ background: `hsl(${hsv.h} 100% 50%)` }}
        onPointerDown={(e) => drag(field.current!, e, (x, y) => apply({ ...latest.current, s: x, v: 1 - y }), keep)}
      >
        <span className={THUMB} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }} />
      </div>
      <div
        ref={strip}
        className="relative h-2.5 cursor-ew-resize touch-none rounded-full bg-[linear-gradient(to_right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)]"
        onPointerDown={(e) => drag(strip.current!, e, (x) => apply({ ...latest.current, h: x * 359.9 }), keep)}
      >
        <span className={`${THUMB} top-1/2`} style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="flex items-center gap-1.5">
        <span className={`size-[26px] shrink-0 rounded-[7px] border border-black/10 ${CHECKER}`} style={{ background: (settle && normalizeHex(draft)) || current || "transparent" }} />
        <input
          className="h-[26px] min-w-0 flex-1 rounded-[7px] border border-line-strong bg-bg px-2 font-mono text-[12px] text-ink lowercase outline-none focus:border-blue focus:shadow-[0_0_0_3px_var(--blue-soft)]"
          value={draft}
          placeholder="#000000"
          spellCheck={false}
          maxLength={7}
          aria-label="Color en hexadecimal"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitDraft();
            }
          }}
        />
        {eyeDropper && (
          <button
            type="button"
            className="grid size-[26px] shrink-0 place-items-center rounded-[7px] border-none bg-transparent text-[#4a4a4a] hover:bg-hover hover:text-ink"
            title="Tomar un color de la pantalla"
            onClick={async () => {
              try {
                const { sRGBHex } = await new (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper().open();
                const hex = normalizeHex(sRGBHex);
                if (!hex) return;
                remember(hex);
                setRecent(readRecent());
                onChange(hex, true);
              } catch {
                // Cancelled with Esc.
              }
            }}
          >
            <Pipette size={14} strokeWidth={1.75} />
          </button>
        )}
      </div>
      {recent.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-line pt-2">
          <span className="font-mono text-[9.5px] tracking-[0.12em] text-muted uppercase">Recientes</span>
          <div className={GRID}>
            {recent.map((c) => (
              <Chip key={c} color={c} on={current === c} label={c} onPick={() => onChange(c, true)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ color, on, label, onPick }: { color: string | null; on: boolean; label: string; onPick: () => void }) {
  return (
    <button
      type="button"
      className={`size-[22px] cursor-pointer rounded-md border border-black/10 p-0 transition-transform duration-100 hover:scale-110 ${color === null ? NONE : ""} ${on ? "shadow-[0_0_0_2px_var(--bg),0_0_0_3.5px_var(--blue)]" : ""}`}
      style={color ? { background: color } : undefined}
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onPick}
    />
  );
}

/** Floats over everything, under `anchor` (or above it when there's no room), and closes on Esc or a click elsewhere. */
export function ColorPopover({ anchor, onClose, ...panel }: PanelProps & { anchor: HTMLElement; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const el = box.current;
      if (!el) return;
      // Layout size, not the rect: the entry animation starts scaled down.
      const { offsetWidth: width, offsetHeight: height } = el;
      const below = a.bottom + 6;
      const top = below + height > window.innerHeight - 8 && a.top - 6 - height > 8 ? a.top - 6 - height : below;
      setPos({ top, left: Math.min(Math.max(8, a.left), window.innerWidth - width - 8) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);

  useEffect(() => {
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !anchor.contains(t)) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={box}
      className="fixed z-60 animate-[bubble-in_140ms_ease-out] rounded-[14px] border border-line-strong bg-bg p-2.5 shadow-[0_14px_40px_rgba(0,0,0,0.14)]"
      style={pos ?? { visibility: "hidden", top: 0, left: 0 }} role="dialog" aria-label="Elegir color">
      <ColorPanel
        {...panel}
        onChange={(c, done) => {
          panel.onChange(c, done);
          if (done && !panel.settle) onClose();
        }}
      />
    </div>,
    document.body,
  );
}

/** A trigger and its popover: `children` renders the trigger, given the props that open it. */
export function ColorMenu({
  children,
  ...panel
}: PanelProps & {
  children: (trigger: { ref: (el: HTMLElement | null) => void; open: boolean; toggle: () => void }) => ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      {children({ ref: setAnchor, open, toggle: () => setOpen((o) => !o) })}
      {open && anchor && <ColorPopover {...panel} anchor={anchor} onClose={() => setOpen(false)} />}
    </>
  );
}
