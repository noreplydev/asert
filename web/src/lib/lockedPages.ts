/** A locked page among canonical lines (blocks.ts): its first line, which carries `data-page-locked="N"`, and how many. */
export interface LockedLines {
  start: number;
  count: number;
}

const CARRIER = /^<[a-z][a-z0-9]*\b[^>]*\sdata-page-locked="(\d+)"/;
const MARKED = /^<[a-z][a-z0-9]*\b[^>]*\sdata-locked="(\d+)"/;
const OPEN_TAG = /^<([a-z][a-z0-9]*)/;
const STRAY = /(<[a-z][a-z0-9]*\b[^>]*?)\sdata-(?:page-)?locked="[^"]*"/g;

/** The locked pages in a document's lines; as in the editor (pageSettings.ts), the next one cuts a page short. */
export function lockedLines(lines: string[]): LockedLines[] {
  const out: LockedLines[] = [];
  lines.forEach((line, i) => {
    const n = Number(CARRIER.exec(line)?.[1]);
    if (!n) return;
    const prev = out.at(-1);
    if (prev && prev.start + prev.count > i) prev.count = i - prev.start;
    out.push({ start: i, count: Math.min(n, lines.length - i) });
  });
  return out;
}

/** Whether line `i` is on a locked page. */
export const isLocked = (spans: LockedLines[], i: number) => spans.some((s) => i >= s.start && i < s.start + s.count);

/**
 * The document as the AI gets it, `shown` being `lines` as sent otherwise: a locked line is all there, to read and take
 * after, marked `data-locked="i"`. `restore` puts the original back for each marked line it gets, once, whatever the
 * AI wrote on it, and strips a lock or mark from any other line: only the editor locks a page.
 */
export function markLocked(lines: string[], shown: string[] = lines): { lines: string[]; restore: (text: string) => string } {
  const spans = lockedLines(lines);
  return {
    lines: shown.map((line, i) => (isLocked(spans, i) ? line.replace(OPEN_TAG, `<$1 data-locked="${i}"`) : line)),
    restore: (text) => {
      const used = new Set<number>();
      return text
        .split("\n")
        .flatMap((line) => {
          const m = MARKED.exec(line.trim());
          if (!m) return [line.replace(STRAY, "$1")];
          const i = Number(m[1]);
          if (used.has(i) || !isLocked(spans, i)) return [];
          used.add(i);
          return [lines[i]];
        })
        .join("\n");
    },
  };
}
