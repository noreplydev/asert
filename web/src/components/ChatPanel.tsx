import { ArrowUp, Check, FileText } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Reference } from "../lib/protocol";
import { AttachButton, AttachmentRow, pasteFiles, useAttachments, useFileDrop } from "./attachments";
import { PROMPT } from "./InlinePrompt";

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  /** Names of the files sent with this message. */
  files?: string[];
  /** The reply is still streaming; `editing` once it has started writing changes to the document. */
  pending?: boolean;
  editing?: boolean;
  /** Suggestions this reply left in the document, and the request that placed them. */
  changes?: number;
  requestId?: number;
  failed?: boolean;
  /** Said under the reply when its changes didn't reach the document. */
  note?: { text: string; error: boolean };
}

const STARTERS = ["Summarize the document", "What is missing?", "Fix the spelling throughout"];

const MAX_HEIGHT = 160;

const KBD =
  "grid h-5 place-items-center rounded-[5px] border border-b-2 border-white/20 bg-white/8 px-1 font-mono text-[10px] leading-none tracking-[0.04em] text-white/75";

interface Props {
  open: boolean;
  turns: ChatTurn[];
  /** What the next message is about: the selection's size, or the whole document. */
  scope: string;
  targeted: boolean;
  busy: boolean;
  /** Bytes of the files already in the conversation: new ones share the same cap. */
  usedBytes: number;
  onSend: (text: string, references: Reference[]) => void;
  /** Suggestions still waiting for review, by the request that placed them. */
  pending: ReadonlyMap<number, number>;
  onShowChanges: (requestId: number) => void;
  onOpen: () => void;
  onClose: () => void;
}

export function ChatPanel({ open, turns, scope, targeted, busy, usedBytes, pending, onSend, onShowChanges, onOpen, onClose }: Props) {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const files = useAttachments(usedBytes, () => input.current?.focus());
  const { dragging, handlers: drop } = useFileDrop((dropped) => void files.attach(dropped));

  // preventScroll: mid-slide the field is still partly clipped, and focusing it would scroll the dock.
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const last = turns.at(-1);
  useLayoutEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [turns.length, last?.text, last?.editing]);

  const send = (message = text) => {
    if (!message.trim() || busy || files.reading) return;
    onSend(message.trim(), files.refs.map(({ size: _, ...ref }) => ref));
    setText("");
    files.clear();
  };

  return (
    // Stays mounted while closed. The dock's width makes room for it; the panel hangs from the dock's right edge at its
    // own width, so it scales in whole instead of being uncovered column by column. Closing, the panel is gone before
    // the sheet starts moving back.
    <div
      className={`chat-panel relative z-1 shrink-0 transition-[width] duration-260 ease-[cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:transition-none ${open ? "w-[452px] max-[900px]:w-[332px]" : "w-0 delay-140"}`}
    >
      {/* The brand block; hovered, a chip above it spells out the shortcut it stands for. Only its return waits for the
          panel to leave, so the hover answers at once. */}
      <button
        className={`group absolute right-4 bottom-4 grid size-8 cursor-pointer place-items-center rounded-full border-none bg-ink p-0 shadow-[0_6px_18px_rgba(0,0,0,0.14)] transition-[opacity,scale] duration-200 ease-[cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:transition-none ${open ? "pointer-events-none scale-95 opacity-0" : "delay-260"}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onOpen}
        tabIndex={open ? -1 : 0}
        aria-hidden={open}
        aria-label="Chat with the document (Esc Esc)"
      >
        <span className="h-3 w-[7px] bg-brand" aria-hidden="true" />
        <span
          className="pointer-events-none invisible absolute right-0 bottom-[calc(100%+8px)] flex translate-y-1 items-center gap-1.5 rounded-[10px] bg-ink py-1.5 pr-2.5 pl-2.5 font-sans text-[12.5px] whitespace-nowrap text-white/75 opacity-0 shadow-[0_6px_18px_rgba(0,0,0,0.14)] transition-[opacity,translate,visibility] duration-150 ease-[cubic-bezier(0.2,0.7,0.2,1)] group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:visible group-focus-visible:translate-y-0 group-focus-visible:opacity-100 motion-reduce:transition-none"
          aria-hidden="true"
        >
          Press
          <kbd className={`${KBD} motion-safe:group-hover:animate-key-tap motion-safe:group-hover:[animation-delay:350ms]`}>esc</kbd>
          twice
        </span>
      </button>
      <aside
        inert={!open}
        className={`absolute inset-y-0 right-8 flex w-[420px] origin-bottom flex-col transition-[opacity,scale] ease-[cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:transition-none max-[900px]:w-[300px] ${open ? "scale-100 opacity-100 duration-260" : "pointer-events-none scale-95 opacity-0 duration-140"}`}
        aria-label="Chat with the document"
        {...drop}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          // Not to the window, where it would count as the first half of a double Esc.
          e.stopPropagation();
          onClose();
        }}
      >

        {/* No scrollbar, and text fades out at both edges instead of being cut by the bar above or the field below. */}
        <div
          ref={log}
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-6 [mask-image:linear-gradient(to_bottom,transparent,black_24px,black_calc(100%-24px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-live="polite"
        >
          {turns.length === 0 ? (
            <div className="mt-auto flex flex-col items-start gap-2">
              <p className="m-0 mb-1 text-[13.5px] leading-[20px] text-muted">
                Ask about the document or request changes across it. Changes arrive as suggestions you accept or reject.
              </p>
              {STARTERS.map((s) => (
                <button
                  key={s}
                  className="rounded-full border border-line bg-transparent px-3 py-1 text-[12.5px] text-text hover:bg-hover hover:text-ink disabled:opacity-50"
                  onClick={() => send(s)}
                  disabled={busy}
                >
                  {s}
                </button>
              ))}
            </div>
          ) : (
            turns.map((t, i) =>
              t.role === "user" ? (
                <div key={i} className="flex max-w-[85%] flex-col items-end gap-1.5 self-end">
                  {t.files?.map((name) => (
                    <span key={name} className="inline-flex max-w-full items-center gap-1.5 rounded-[9px] border border-line px-2 py-1 text-[12px] text-muted">
                      <FileText size={12} strokeWidth={1.75} className="shrink-0" />
                      <span className="truncate">{name}</span>
                    </span>
                  ))}
                  <p className="m-0 rounded-[14px] bg-[#0056ff] px-3 py-2 text-[13.5px] leading-[20px] whitespace-pre-wrap text-white">{t.text}</p>
                </div>
              ) : (
                <div key={i} className="flex flex-col items-start gap-2">
                  {t.text && (
                    <p className={`m-0 text-[13.5px] leading-[21px] whitespace-pre-wrap ${t.failed ? "text-[#c8261a]" : "text-text"}`}>{t.text}</p>
                  )}
                  {t.note && <p className={`m-0 text-[12.5px] leading-[19px] ${t.note.error ? "text-[#c8261a]" : "text-muted"}`}>{t.note.text}</p>}
                  {t.pending && (
                    <span className="animate-pulse font-mono text-[10px] tracking-[0.14em] text-muted uppercase">
                      {t.editing ? "Preparing changes" : "Thinking"}
                    </span>
                  )}
                  {!!t.changes && t.requestId !== undefined && <ChangesChip left={pending.get(t.requestId) ?? 0} onShow={() => onShowChanges(t.requestId!)} />}
                </div>
              ),
            )
          )}
        </div>

        <form
          className={`m-3 mt-0 flex shrink-0 flex-col rounded-[16px] border bg-[#141414] transition-[border-color,box-shadow] duration-150 [--p-accent:var(--blue)] [--p-ink:#8fb0ff] [--p-soft:rgba(0,86,255,0.24)] ${dragging ? "border-(--p-accent) shadow-[0_0_0_3px_var(--p-soft)]" : "border-[#2a2a2a]"}`}
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <div className={PROMPT.input}>
            <textarea
              ref={input}
              className={PROMPT.textarea}
              rows={1}
              value={text}
              placeholder="Ask or request a change…"
              aria-label="Message to the AI"
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => pasteFiles(e, (pasted) => void files.attach(pasted))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
            />
          </div>
          <AttachmentRow refs={files.refs} reading={files.reading} note={files.note} onRemove={files.remove} />
          <div className={PROMPT.foot}>
            <span className={PROMPT.scope(targeted)}>{scope}</span>
            <span className={PROMPT.spacer} />
            <AttachButton onFiles={(picked) => void files.attach(picked)} />
            <button className={PROMPT.send} type="submit" disabled={!text.trim() || busy || files.reading > 0} aria-label="Send">
              <ArrowUp size={16} strokeWidth={2} />
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

/** What a reply left in the document: a way to it while any change waits for review, then just that it was reviewed. */
function ChangesChip({ left, onShow }: { left: number; onShow: () => void }) {
  if (!left) {
    return (
      <span className="inline-flex h-[26px] items-center gap-1.5 rounded-full border border-line py-0 pr-2.5 pl-1 text-[12.5px] whitespace-nowrap text-muted">
        <span className="inline-grid size-[18px] place-items-center rounded-full bg-hover text-muted">
          <Check size={11} strokeWidth={2.5} />
        </span>
        Reviewed
      </span>
    );
  }
  return (
    <button
      className="inline-flex h-[26px] cursor-pointer items-center gap-1.5 rounded-full border-0 bg-ink py-0 pr-2.5 pl-1 text-[12.5px] whitespace-nowrap text-white shadow-[0_6px_18px_rgba(0,0,0,0.14)] hover:bg-[#2a2a2a]"
      onClick={onShow}
    >
      <span className="inline-grid size-[18px] place-items-center rounded-full bg-blue text-[11.5px] leading-none font-bold">{left}</span>
      {left === 1 ? "Change to review" : "Changes to review"}
    </button>
  );
}
