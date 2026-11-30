import type { EditRequest, StreamEvent } from "./protocol";

export async function streamEdit(
  req: EditRequest,
  onText: (full: string) => void,
  signal: AbortSignal,
): Promise<string> {
  const res = await fetch("/api/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    signal,
  });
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
  throw new Error("La conexión se cerró antes de terminar.");
}
