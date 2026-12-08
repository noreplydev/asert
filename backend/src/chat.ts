import { BLOCK_FORMAT, createAIHandler } from "./edit.ts";
import type { Model } from "./model.ts";
import type { ChatMessage, ChatRequest } from "./protocol.ts";
import type { Quota } from "./quota.ts";

const MAX_MESSAGES = 40;

const SYSTEM = `You are the assistant inside a document editor, in a chat panel beside the document the user has open. They talk to you about that document: they ask questions about it, ask you to explain, summarise or review it, and sometimes ask you to change it.

${BLOCK_FORMAT}

Each line of the document you are given starts with its index in square brackets, such as [12]; the index is not part of the block. Lines such as "--- page 2 ---" mark where each page starts as the document is laid out now: they have no index and are not blocks, so never write them; use them to tell which page a block is on.

How to answer:
- Reply in the user's language, in plain prose: short paragraphs, or a list with lines starting "- ". No markdown headings, bold, tables or HTML in the prose. Be brief; this is a narrow side panel.
- When you mention a part of the document, name it so the user can find it (the heading, or the start of the paragraph).
- Change the document only when the user asks for a change. A question, a request to explain, summarise, check or give an opinion gets prose and nothing else, even if you notice things worth fixing: mention them instead.
- If it is unclear whether they want the document changed, ask.
- Pages are A4 and fill on their own. To start something on a new page (a cover on its own page, each chapter on a fresh one, a blank page) write one page padding line before it. Vertical position on a page (centring a cover, moving content down) is done with page padding lines, as described above; never with plain empty paragraphs. You only see the HTML, not how the page looks: never tell the user something is already centred or placed; when they ask for it, write the change.

How to change the document: write one short sentence saying what you changed, then one edit block per contiguous run of blocks you replace:
<edit start="S" end="E">
…the new blocks, one per line…
</edit>
It replaces blocks S to E inclusive, by the indices you were given, with the lines inside. To add blocks without removing any, replace a neighbouring block and keep it unchanged among the new lines. To delete blocks, leave the edit empty. Edits never overlap and go in document order. Never repeat the new text in your prose: the user sees each change in the document and accepts or rejects it there. Inside an edit, copy what you are not asked to change exactly, attributes and inline formatting included; space new content with one empty <p></p> between paragraphs and around headings, lists and tables, as the document does. A <figure data-ref="N"></figure> line stands for a drawing: keep it as it is unless asked to move or remove it, and never invent one.`;

function isMessage(v: unknown): v is ChatMessage {
  const m = v as Record<string, unknown> | null;
  return !!m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string";
}

function isChatRequest(v: unknown): v is ChatRequest {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  if (typeof r.text !== "string" || !Array.isArray(r.messages)) return false;
  if (r.pages !== undefined && (!Array.isArray(r.pages) || !r.pages.every((p) => Number.isInteger(p) && p > 0))) return false;
  const msgs = r.messages;
  if (!msgs.length || msgs.length > MAX_MESSAGES || !msgs.every(isMessage) || msgs[msgs.length - 1].role !== "user") return false;
  if (r.selection === undefined || r.selection === null) return true;
  const s = r.selection as Record<string, unknown>;
  return typeof s.start === "number" && typeof s.end === "number" && s.start <= s.end;
}

function buildPrompt({ text, messages, selection, pages }: ChatRequest): string {
  const lines = text.split("\n");
  // Only for a layout that matches the text: a stale one would put blocks on the wrong pages.
  const paged = pages?.length === lines.length ? pages : null;
  const numbered = lines
    .flatMap((line, i) => {
      const marker = paged && (i === 0 || paged[i] !== paged[i - 1]) ? [`--- page ${paged[i]} ---`] : [];
      return [...marker, `[${i}] ${line}`];
    })
    .join("\n");
  const earlier = messages.slice(0, -1);
  const history = earlier.length
    ? `<conversation>\n${earlier.map((m) => `<${m.role}>\n${m.content}\n</${m.role}>`).join("\n")}\n</conversation>\n\nThe document below is as it is now; indices mentioned earlier in the conversation may no longer match it.\n\n`
    : "";
  const selected = selection ? `\n\nThe user has blocks ${selection.start} to ${selection.end} selected: "this", "here" and the like refer to them.` : "";
  return `${history}<document>\n${numbered}\n</document>${selected}\n\n<message>\n${messages.at(-1)!.content}\n</message>`;
}

export const createChatHandler = (model: Model, quota: Quota) =>
  createAIHandler(model, quota, { validate: isChatRequest, system: SYSTEM, prompt: buildPrompt, maxTokens: 32000 });
