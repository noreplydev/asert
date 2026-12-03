// Mirror of backend/src/protocol.ts: change both or the editor and the API drift apart.

/** A PDF the user attached to the prompt as source material. */
export interface Reference {
  name: string;
  /** Base64 of the file, without the data: prefix. */
  data: string;
}

/** The API's own ceiling is 32 MB per request; base64 adds a third. */
export const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

export interface EditRequest {
  /** Canonical HTML: one top-level block per line. */
  text: string;
  instruction: string;
  /** Inclusive range of block (line) indices to rewrite; absent means the whole document. */
  selection?: { start: number; end: number } | null;
  /**
   * "write": the selection is an empty block marking where new content goes.
   * "cell": no line selection; one table cell's content is wrapped in <selection> and only it is rewritten.
   */
  mode?: "edit" | "write" | "cell";
  references?: Reference[];
}

/** Draw a figure for the selected blocks, or revise the selected one; the reply is an HTML fragment. */
export interface FigureRequest {
  /** Canonical HTML: one top-level block per line. */
  text: string;
  instruction: string;
  selection: { start: number; end: number };
  /** Present when revising: the figure (the selected block) as it is now, HTML or an older SVG. */
  current?: string;
  references?: Reference[];
}

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "done"; model: string }
  | { type: "error"; message: string };
