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

interface PanelProps {
  value: string | null;
  presets?: (string | null)[];
  /** Label for the `null` preset: what clearing the colour means here. */
  noneLabel?: string;
  /** `done`: the choice is final (a preset or a typed hex); dragging reports false. */
  onChange: (color: string | null, done: boolean) => void;
}

/** Presets, then a saturation/brightness field, a hue strip, hex entry and recent custom colours. */
export function ColorPanel({ value, presets = [], noneLabel = "Sin color", onChange }: PanelProps) {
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
  };
  const commitDraft = () => {
    const hex = normalizeHex(draft);
    if (!hex) return setDraft(current ?? "");
    remember(hex);
    onChange(hex, true);
  };
  const eyeDropper = typeof window !== "undefined" && "EyeDropper" in window;

  return (
    <div className="cp" onMouseDown={(e) => e.target instanceof HTMLInputElement || e.preventDefault()}>
      {presets.length > 0 && (
        <div className="cp-grid">
          {presets.map((c) => (
            <Chip key={c ?? "none"} color={c} on={current === (c && normalizeHex(c))} label={c ?? noneLabel} onPick={() => onChange(c, true)} />
          ))}
        </div>
      )}
      <div
        ref={field}
        className="cp-field"
        style={{ background: `hsl(${hsv.h} 100% 50%)` }}
        onPointerDown={(e) => drag(field.current!, e, (x, y) => apply({ ...latest.current, s: x, v: 1 - y }), keep)}
      >
        <span className="cp-thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }} />
      </div>
      <div
        ref={strip}
        className="cp-hue"
        onPointerDown={(e) => drag(strip.current!, e, (x) => apply({ ...latest.current, h: x * 359.9 }), keep)}
      >
        <span className="cp-thumb" style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="cp-row">
        <span className="cp-preview" style={{ background: current ?? "transparent" }} />
        <input
          className="cp-hex"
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
            className="cp-tool"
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
        <div className="cp-recent">
          <span className="cp-label">Recientes</span>
          <div className="cp-grid">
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
      className={`cp-chip ${color === null ? "none" : ""} ${on ? "on" : ""}`}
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
    <div ref={box} className="cp-pop" style={pos ?? { visibility: "hidden", top: 0, left: 0 }} role="dialog" aria-label="Elegir color">
      <ColorPanel
        {...panel}
        onChange={(c, done) => {
          panel.onChange(c, done);
          if (done) onClose();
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
