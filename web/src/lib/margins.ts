import type { CSSProperties } from "react";

/** Page margins in mm. */
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type Side = keyof Margins;

/** Docs' default: 1 in on every side. */
export const DEFAULT_MARGINS: Margins = { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 };

const KEY = "notes.margins.v1";

/** App-wide, not per document: every sheet that hasn't set its own margins uses these. */
export function loadMargins(): Margins {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_MARGINS, ...(JSON.parse(raw) as Partial<Margins>) } : DEFAULT_MARGINS;
  } catch {
    return DEFAULT_MARGINS;
  }
}

export function saveMargins(margins: Margins): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(margins));
  } catch {
    // Quota or privacy mode: the margins hold for this session only.
  }
}

export const PAGE_MM = { width: 210, height: 297 } as const;
/** Smallest text column or text height a drag can leave. */
export const MIN_BODY_MM = 40;

const UNIT_MM: Record<string, number> = { "": 1, mm: 1, cm: 10, in: 25.4 };

/** A page's own margins (`data-page-margins`): one to four lengths, in CSS order; bare numbers are mm. */
export function parseMargins(value: string | null | undefined): Margins | null {
  if (!value) return null;
  const mm: number[] = [];
  for (const token of value.trim().toLowerCase().split(/[\s,]+/)) {
    const m = /^(\d+(?:\.\d+)?)(mm|cm|in)?$/.exec(token);
    if (!m) return null;
    mm.push(Math.round(parseFloat(m[1]) * UNIT_MM[m[2] ?? ""] * 10) / 10);
  }
  if (!mm.length || mm.length > 4) return null;
  const [top, right = top, bottom = top, left = right] = mm;
  // Room for text must remain, as the rulers' drag leaves it.
  if (top + bottom > PAGE_MM.height - MIN_BODY_MM || left + right > PAGE_MM.width - MIN_BODY_MM) return null;
  return { top, right, bottom, left };
}

export const formatMargins = (m: Margins) => `${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm`;

export const sameMargins = (a: Margins, b: Margins) => a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

export const marginVars = (m: Margins) =>
  ({
    "--m-top": `${m.top}mm`,
    "--m-right": `${m.right}mm`,
    "--m-bottom": `${m.bottom}mm`,
    "--m-left": `${m.left}mm`,
  }) as CSSProperties;

export const formatCm = (mm: number) => `${(mm / 10).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} cm`;
