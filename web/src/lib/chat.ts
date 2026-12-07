/** Blocks `start`–`end` (inclusive, by the indices the AI was sent) replaced by `blocks`. */
export interface ChatEdit {
  start: number;
  end: number;
  blocks: string[];
}

const EDIT = /<edit\s+start="(\d+)"\s+end="(\d+)"\s*>([\s\S]*?)<\/edit>/g;

/**
 * The AI's reply split into what the chat shows and what goes to the document. Works on a partial reply too:
 * an edit still being written is cut from the prose and reported as `editing`.
 */
export function parseReply(reply: string): { prose: string; edits: ChatEdit[]; editing: boolean } {
  const edits: ChatEdit[] = [];
  let prose = reply.replace(EDIT, (_, start: string, end: string, body: string) => {
    const blocks = body.split("\n").filter((line) => line.trim() !== "");
    edits.push({ start: +start, end: +end, blocks });
    return "";
  });
  const open = prose.search(/<edit\b/);
  const editing = open !== -1;
  if (editing) prose = prose.slice(0, open);
  // A tag cut mid-stream ("<ed") would flash in the chat for a moment.
  prose = prose.replace(/<[a-z]*$/i, "");
  return { prose: prose.replace(/\n{3,}/g, "\n\n").trim(), edits, editing };
}

/** The document with every edit applied, or null when one falls outside it or two overlap. */
export function applyEdits(lines: string[], edits: ChatEdit[]): string[] | null {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++) {
    const { start, end } = sorted[i];
    if (start > end || end >= lines.length) return null;
    if (i > 0 && start <= sorted[i - 1].end) return null;
  }
  const out = [...lines];
  for (const { start, end, blocks } of sorted.reverse()) out.splice(start, end - start + 1, ...blocks);
  return out;
}
