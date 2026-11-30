export interface EditRequest {
  /** Canonical HTML: one top-level block per line. */
  text: string;
  instruction: string;
  /** Inclusive range of block (line) indices to rewrite; absent means the whole document. */
  selection?: { start: number; end: number } | null;
  /** "write": the selection is an empty block marking where new content goes. */
  mode?: "edit" | "write";
}

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "done"; model: string }
  | { type: "error"; message: string };
