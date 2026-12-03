import type { IncomingMessage, ServerResponse } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import type { EditRequest, Reference, StreamEvent } from "../src/lib/protocol.ts";

const MODEL = "claude-opus-5-5";

const SYSTEM = `You are the editing engine inside a rich-text document editor. The user gives you a document and an instruction; your output replaces content in their document and is then shown to them as a diff they accept or reject block by block.

The document is HTML with exactly one top-level block element per line: <p>, <h1>-<h3>, <ul>, <ol>, <ul data-type="taskList">, <blockquote>, <pre><code>, <hr>, <table>. Tables are written as <table><tbody><tr><th><p>…</p></th>…</tr><tr><td><p>…</p></td>…</tr></tbody></table>: a first row of <th> header cells when the columns have names, every row with the same number of cells, each cell's content inside <p>, the whole table on one line. A cell may carry style="background-color: …"; the <table> may carry style with --table-bg, --table-border (colour) and --table-border-width. Use a table when the instruction asks for one or the content is a comparison or a set of items sharing the same fields. Inline formatting uses <strong>, <em>, <u>, <s>, <code>, <a href>, <mark>, and <span style> for color, font family and font size (pt). Write your output in the same format: one top-level block per line, never split a block across lines, no other tags.

Output only the revised HTML: no preamble, no explanation, no code fences. Copy every block the instruction does not ask you to change exactly, including its attributes (style="text-align: ...", data-type, data-checked, data-color) and inline formatting, so the diff shows only real edits. Never add empty blocks such as <p></p> for spacing; every block you write must have content (empty blocks already in the document are copied as they are). A <figure data-ref="N"></figure> line stands for a drawing in the document: copy it exactly unless the instruction asks to move or remove it, and never invent one. Write in the document's language unless told otherwise.`;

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

/** Absent is valid; anything else must be a list of named base64 strings. */
function readReferences(body: unknown): Reference[] | null {
  const refs = (body as { references?: unknown }).references;
  if (refs === undefined) return [];
  if (!Array.isArray(refs)) return null;
  const ok = refs.every((r) => typeof r?.name === "string" && typeof r?.data === "string" && /^[A-Za-z0-9+/]+=*$/.test(r.data));
  return ok ? (refs as Reference[]) : null;
}

const REFERENCE_NOTE =
  "The attached PDFs are reference material the user gave with this instruction. Draw facts, data, wording or style from them as the instruction asks; the document's format rules still apply, so never copy their layout or page furniture, and never mention them unless asked.";

/** References go before the prompt, the last one cached: asking again with the same PDFs reuses them. */
function userContent(prompt: string, refs: Reference[]): string | Anthropic.Beta.BetaContentBlockParam[] {
  if (!refs.length) return prompt;
  return [
    ...refs.map(
      (r, i): Anthropic.Beta.BetaRequestDocumentBlock => ({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: r.data },
        title: r.name,
        ...(i === refs.length - 1 && { cache_control: { type: "ephemeral" } }),
      }),
    ),
    { type: "text", text: `${REFERENCE_NOTE}\n\n${prompt}` },
  ];
}

function describeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "API key inválida. Revisa ANTHROPIC_API_KEY en .env.local.";
  if (err instanceof Anthropic.PermissionDeniedError) return "La API key no tiene permiso para este modelo.";
  if (err instanceof Anthropic.RateLimitError) return "Rate limit alcanzado. Prueba en unos segundos.";
  if (err instanceof Anthropic.APIError) return `Error de la API (${err.status ?? "red"}): ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}

interface Route<T> {
  validate: (body: unknown) => body is T;
  system: string;
  prompt: (body: T) => string;
  maxTokens: number;
}

/** POST JSON in, Claude's reply streamed back as NDJSON `StreamEvent`s. */
export function createClaudeHandler<T>(apiKey: string | undefined, route: Route<T>) {
  let client: Anthropic | undefined;

  return async (req: IncomingMessage, res: ServerResponse) => {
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

    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    const send = (e: StreamEvent) => res.write(JSON.stringify(e) + "\n");
    const fail = (err: unknown) =>
      send({
        type: "error",
        message: apiKey ? describeError(err) : `Falta ANTHROPIC_API_KEY en .env.local. (${describeError(err)})`,
      });

    try {
      // Lazy so the dev server boots without a key; without one the SDK falls back to env / `ant auth` profile.
      client ??= new Anthropic(apiKey ? { apiKey } : {});
    } catch (err) {
      fail(err);
      res.end();
      return;
    }

    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: route.maxTokens,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: route.system,
      messages: [{ role: "user", content: userContent(route.prompt(body), references) }],
    });

    res.on("close", () => {
      if (!res.writableEnded) stream.abort();
    });

    stream.on("text", (delta) => send({ type: "text", text: delta }));

    try {
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") {
        send({ type: "error", message: "La IA rechazó la petición." });
      } else if (final.stop_reason === "max_tokens") {
        send({ type: "error", message: "La respuesta se cortó por longitud." });
      } else {
        send({ type: "done", model: final.model });
      }
    } catch (err) {
      if (err instanceof Anthropic.APIUserAbortError) return;
      fail(err);
    }
    res.end();
  };
}

export const createEditHandler = (apiKey: string | undefined) =>
  createClaudeHandler(apiKey, { validate: isEditRequest, system: SYSTEM, prompt: buildPrompt, maxTokens: 64000 });
