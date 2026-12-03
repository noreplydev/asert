import { DOMParser, DOMSerializer, type Node as PMNode } from "@tiptap/pm/model";
import { schema } from "./extensions";

/**
 * Canonical document form: one top-level block of HTML per line.
 * Diffs, the AI prompt, and storage all use it, so a line is always a reviewable block.
 */
export function serializeDoc(doc: PMNode): string {
  const lines: string[] = [];
  doc.content.forEach((node) => lines.push(serializeBlock(node)));
  return lines.join("\n");
}

/** One top-level block as its canonical single line of HTML. */
export function serializeBlock(node: PMNode): string {
  const wrap = document.createElement("div");
  wrap.replaceChildren(DOMSerializer.fromSchema(schema).serializeNode(node));
  // Code blocks hold raw newlines; escape them so they can't split a block across lines.
  return wrap.innerHTML.replace(/\n/g, "&#10;");
}

/** Inert document: untrusted HTML parsed here runs no scripts and loads no resources. */
function parseInert(html: string): HTMLElement {
  return new globalThis.DOMParser().parseFromString(html, "text/html").body;
}

/** Parsing through the editor schema both sanitizes model output and normalizes its formatting. */
export function canonicalize(html: string): string {
  return serializeDoc(DOMParser.fromSchema(schema).parse(parseInert(html)));
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Documents saved before the rich editor were plain text. */
export function toHtml(content: string): string {
  if (!content.trim() || content.trimStart().startsWith("<")) return content;
  return content
    .split("\n")
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("\n");
}

/** Where a cell sits in its table: row and column index among the table's rows and the row's cells. */
export interface CellRef {
  row: number;
  col: number;
}

function cellIn(tableLine: string, at: CellRef): { table: Element; cell: Element } | null {
  const table = parseInert(tableLine).querySelector("table");
  const cell = table?.querySelectorAll(":scope > tbody > tr")[at.row]?.children[at.col];
  return table && cell ? { table, cell } : null;
}

/** The table line with one cell's content wrapped in <selection>, so Claude sees which cell it rewrites. */
export function markCell(tableLine: string, at: CellRef): string {
  const found = cellIn(tableLine, at);
  if (!found) return tableLine;
  found.cell.innerHTML = `<selection>${found.cell.innerHTML}</selection>`;
  return found.table.outerHTML;
}

/** The table line with one cell's content replaced, parsed through the schema like any model output. */
export function replaceCell(tableLine: string, at: CellRef, html: string): string {
  const found = cellIn(tableLine, at);
  if (!found) return tableLine;
  found.cell.innerHTML = html;
  return canonicalize(found.table.outerHTML);
}

export function stripFences(text: string): string {
  return text.replace(/^\s*```(?:html)?\s*\n?/, "").replace(/\n?\s*```\s*$/, "");
}

export function plainText(html: string): string {
  return parseInert(html).textContent ?? "";
}
