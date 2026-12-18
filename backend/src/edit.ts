import type { IncomingMessage } from "node:http";
import type { Request, Response } from "express";
import type { User } from "./db/storage.ts";
import { type Model, ReplyError } from "./model.ts";
import { type EditRequest, type PageLayout, REFERENCE_TYPES, type Reference, type StreamEvent } from "./protocol.ts";
import type { Quota } from "./quota.ts";

export const BLOCK_FORMAT = `The document is HTML with exactly one top-level block element per line: <p>, <h1>-<h3>, <ul>, <ol>, <ul data-type="taskList">, <blockquote>, <pre><code>, <hr>, <table>. A paragraph or heading, in a table cell too, is aligned across the page with style="text-align: left", "center", "right" or "justify"; left is the default and needs no style. An empty <p></p> is a blank line, and blank lines are the only way to place things up or down a page. A block may carry data-page-bg="#rrggbb": the page it starts on has that background colour. To colour a page, put it on that page's first block (empty lines count) and on no other block of the page. A page's own margins go on that same block the same way: data-page-margins="20mm 15mm 20mm 15mm" (top, right, bottom, left, as in CSS); pages without it keep the document's. data-page-image="N" on that block is the page's background image, which you can't see: keep it, unchanged, on the page's first block, drop it only when asked to remove the image, and never write one of your own. Lines carrying data-locked="N" are a locked page: read them like any other, their look included, but the editor keeps them as they are, so leave each one where it is, and put data-locked or data-page-locked on no line of your own. Tables are written as <table><tbody><tr><th><p>…</p></th>…</tr><tr><td><p>…</p></td>…</tr></tbody></table>: a first row of <th> header cells when the columns have names, each cell's content inside <p>, the whole table on one line. A merged cell carries colspan="N" or rowspan="N" and the cells it covers are left out, so every row spans the same number of columns, counting colspans and the rowspans reaching down from rows above; copy merges as they are unless asked to change them. Sized columns add a <colgroup> of <col style="width: N%"> (shares of the table, summing to 100) before <tbody>, a taller row carries style="height: Npx", and a table narrower than the text carries data-width="N" (percent of it); copy these unless asked to resize. A cell may carry style="background-color: …"; the <table> may carry style with --table-bg, --table-border (colour) and --table-border-width, data-outline="none" to drop its outer edge, and data-lines="horizontal", "vertical" or "none" to draw only those lines between cells. Use a table when the instruction asks for one or the content is a comparison or a set of items sharing the same fields. A <p> or heading may carry style="line-height: 1.2", a unitless line spacing for that block (paragraphs default to 1.7, headings to 1.15); lower it to set lines or stacked headings closer. On an <hr> it sets the space above and below the line the same way, 1.7 being the usual gap. Inline formatting uses <strong>, <em>, <u>, <s>, <code>, <a href>, <mark>, and <span style> for color, font family, font weight (100-900) and font size (pt). Any Google Fonts family works, written with a generic fallback: font-family: "Playfair Display", serif. Write your output in the same format: one top-level block per line, never split a block across lines, no other tags.`;

/** How to place things on a page: the model sees the HTML, never the page, so the counts come from the editor. */
export const PLACING = `Placing things on a page is done with a run of empty <p></p> lines, one per line of space, counted from the layout you are given:
- To start a block on a new page, the run of empty lines before it must be exactly as long as the lines left on the page after the last block with text before it: one fewer and it stays on that page, one more and it starts a line down the next. Empty lines already there count towards the run.
- To centre a page's content, put above it, at the top of its page, as many empty lines as the layout says centre that page, counting those already there.
- To move something up or down by some lines, remove or add that many before it.
- What follows on later pages should stay where it is: lines you add above a page's content come out of the run of empty lines below it, and lines you remove go back into it.
- Text you add, remove or rewrite takes or frees lines too: allow for it, using the lines on a page and the characters on a line. Each block takes whole lines: its characters divided by the characters on a line, rounded up. A one-line heading takes 1.25 lines at level 1 and about 1 at the others.
- Before a new page that follows text you wrote yourself, your count is an estimate, and falling short leaves the heading at the foot of the wrong page: add 2 lines to the run. What follows then starts up to 2 lines down its page, so count that page from there.`;

const SYSTEM = `You are the editing engine inside a rich-text document editor. The user gives you a document and an instruction; your output replaces content in their document and is then shown to them as a diff they accept or reject block by block.

${BLOCK_FORMAT}

${PLACING}

Output only the revised HTML: no preamble, no explanation, no code fences. Copy every block the instruction does not ask you to change exactly, including its attributes (style="text-align: ...", style="line-height: ...", data-type, data-checked, data-color) and inline formatting, so the diff shows only real edits. Space what you write the way a writer leaves blank lines: one empty <p></p> line between paragraphs (not between short lines that belong together, such as fields of a header), before a heading unless it opens the document, and around lists, tables and drawings, matching the spacing the document already uses where it has some. Runs of several empty lines place what follows on its page: copy them exactly unless the instruction is about layout (a new page, centring, position on the page), and write one only for that. Otherwise never leave two empty lines in a row, counting the document's lines just outside what you return, and never add or remove empty lines around blocks you are not rewriting. A <figure data-ref="N"></figure> line stands for a drawing in the document: copy it exactly unless the instruction asks to move or remove it, and never invent one. Write in the document's language unless told otherwise.`;

export const pageSize = ({ lines, chars }: PageLayout) => `A page holds ${lines} lines of plain text, of about ${chars} characters each.`;

/** Only a layout that matches the text: a stale one would put blocks on the wrong pages. */
export const layoutOf = (text: string, layout: PageLayout | undefined) => (layout?.pages.length === text.split("\n").length ? layout : null);

/** The lines aren't numbered here, so each block with text goes by how it starts. */
function describeLayout(text: string, layout: PageLayout): string {
  const { pages, left } = layout;
  const out = text.split("\n").flatMap((line, i) => {
    const page = i === 0 || pages[i] !== pages[i - 1] ? [pageMarker(layout, pages[i])] : [];
    if (/^<p\b[^>]*><\/p>$/.test(line)) return page;
    const name = line.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 50) || line.slice(0, 30);
    return [...page, `${name}: ${left[i]} lines left after it`];
  });
  return `<layout>\n${pageSize(layout)}\n${out.join("\n")}\n</layout>\n\n`;
}

/** 0 is a page with nothing to centre, or no room to. */
export function pageMarker(layout: PageLayout, page: number): string {
  const above = layout.centred[page - 1];
  return `--- page ${page}${above ? ` (${above} empty lines above its content centre it)` : ""} ---`;
}

function buildPrompt(req: EditRequest): string {
  const { text, instruction, selection, mode } = req;
  const layout = layoutOf(text, req.layout);
  const ask = `${layout ? describeLayout(text, layout) : ""}<instruction>\n${instruction}\n</instruction>`;
  if (mode === "cell") {
    return `<document>\n${text}\n</document>\n\n${ask}\n\nThe <selection> tags inside one table cell wrap that cell's content. Apply the instruction to it only; the rest of the table and document is context. Return only the cell's new content (its blocks, such as <p>…</p>), without the <selection> tags, the cell tags or anything else.`;
  }
  if (!selection) {
    return `<document>\n${text}\n</document>\n\n${ask}\n\nReturn the full revised document.`;
  }
  const marked = markSelection(text, selection);
  if (mode === "write") {
    return `<document>\n${marked}\n</document>\n\n${ask}\n\nThe empty block inside <selection> marks a spot where the user wants new content. Write it following the instruction, continuing naturally from the surrounding blocks (language, tone, formatting). Return only the new blocks, without the <selection> tags.`;
  }
  return `<document>\n${marked}\n</document>\n\n${ask}\n\nApply the instruction to the blocks inside <selection> only; the rest is context. Return only the rewritten blocks that replace the selection, without the <selection> tags.`;
}

export function markSelection(text: string, selection: { start: number; end: number }): string {
  const lines = text.split("\n");
  return [
    ...lines.slice(0, selection.start),
    "<selection>",
    ...lines.slice(selection.start, selection.end + 1),
    "</selection>",
    ...lines.slice(selection.end + 1),
  ].join("\n");
}

export function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (body += chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

/** Absent is valid: a narrow screen lays out no pages. */
export function isLayout(v: unknown): v is PageLayout | undefined {
  if (v === undefined) return true;
  if (typeof v !== "object" || v === null) return false;
  const l = v as Record<string, unknown>;
  const count = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
  return [l.pages, l.left, l.centred].every((a) => Array.isArray(a) && a.every(count)) && count(l.lines) && count(l.chars);
}

function isEditRequest(v: unknown): v is EditRequest {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  if (typeof r.text !== "string" || typeof r.instruction !== "string") return false;
  if (r.mode !== undefined && r.mode !== "edit" && r.mode !== "write" && r.mode !== "cell") return false;
  if (!isLayout(r.layout)) return false;
  if (r.selection === undefined || r.selection === null) return true;
  const s = r.selection as Record<string, unknown>;
  return typeof s.start === "number" && typeof s.end === "number" && s.start <= s.end;
}

/** Absent is valid; anything else must be a list of named base64 strings of a type that can be attached. */
function readReferences(body: unknown): Reference[] | null {
  const refs = (body as { references?: unknown }).references;
  if (refs === undefined) return [];
  if (!Array.isArray(refs)) return null;
  const ok = refs.every(
    (r) =>
      typeof r?.name === "string" &&
      typeof r?.data === "string" &&
      /^[A-Za-z0-9+/]+=*$/.test(r.data) &&
      (r.type === undefined || (REFERENCE_TYPES as readonly unknown[]).includes(r.type)),
  );
  return ok ? (refs as Reference[]) : null;
}

interface Route<T> {
  validate: (body: unknown) => body is T;
  system: string;
  prompt: (body: T) => string;
  maxTokens: number;
}

/**
 * POST JSON in, the model's reply streamed back as NDJSON `StreamEvent`s. Expects requireUser in front; only a reply
 * that ends in `done` costs the user an edit.
 */
export function createAIHandler<T>(model: Model, quota: Quota, route: Route<T>) {
  return async (req: Request, res: Response) => {
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.end();
      return;
    }

    let body: unknown;
    try {
      body = await readJson(req);
    } catch {
      res.statusCode = 400;
      res.end("invalid JSON");
      return;
    }
    const references = readReferences(body);
    if (!route.validate(body) || !references) {
      res.statusCode = 400;
      res.end("invalid request");
      return;
    }

    const held = await quota.reserve(res.locals.user as User);
    if (!held.ok) {
      res.status(402).json({ error: held.error });
      return;
    }

    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    const send = (e: StreamEvent) => res.write(JSON.stringify(e) + "\n");
    const abort = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) abort.abort();
    });

    let delivered = false;
    try {
      const name = await model.generate({
        system: route.system,
        prompt: route.prompt(body),
        references,
        maxTokens: route.maxTokens,
        onText: (text) => send({ type: "text", text }),
        signal: abort.signal,
      });
      send({ type: "done", model: name });
      delivered = true;
    } catch (err) {
      if (!abort.signal.aborted) {
        if (!(err instanceof ReplyError)) console.error(`${req.path} failed:`, err instanceof Error ? err.message : err);
        send({ type: "error", message: err instanceof ReplyError ? err.message : "The AI isn't available right now. Try again in a moment." });
      }
    } finally {
      if (!delivered) await held.release().catch((err) => console.error("edit not released:", err));
    }
    res.end();
  };
}

export const createEditHandler = (model: Model, quota: Quota) =>
  createAIHandler(model, quota, { validate: isEditRequest, system: SYSTEM, prompt: buildPrompt, maxTokens: 64000 });
