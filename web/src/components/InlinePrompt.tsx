import { ArrowUp, TextSelect, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Reference } from "../lib/protocol";
import { AttachButton, AttachmentRow, DIM, pasteFiles, useAttachments, useFileDrop } from "./attachments";

export interface Quick {
  label: string;
  instruction: string;
}

const EDIT_QUICK: Quick[] = [
  { label: "Fix", instruction: "Fix spelling and grammar" },
  { label: "Shorten", instruction: "Make it more concise" },
  { label: "Professional", instruction: "Use a more professional tone" },
  { label: "Spanish", instruction: "Translate into Spanish" },
  { label: "Table", instruction: "Turn this into a table" },
];

const MAX_HEIGHT = 140;

// Dark, so it reads as the AI's own surface over the page. The tint says what it will do: amber rewrites
// what's there, blue writes something new, violet draws; --p-ink is the tint lifted for text on the dark.
const TINT = {
  edit: "[--p-accent:#f59100] [--p-border:rgba(245,145,0,0.5)] [--p-ink:#ffb35c] [--p-soft:rgba(245,145,0,0.18)]",
  write: "[--p-accent:var(--blue)] [--p-border:rgba(0,86,255,0.6)] [--p-ink:#8fb0ff] [--p-soft:rgba(0,86,255,0.24)]",
  figure: "[--p-accent:#7a45f0] [--p-border:rgba(122,69,240,0.6)] [--p-ink:#b99bff] [--p-soft:rgba(122,69,240,0.24)]",
};

/** Also drawn by the landing's live demo. `prompt` stays for the print sheet. */
export const PROMPT = {
  root: (mode: keyof typeof TINT, targeted: boolean, dropping = false) =>
    `prompt absolute right-[calc(var(--m-right)-16px)] left-[calc(var(--m-left)-16px)] z-15 flex animate-[prompt-in_0.16s_cubic-bezier(0.2,0.7,0.2,1)] flex-col rounded-[18px] border bg-[#141414] max-[900px]:right-2 max-[900px]:left-2 ${TINT[mode]} ${
      dropping
        ? "border-(--p-accent) shadow-[0_0_0_3px_var(--p-soft),0_18px_44px_rgba(0,0,0,0.28)]"
        : `${targeted ? "border-(--p-border)" : "border-[#2a2a2a]"} shadow-[0_1px_2px_rgba(0,0,0,0.12),0_18px_44px_rgba(0,0,0,0.28)]`
    }`,
  input: "flex items-start gap-2.5 pt-[13px] pr-2.5 pb-1 pl-4",
  textarea:
    "min-w-0 flex-1 resize-none border-none bg-transparent p-0 font-sans text-[15px] leading-[22px] tracking-[-0.01em] text-[#f2f2f2] caret-(--p-ink) outline-none placeholder:text-[#8a8a8a]",
  foot: "flex items-center gap-1.5 pt-1.5 pr-2 pb-2 pl-3",
  scope: (targeted: boolean) =>
    `inline-flex items-center gap-[5px] rounded-full px-[9px] py-1 font-mono text-[9px] tracking-[0.14em] whitespace-nowrap uppercase ${targeted ? "bg-(--p-soft) text-(--p-ink)" : "bg-[rgba(255,255,255,0.08)] text-[#8a8a8a]"}`,
  spacer: "flex-1",
  send: "grid size-[30px] shrink-0 place-items-center rounded-full border-none bg-[#f2f2f2] text-[#141414] transition-colors duration-150 not-disabled:hover:bg-(--p-accent) not-disabled:hover:text-white disabled:bg-[rgba(255,255,255,0.08)] disabled:text-[#8a8a8a]",
};

interface Props {
  /** Offset from the top of the page, just under the selection or cursor. */
  top: number;
  scope: string;
  targeted: boolean;
  placeholder?: string;
  quick?: Quick[];
  /** "write" generates new text, "figure" draws the selection; "edit" rewrites existing text. */
  mode?: "edit" | "write" | "figure";
  onSubmit: (instruction: string, references: Reference[]) => void;
  onClose: () => void;
}

/** Ask-Claude field that opens inside the sheet, under the text it will change. */
export function InlinePrompt({ top, scope, targeted, placeholder, quick = EDIT_QUICK, mode = "edit", onSubmit, onClose }: Props) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const { refs, reading, note, attach, remove } = useAttachments(0, () => ref.current?.focus());
  const { dragging, handlers: drop } = useFileDrop((files) => void attach(files));
  const box = useRef<HTMLFormElement>(null);

  useEffect(() => ref.current?.focus(), []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [onClose]);

  const submit = (text: string) => {
    const instruction = text.trim();
    if (instruction && !reading) onSubmit(instruction, refs.map(({ size: _, ...ref }) => ref));
  };

  return (
    <form
      ref={box}
      className={PROMPT.root(mode, !!targeted, dragging)}
      style={{ top }}
      onSubmit={(e) => {
        e.preventDefault();
        submit(value);
      }}
      {...drop}
    >
      <div className={PROMPT.input}>
        <textarea
          className={PROMPT.textarea}
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onPaste={(e) => pasteFiles(e, (files) => void attach(files))}
          placeholder={
            placeholder ?? (targeted ? "What should change in the selection?" : "Ask for a change to the document…")
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit(value);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        />
        <button
          type="button"
          className={`grid size-6 place-items-center rounded-full border-none bg-transparent ${DIM}`}
          onClick={onClose} title="Close (Esc)">
          <X size={14} />
        </button>
      </div>
      <AttachmentRow refs={refs} reading={reading} note={note} onRemove={remove} />
      <div className={PROMPT.foot}>
        <span className={PROMPT.scope(!!targeted)}>
          {targeted && <TextSelect size={12} strokeWidth={1.75} />}
          {scope}
        </span>
        {!value && quick.length > 0 && (
          <div className="flex gap-1 overflow-hidden max-[900px]:hidden">
            {quick.map((q) => (
              <button
                key={q.label}
                type="button"
                className={`rounded-full border-none bg-transparent px-2 py-1 font-mono text-[9px] tracking-[0.14em] whitespace-nowrap uppercase ${DIM}`}
                title={q.instruction}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => submit(q.instruction)}
              >
                {q.label}
              </button>
            ))}
          </div>
        )}
        <span className={PROMPT.spacer} />
        <AttachButton onFiles={(files) => void attach(files)} />
        <button type="submit" className={PROMPT.send} disabled={!value.trim() || reading > 0} title="Send (↵)">
          <ArrowUp size={16} strokeWidth={2} />
        </button>
      </div>
    </form>
  );
}
