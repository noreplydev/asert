import { diffArrays, diffLines } from "diff";

export type Segment =
  | { kind: "same"; blocks: string[] }
  | { kind: "hunk"; id: number; before: string[]; after: string[] };

function lines(text: string): string[] {
  return text ? text.split("\n") : [];
}

const EMPTY = /^<(p|h[1-6])\b([^>]*)>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>$/i;

/** Attributes that make a line its page's settings. */
const SETTINGS = /\bdata-page-(bg|image|margins|locked)\b/;

/** A text block with nothing in it (`<p></p>`, `<h2><br></h2>`). Rules, other void blocks and a line carrying its page's settings aren't blank. */
export function isBlank(html: string): boolean {
  return EMPTY.test(html.trim()) && !SETTINGS.test(html);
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
  const rewrites = joined.some((s) => s.kind === "hunk" && ![...s.before, ...s.after].every(isBlank));
  return joined.flatMap((s): Segment[] => {
    if (s.kind === "same") return [s];
    // One blank line added between untouched blocks, beside real changes: spacing the user didn't ask for. Several, or
    // nothing but blank lines, place something on its page.
    if (rewrites && !s.before.length && s.after.length === 1 && isBlank(s.after[0])) return [];
    return align(s.before, s.after).map((h) => ({ kind: "hunk", id: id++, ...h }));
  });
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
    if (s.kind === "same" && prev?.kind === "hunk" && next?.kind === "hunk" && s.blocks.length === 1 && isBlank(s.blocks[0])) {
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

const isTable = (html: string) => html.startsWith("<table");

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

/** Above half in common, two texts are the same one edited. */
export const alike = (a: string, b: string) => overlap(a.trim(), b.trim()) >= 0.5;

function similar(a: string, b: string): boolean {
  // Two empty lines share all their (no) text; pairing them as an edit would split a hunk around nothing.
  if (isBlank(a) || isBlank(b)) return false;
  return sameKind(a, b) && alike(plain(a), plain(b));
}

/** Whether a hunk's words can be marked against each other: text turned into a table (or back) is a new structure. */
export function comparable(before: string[], after: string[]): boolean {
  return before.length > 0 && after.length > 0 && before.some(isTable) === after.some(isTable);
}

/** Longest run of in-order matches between two lists, as index pairs. */
export function matchUp<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): [number, number][] {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = same(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (same(a[i], b[j])) out.push([i++, j++]);
    else if (dp[i][j + 1] >= dp[i + 1][j]) j++;
    else i++;
  }
  return out;
}

const tag = (html: string) => /^<([\w-]+)/.exec(html)?.[1] ?? "";

/** Blocks with text, each with the blank lines after it (the first also takes those before). */
function withSpacing(blocks: string[]): string[][] {
  const out: string[][] = [];
  let lead: string[] = [];
  for (const b of blocks) {
    if (!isBlank(b)) {
      out.push([...lead, b]);
      lead = [];
    } else if (out.length) out[out.length - 1].push(b);
    else lead.push(b);
  }
  return out;
}

/**
 * A rewrite too deep to pair by its words still pairs by shape: a heading for a heading, a list for a list, and
 * paragraphs when there are as many on both sides. Otherwise it stays one replacement.
 */
function byKind(group: Pair): Pair[] {
  const anchors = matchUp(group.before, group.after, (x, y) => tag(x) !== "p" && tag(x) === tag(y));
  const out: Pair[] = [];
  let i = 0;
  let j = 0;
  for (const [a, b] of [...anchors, [group.before.length, group.after.length]]) {
    const olds = withSpacing(group.before.slice(i, a));
    const news = withSpacing(group.after.slice(j, b));
    if (olds.length > 1 && olds.length === news.length && olds.every((o, k) => tag(o.find((x) => !isBlank(x))!) === tag(news[k].find((x) => !isBlank(x))!))) {
      olds.forEach((before, k) => out.push({ before, after: news[k] }));
    } else if (a > i || b > j) out.push({ before: group.before.slice(i, a), after: group.after.slice(j, b) });
    if (a < group.before.length) out.push({ before: [group.before[a]], after: [group.after[b]] });
    i = a + 1;
    j = b + 1;
  }
  return out;
}

/**
 * Splits a changed run into reviewable hunks: blocks that are edits of each other pair up 1:1
 * (so small edits get word-level marks), the rest group as one replacement.
 */
export function align(before: string[], after: string[]): Pair[] {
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
    out.push(...byKind(group));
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
