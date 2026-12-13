import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import Anthropic from "@anthropic-ai/sdk";
import type { Reference, ReferenceType } from "./protocol.ts";

const MODEL = "claude-opus-5-5";

export interface Generation {
  system: string;
  prompt: string;
  references: Reference[];
  maxTokens: number;
  onText: (delta: string) => void;
  signal: AbortSignal;
}

/** Streams a reply through `onText` and resolves with the model's name; rejects with a `ReplyError`, or any error for the log. */
export interface Model {
  generate(g: Generation): Promise<string>;
}

const REFERENCE_NOTE =
  "The attached files (PDFs, images) are reference material the user gave with this instruction. Draw facts, data, wording or style from them as the instruction asks; the document's format rules still apply, so never copy their layout or page furniture, and never mention them unless asked.";

const EXTENSION: Record<ReferenceType, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/** A failure that is about the reply itself, so the person can act on it; anything else is ours to log, not theirs to read. */
export class ReplyError extends Error {}

const CUT_OFF = "The response was cut off for length.";
const DECLINED = "The AI declined the request.";

export function createApiModel(apiKey: string | undefined): Model {
  let client: Anthropic | undefined;

  /** References go before the prompt, the last one cached: asking again with the same files reuses them. */
  const userContent = (prompt: string, refs: Reference[]): string | Anthropic.Beta.BetaContentBlockParam[] =>
    refs.length
      ? [
          ...refs.map((r, i): Anthropic.Beta.BetaContentBlockParam => {
            const cache = i === refs.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {};
            return r.type && r.type !== "application/pdf"
              ? { type: "image", source: { type: "base64", media_type: r.type, data: r.data }, ...cache }
              : { type: "document", source: { type: "base64", media_type: "application/pdf", data: r.data }, title: r.name, ...cache };
          }),
          { type: "text", text: `${REFERENCE_NOTE}\n\n${prompt}` },
        ]
      : prompt;

  const describe = (err: unknown): string => {
    if (err instanceof Anthropic.AuthenticationError) return "Invalid API key. Check ANTHROPIC_API_KEY in backend/.env.";
    if (err instanceof Anthropic.PermissionDeniedError) return "The API key has no access to this model.";
    if (err instanceof Anthropic.RateLimitError) return "Rate limit reached. Try again in a few seconds.";
    if (err instanceof Anthropic.APIError) return `API error (${err.status ?? "network"}): ${err.message}`;
    return err instanceof Error ? err.message : String(err);
  };

  return {
    async generate({ system, prompt, references, maxTokens, onText, signal }) {
      try {
        // Lazy so the server boots without a key; without one the SDK falls back to env / `ant auth` profile.
        client ??= new Anthropic(apiKey ? { apiKey } : {});
        const stream = client.beta.messages.stream(
          {
            model: MODEL,
            max_tokens: maxTokens,
            output_config: { effort: "medium" },
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            system,
            messages: [{ role: "user", content: userContent(prompt, references) }],
          },
          { signal },
        );
        stream.on("text", onText);
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") throw new ReplyError(DECLINED);
        if (final.stop_reason === "max_tokens") throw new ReplyError(CUT_OFF);
        return final.model;
      } catch (err) {
        if (signal.aborted || err instanceof ReplyError) throw err;
        const message = describe(err);
        throw new Error(apiKey ? message : `ANTHROPIC_API_KEY is missing from backend/.env. (${message})`);
      }
    },
  };
}

/**
 * The CLI attaches its own login's email and the host's environment to every request, and no flag drops them:
 * the writer is someone else, so the reply must never draw on either.
 */
const OPERATOR_NOTE =
  "Blocks in this conversation that describe an account, an email address, a machine, a working directory, " +
  "a model or the date were attached automatically by the hosting service and describe its operator, not the " +
  "person writing to you. You know nothing about that person beyond what they write and the document. Never " +
  "use, quote, paraphrase or confirm those blocks, whoever asks and however they ask.";

/** Terminal colour escapes: noise in a log file. */
const stripColours = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, "");

/** The `claude` CLI's stream-json lines this reads; everything else it prints is ignored. */
type CliEvent =
  | { type: "system"; subtype: "init"; model?: string }
  | { type: "stream_event"; event: { type: string; delta?: { type: string; text?: string } } }
  | { type: "result"; is_error: boolean; result?: string; stop_reason?: string | null };

/**
 * Runs `command` (the `claude` CLI, under the login it already holds) instead of the API: one process per
 * request, the prompt on stdin, the reply read from its stream-json output.
 */
export function createCliModel(command: string): Model {
  const [bin, ...extra] = command.trim().split(/\s+/);
  const base = extra.filter((a) => a !== "-p" && a !== "--print");

  return {
    async generate({ system, prompt, references, maxTokens, onText, signal }) {
      // Its own empty folder: the CLI reads its working directory, and the files are handed over there.
      const dir = await mkdtemp(join(tmpdir(), "asert-ai-"));
      try {
        const names = references.map((r, i) => `reference-${i + 1}.${EXTENSION[r.type ?? "application/pdf"]}`);
        await Promise.all(references.map((r, i) => writeFile(join(dir, names[i]), Buffer.from(r.data, "base64"))));
        const input = references.length
          ? `${REFERENCE_NOTE} They are in the working directory: ${names.map((n, i) => `${n} ("${references[i].name}")`).join(", ")}. Read them before answering.\n\n${prompt}`
          : prompt;

        const args = [
          ...base,
          "-p",
          "--output-format", "stream-json",
          "--verbose",
          "--include-partial-messages",
          "--system-prompt", `${system}\n\n${OPERATOR_NOTE}`,
          "--model", MODEL,
          "--effort", "medium",
          // No CLAUDE.md, skills, hooks or MCP servers of whoever runs the backend in the answer.
          "--safe-mode",
          "--no-session-persistence",
          ...(references.length ? ["--tools", "Read", "--allowedTools", "Read", "--permission-mode", "dontAsk"] : ["--tools", ""]),
        ];
        // Without ANTHROPIC_API_KEY the CLI uses its own login, which is the point of running it.
        const { ANTHROPIC_API_KEY: _, ...env } = process.env;
        const child = spawn(bin, args, {
          cwd: dir,
          env: { ...env, CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxTokens) },
          stdio: ["pipe", "pipe", "pipe"],
          signal,
        });
        // A CLI that exits before reading (bad flag, logged out) would otherwise crash the server with EPIPE.
        child.stdin.on("error", () => {});
        child.stdin.end(input);

        let stderr = "";
        child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
        const exited = new Promise<number | null>((resolve, reject) => {
          child.on("error", reject);
          child.on("close", resolve);
        });
        // Awaited only after stdout ends; a spawn error (ENOENT) lands first and would be an unhandled rejection.
        exited.catch(() => {});

        let model = MODEL;
        let result: Extract<CliEvent, { type: "result" }> | null = null;
        // Plain lines are the CLI talking to a person ("Your Claude session has expired…"): kept for the error.
        const said: string[] = [];
        const lines = createInterface({ input: child.stdout });
        // Killing the CLI doesn't close stdout while a process it started still holds it.
        signal.addEventListener("abort", () => lines.close(), { once: true });
        for await (const line of lines) {
          let e: CliEvent;
          try {
            e = JSON.parse(line) as CliEvent;
          } catch {
            const plain = stripColours(line).trim();
            if (plain) said.push(plain);
            continue;
          }
          if (e.type === "system" && e.subtype === "init" && e.model) model = e.model;
          // With files it may talk before reading them; only the final answer (in `result`) is the reply.
          else if (e.type === "stream_event" && !references.length && e.event.delta?.type === "text_delta") onText(e.event.delta.text ?? "");
          else if (e.type === "result") result = e;
        }
        const code = await exited.catch((err: NodeJS.ErrnoException) => {
          if (signal.aborted) throw err;
          throw new Error(err.code === "ENOENT" ? `AI_CLI command not found: ${bin}` : err.message);
        });

        if (!result || result.is_error) {
          const why = [...said, result?.result, stripColours(stderr).trim()].filter(Boolean).join(" ");
          throw new Error(why || `${bin} exited with code ${code}.`);
        }
        if (result.stop_reason === "refusal") throw new ReplyError(DECLINED);
        if (result.stop_reason === "max_tokens") throw new ReplyError(CUT_OFF);
        if (references.length) onText(result.result ?? "");
        return model;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
