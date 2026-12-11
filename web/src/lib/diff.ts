import { diffArrays, diffLines } from "diff";

export type Segment =
  | { kind: "same"; blocks: string[] }
  | { kind: "hunk"; id: number; before: string[]; after: string[] };

function lines(text: string): string[] {
  return text ? text.split("\n") : [];
}

const EMPTY = /^<(p|h[1-6])\b([^>]*)>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>$/i;

/** An empty line of page padding (pageBreak.ts): layout, not spacing. */
function isPadding(html: string): boolean {
  const m = EMPTY.exec(html.trim());
  return !!m && /\bdata-page-fill\b/.test(m[2]);
}

/**
 * Padding below a page's content. Its length is the layout's to keep (pagination.ts), so only adding or removing it
 * all is a change; the "top" kind above content is where a centred page sits, and every line of it counts.
 */
function isFill(html: string): boolean {
  return isPadding(html) && !/\bdata-page-fill="top"/.test(html) && !SETTINGS.test(html);
}

/** Attributes that make a line its page's settings. */
const SETTINGS = /\bdata-page-(bg|margins|locked)\b/;

/** A text block with nothing in it (`<p></p>`, `<h2><br></h2>`). Rules, other void blocks, page padding and a line carrying its page's background aren't blank. */
export function isBlank(html: string): boolean {
  return EMPTY.test(html.trim()) && !isPadding(html) && !SETTINGS.test(html);
}

/** Block-level diff (one block per line), with adjacent removals/additions merged into one reviewable hunk. */
export function buildSegments(before: string, after: string): Segment[] {
  const segments: Segment[] = [];
  let id = 0;
  let open: Extract<Segment, { kind: "hunk" }> | null = null;

  // Trailing newline keeps the last block comparable whether or not it is complete.
  for (const change of diffLines(before + "\n", after + "\n")) {
    const blocks = lines(change.value.replace(/\n$/, ""));
    if (!change.added && !change.removed) {
      open = null;
      segments.push({ kind: "same", blocks });
      continue;
    }
    if (!open) {
      open = { kind: "hunk", id: 0, before: [], after: [] };
      segments.push(open);
    }
    if (change.removed) open.before.push(...blocks);
    else open.after.push(...blocks);
  }

  const joined = joinAcrossBlanks(segments);
  return joined.flatMap((s, i): Segment[] => {
    if (s.kind === "same") return [s];
    // Blank lines added between untouched blocks: spacing the user didn't ask for.
    if (!s.before.length && s.after.every(isBlank)) return [];
    // Padding resized, not removed: the page still breaks there, and the layout sizes it anyway.
    if ([...s.before, ...s.after].every(isFill) && ((s.before.length && s.after.length) || paddedBeside(joined, i))) return [];
    return align(s.before, s.after).map((h) => ({ kind: "hunk", id: id++, ...h }));
  });
}

/** Whether untouched padding borders segment `i`, so adding or removing lines there leaves the page breaking as it did. */
function paddedBeside(segments: Segment[], i: number): boolean {
  const prev = segments[i - 1];
  const next = segments[i + 1];
  return (prev?.kind === "same" && isFill(prev.blocks.at(-1) ?? "")) || (next?.kind === "same" && isFill(next.blocks[0] ?? ""));
}

/**
 * A blank line the diff kept between two changes is an anchor by coincidence (the empty line written
 * into matched one of Claude's): left alone it splits one piece of writing into separate changes.
 */
function joinAcrossBlanks(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const prev = out[out.length - 1];
    const next = segments[i + 1];
    if (s.kind === "same" && prev?.kind === "hunk" && next?.kind === "hunk" && s.blocks.every(isBlank)) {
      prev.before.push(...s.blocks, ...next.before);
      prev.after.push(...s.blocks, ...next.after);
      i++;
      continue;
    }
    out.push(s);
  }
  return out;
}

type Pair = { before: string[]; after: string[] };

const spacingOnly = (h: Pair) => h.before.every(isBlank) && h.after.every(isBlank);

/** A blank line between two paired edits would be reviewed as an empty change of its own: it rides with its neighbour. */
function foldSpacing(hunks: Pair[]): Pair[] {
  const out: Pair[] = [];
  let pending: Pair = { before: [], after: [] };
  for (const h of hunks) {
    const into = out[out.length - 1];
    if (spacingOnly(h) && into) {
      into.before.push(...h.before);
      into.after.push(...h.after);
    } else if (spacingOnly(h)) {
      pending.before.push(...h.before);
      pending.after.push(...h.after);
    } else {
      out.push({ before: [...pending.before, ...h.before], after: [...pending.after, ...h.after] });
      pending = { before: [], after: [] };
    }
  }
  return out.length ? out : [pending];
}

const plain = (html: string) => html.replace(/<[^>]*>/g, "").trim();

export const isTable = (html: string) => html.startsWith("<table");

/** Text turned into a table (or back) is a new structure, not an edit: striking only the words it dropped would misread. */
function sameKind(a: string, b: string): boolean {
  return isTable(a) === isTable(b);
}

/** Share of characters two texts have in common. */
function overlap(x: string, y: string): number {
  if (!x || !y) return x === y ? 1 : 0;
  let kept = 0;
  for (const part of diffArrays(x.split(/(\s+)/), y.split(/(\s+)/))) {
    if (!part.added && !part.removed) kept += part.value.join("").length;
  }
  return kept / Math.max(x.length, y.length);
}

/** Above half in common, two blocks are the same paragraph edited. */
function similar(a: string, b: string): boolean {
  // Two empty lines share all their (no) text; pairing them as an edit would split a hunk around nothing.
  if (isBlank(a) || isBlank(b)) return false;
  return sameKind(a, b) && overlap(plain(a), plain(b)) >= 0.5;
}

/** Whether a hunk's words can be marked against each other: text turned into a table (or back) is a new structure. */
export function comparable(before: string[], after: string[]): boolean {
  return before.length > 0 && after.length > 0 && before.some(isTable) === after.some(isTable);
}

/**
 * Splits a changed run into reviewable hunks: blocks that are edits of each other pair up 1:1
 * (so small edits get word-level marks), the rest group as one replacement.
 */
function align(before: string[], after: string[]): { before: string[]; after: string[] }[] {
  const n = before.length;
  const m = after.length;
  // LCS over "similar" instead of "equal".
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = similar(before[i], after[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: { before: string[]; after: string[] }[] = [];
  let group = { before: [] as string[], after: [] as string[] };
  const flush = () => {
    if (!group.before.length && !group.after.length) return;
    out.push(group);
    group = { before: [], after: [] };
  };

  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && similar(before[i], after[j]) && dp[i][j] === dp[i + 1][j + 1] + 1) {
      flush();
      out.push({ before: [before[i++]], after: [after[j++]] });
    } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
      group.after.push(after[j++]);
    } else {
      group.before.push(before[i++]);
    }
  }
  flush();
  return foldSpacing(out);
}

const TOKEN = /\n|<[^>]*>|&#?\w+;|\s+|[\p{L}\p{N}_'’]+|[^\s<]/gu;

function tokenize(html: string): string[] {
  return html.match(TOKEN) ?? [];
}

interface Tok {
  t: string;
  changed: boolean;
}

const isTag = (t: string) => t.startsWith("<");
/** Text with no letters or digits: spaces, commas, quotes. */
const isGlue = (t: string) => t !== "\n" && !isTag(t) && !/[\p{L}\p{N}]/u.test(t);

/**
 * Wraps changed text in runs, so a rewritten phrase reads as one highlight instead of a row
 * of separate chips. Runs never cross tags.
 */
function render(toks: Tok[], cls: string): string[] {
  // Unchanged spaces and punctuation between two changed tokens join the run.
  let i = 0;
  while (i < toks.length) {
    if (toks[i].changed || !isGlue(toks[i].t)) {
      i++;
      continue;
    }
    let j = i;
    while (j < toks.length && !toks[j].changed && isGlue(toks[j].t)) j++;
    if (toks[i - 1]?.changed && toks[j]?.changed) for (let k = i; k < j; k++) toks[k].changed = true;
    i = j;
  }
  let out = "";
  let open = false;
  // Whitespace inside a run is held back so a run never ends on a highlighted space.
  let held = "";
  const close = () => {
    if (open) out += "</span>";
    open = false;
    out += held;
    held = "";
  };
  for (const { t, changed } of toks) {
    const text = !isTag(t) && t !== "\n";
    if (changed && text) {
      if (!t.trim()) {
        if (open) held += t;
        else out += t;
        continue;
      }
      if (!open) {
        out += `<span class="${cls}">`;
        open = true;
      }
      out += held + t;
      held = "";
      continue;
    }
    close();
    out += t;
  }
  close();
  return out ? out.split("\n") : [];
}

/** Word-level highlight across a hunk's blocks; tags pass through, so each side keeps its exact markup. */
export function highlightHunk(before: string[], after: string[]): { old: string[]; new: string[] } {
  const oldSide: Tok[] = [];
  const newSide: Tok[] = [];
  for (const c of diffArrays(tokenize(before.join("\n")), tokenize(after.join("\n")))) {
    for (const t of c.value) {
      if (!c.added) oldSide.push({ t, changed: !!c.removed });
      if (!c.removed) newSide.push({ t, changed: !!c.added });
    }
  }
  return { old: render(oldSide, "w-del"), new: render(newSide, "w-ins") };
}
