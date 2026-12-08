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

/** App-wide, not per document: every sheet in the app uses the same page setup. */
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

export const marginVars = (m: Margins) =>
  ({
    "--m-top": `${m.top}mm`,
    "--m-right": `${m.right}mm`,
    "--m-bottom": `${m.bottom}mm`,
    "--m-left": `${m.left}mm`,
  }) as CSSProperties;

export const formatCm = (mm: number) => `${(mm / 10).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} cm`;
