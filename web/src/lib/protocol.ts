// Mirror of backend/src/protocol.ts: change both or the editor and the API drift apart.

/** What can be attached as source material. */
export const REFERENCE_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];

/** A file the user attached to the prompt as source material: a PDF or an image. */
export interface Reference {
  name: string;
  /** Absent is a PDF, as every reference was before images. */
  type?: ReferenceType;
  /** Base64 of the file, without the data: prefix. */
  data: string;
}

/** The API's own ceiling is 32 MB per request; base64 adds a third. */
export const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

/** The document as the editor lays it out now, for placing things on a page with empty lines. */
export interface PageLayout {
  /** The page each block starts on, from 1. */
  pages: number[];
  /** Empty lines that fit between each block and the end of its page. */
  left: number[];
  /** Empty lines above each page's content that centre it on the page. */
  centred: number[];
  /** Lines of plain text on a page, and characters on a line, roughly. */
  lines: number;
  chars: number;
}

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
  layout?: PageLayout;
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

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** A turn of the document chat; the reply is prose, with any change to the document in <edit> blocks. */
export interface ChatRequest {
  /** Canonical HTML: one top-level block per line. */
  text: string;
  /** The conversation so far, ending with the user's new message. */
  messages: ChatMessage[];
  /** Blocks the user had selected when they wrote, if any. */
  selection?: { start: number; end: number } | null;
  references?: Reference[];
  layout?: PageLayout;
}

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "done"; model: string }
  | { type: "error"; message: string };
