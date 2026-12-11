import type { IncomingMessage } from "node:http";
import type { Request, Response } from "express";
import type { User } from "./db/storage.ts";
import { type Model, ReplyError } from "./model.ts";
import { type EditRequest, REFERENCE_TYPES, type Reference, type StreamEvent } from "./protocol.ts";
import type { Quota } from "./quota.ts";

export const BLOCK_FORMAT = `The document is HTML with exactly one top-level block element per line: <p>, <h1>-<h3>, <ul>, <ol>, <ul data-type="taskList">, <blockquote>, <pre><code>, <hr>, <table>. Empty <p data-page-fill=""></p> lines are page padding, not spacing: the run of them after a page's content is the blank rest of that page, one line per line of space left, and what follows starts on a new page; one is enough to start a new page and the editor sizes it. Empty <p data-page-fill="top"></p> lines are space above a page's content, pushing it down. To centre a page's content vertically, put a single data-page-fill="top" line just before it, in place of any top lines already there, and leave the padding after it alone: the editor grows that line until the content sits in the middle. To move content down or up, add or remove top lines. A block may carry data-page-bg="#rrggbb": the page it starts on has that background colour. To colour a page, put it on that page's first block (padding lines count) and on no other block of the page. A page's own margins go on that same block the same way: data-page-margins="20mm 15mm 20mm 15mm" (top, right, bottom, left, as in CSS); pages without it keep the document's. Lines carrying data-locked="N" are a locked page: read them like any other, their look included, but the editor keeps them as they are, so leave each one where it is, and put data-locked or data-page-locked on no line of your own. Tables are written as <table><tbody><tr><th><p>…</p></th>…</tr><tr><td><p>…</p></td>…</tr></tbody></table>: a first row of <th> header cells when the columns have names, each cell's content inside <p>, the whole table on one line. A merged cell carries colspan="N" or rowspan="N" and the cells it covers are left out, so every row spans the same number of columns, counting colspans and the rowspans reaching down from rows above; copy merges as they are unless asked to change them. Sized columns add a <colgroup> of <col style="width: N%"> (shares of the table, summing to 100) before <tbody>, a taller row carries style="height: Npx", and a table narrower than the text carries data-width="N" (percent of it); copy these unless asked to resize. A cell may carry style="background-color: …"; the <table> may carry style with --table-bg, --table-border (colour) and --table-border-width, data-outline="none" to drop its outer edge, and data-lines="horizontal", "vertical" or "none" to draw only those lines between cells. Use a table when the instruction asks for one or the content is a comparison or a set of items sharing the same fields. A <p> or heading may carry style="line-height: 1.2", a unitless line spacing for that block (paragraphs default to 1.7, headings to 1.15); lower it to set lines or stacked headings closer. On an <hr> it sets the space above and below the line the same way, 1.7 being the usual gap. Inline formatting uses <strong>, <em>, <u>, <s>, <code>, <a href>, <mark>, and <span style> for color, font family, font weight (100-900) and font size (pt). Any Google Fonts family works, written with a generic fallback: font-family: "Playfair Display", serif. Write your output in the same format: one top-level block per line, never split a block across lines, no other tags.`;

const SYSTEM = `You are the editing engine inside a rich-text document editor. The user gives you a document and an instruction; your output replaces content in their document and is then shown to them as a diff they accept or reject block by block.

${BLOCK_FORMAT}

Output only the revised HTML: no preamble, no explanation, no code fences. Copy every block the instruction does not ask you to change exactly, including its attributes (style="text-align: ...", style="line-height: ...", data-type, data-checked, data-color) and inline formatting, so the diff shows only real edits. Space what you write the way a writer leaves blank lines: one empty <p></p> line between paragraphs (not between short lines that belong together, such as fields of a header), before a heading unless it opens the document, and around lists, tables and drawings, matching the spacing the document already uses where it has some. Page padding lines are not empty lines: copy them exactly unless the instruction is about the page's layout (a new page, centring, position on the page). Never leave two empty lines in a row, counting the document's lines just outside what you return, and never add or remove empty lines around blocks you are not rewriting. A <figure data-ref="N"></figure> line stands for a drawing in the document: copy it exactly unless the instruction asks to move or remove it, and never invent one. Write in the document's language unless told otherwise.`;

function buildPrompt(req: EditRequest): string {
  const { text, instruction, selection, mode } = req;
  const ask = `<instruction>\n${instruction}\n</instruction>`;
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

function isEditRequest(v: unknown): v is EditRequest {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  if (typeof r.text !== "string" || typeof r.instruction !== "string") return false;
  if (r.mode !== undefined && r.mode !== "edit" && r.mode !== "write" && r.mode !== "cell") return false;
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
