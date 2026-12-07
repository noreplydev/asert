import type { ChatRequest, EditRequest, FigureRequest, StreamEvent } from "./protocol";

export const streamEdit = (req: EditRequest, onText: (full: string) => void, signal: AbortSignal) =>
  stream("/api/edit", req, onText, signal);

export const streamFigure = (req: FigureRequest, onText: (full: string) => void, signal: AbortSignal) =>
  stream("/api/figure", req, onText, signal);

export const streamChat = (req: ChatRequest, onText: (full: string) => void, signal: AbortSignal) =>
  stream("/api/chat", req, onText, signal);

async function stream(path: string, req: unknown, onText: (full: string) => void, signal: AbortSignal): Promise<string> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    signal,
  });
  // Logged out or out of edits: the backend's message is written for the person, not the developer.
  if (res.status === 401 || res.status === 402) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}: ${await res.text()}`);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let full = "";

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line) as StreamEvent;
      if (event.type === "text") {
        full += event.text;
        onText(full);
      } else if (event.type === "error") {
        throw new Error(event.message);
      } else {
        return full;
      }
    }
  }
  throw new Error("The connection closed before the response finished.");
}
