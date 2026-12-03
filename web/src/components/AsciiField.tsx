import { useEffect, useRef } from "react";

const RAMP = " .:-=+*#%@";
const CELL_W = 6.6;
const CELL_H = 12;

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function render(cols: number, rows: number, t: number): string {
  let out = "";
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const n = noise(x / 22 + t, y / 9) * 0.65 + noise(x / 7 - t * 0.6, y / 4 + t * 0.3) * 0.35;
      const level = Math.max(0, (n - 0.38) / 0.62);
      out += RAMP[Math.min(RAMP.length - 1, Math.floor(level * RAMP.length))];
    }
    out += "\n";
  }
  return out;
}

/** Dithered texture behind the page; drifts while Claude is writing. */
export function AsciiField({ active }: { active: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  const time = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let size = { cols: 0, rows: 0 };
    const draw = () => (el.textContent = render(size.cols, size.rows, time.current));
    const ro = new ResizeObserver(([entry]) => {
      size = {
        cols: Math.ceil(entry.contentRect.width / CELL_W),
        rows: Math.ceil(entry.contentRect.height / CELL_H),
      };
      draw();
    });
    ro.observe(el);
    if (!active || matchMedia("(prefers-reduced-motion: reduce)").matches) return () => ro.disconnect();

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 110) return;
      last = now;
      time.current += 0.06;
      draw();
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [active]);

  return <pre ref={ref} className={`ascii ${active ? "active" : ""}`} aria-hidden="true" />;
}
