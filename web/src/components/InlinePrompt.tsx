import { ArrowUp, FileText, Paperclip, TextSelect, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MAX_REFERENCE_BYTES, type Reference } from "../lib/protocol";

export interface Quick {
  label: string;
  instruction: string;
}

const EDIT_QUICK: Quick[] = [
  { label: "Corregir", instruction: "Corrige ortografía y gramática" },
  { label: "Acortar", instruction: "Hazlo más conciso" },
  { label: "Profesional", instruction: "Usa un tono más profesional" },
  { label: "Inglés", instruction: "Traduce al inglés" },
  { label: "Tabla", instruction: "Convierte esto en una tabla" },
];

const MAX_HEIGHT = 140;

// Dark, so it reads as the AI's own surface over the page. The tint says what it will do: amber rewrites
// what's there, blue writes something new, violet draws; --p-ink is the tint lifted for text on the dark.
const TINT = {
  edit: "[--p-accent:#f59100] [--p-border:rgba(245,145,0,0.5)] [--p-ink:#ffb35c] [--p-soft:rgba(245,145,0,0.18)]",
  write: "[--p-accent:var(--blue)] [--p-border:rgba(0,86,255,0.6)] [--p-ink:#8fb0ff] [--p-soft:rgba(0,86,255,0.24)]",
  figure: "[--p-accent:#7a45f0] [--p-border:rgba(122,69,240,0.6)] [--p-ink:#b99bff] [--p-soft:rgba(122,69,240,0.24)]",
};
const DIM = "text-[#8a8a8a] hover:bg-[rgba(255,255,255,0.08)] hover:text-[#f2f2f2]";

// The X inside a chip takes the tint too: the rule reaches every icon in it.
const REF =
  "inline-flex h-6 max-w-[220px] items-center gap-[5px] rounded-[7px] bg-[rgba(255,255,255,0.08)] pl-2 text-[12px] [&_svg]:shrink-0 [&_svg]:text-(--p-ink)";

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

interface Attached extends Reference {
  size: number;
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(",") + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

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
  const [refs, setRefs] = useState<Attached[]>([]);
  const [reading, setReading] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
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
    if (instruction && !reading) onSubmit(instruction, refs.map(({ name, data }) => ({ name, data })));
  };

  const attach = async (files: File[]) => {
    const pdfs = files.filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    let used = refs.reduce((n, r) => n + r.size, 0);
    const fits = pdfs.filter((f) => (used += f.size) <= MAX_REFERENCE_BYTES);
    setNote(
      pdfs.length < files.length
        ? "Solo se pueden adjuntar PDF."
        : fits.length < pdfs.length
          ? `Los PDF no pueden sumar más de ${MAX_REFERENCE_BYTES / 1024 / 1024} MB.`
          : null,
    );
    if (!fits.length) return;
    setReading((n) => n + 1);
    try {
      const read = await Promise.all(fits.map(async (f) => ({ name: f.name, size: f.size, data: await readBase64(f) })));
      setRefs((prev) => [...prev, ...read]);
    } catch {
      setNote("No se pudo leer el PDF.");
    } finally {
      setReading((n) => n - 1);
      ref.current?.focus();
    }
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
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        void attach(Array.from(e.dataTransfer.files));
      }}
    >
      <div className={PROMPT.input}>
        <textarea
          className={PROMPT.textarea}
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={
            placeholder ?? (targeted ? "¿Qué cambio quieres en la selección?" : "Pide un cambio en el documento…")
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
          onClick={onClose} title="Cerrar (Esc)">
          <X size={14} />
        </button>
      </div>
      {(refs.length > 0 || reading > 0 || note) && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1.5 pr-3 pb-0 pl-4">
          {refs.map((r, i) => (
            <span key={`${r.name}-${i}`} className={`${REF} pr-1 text-[#f2f2f2]`} title={r.name}>
              <FileText size={12} strokeWidth={1.75} />
              <span className="truncate">{r.name}</span>
              <button
                type="button"
                className={`grid size-[18px] shrink-0 place-items-center rounded-[5px] border-none bg-transparent ${DIM}`}
                title="Quitar"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setRefs((prev) => prev.filter((_, k) => k !== i))}
              >
                <X size={11} />
              </button>
            </span>
          ))}
          {reading > 0 && <span className={`${REF} pr-2 text-[#8a8a8a]`}>Leyendo…</span>}
          {note && <span className="text-[12px] text-(--p-ink)">{note}</span>}
        </div>
      )}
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
        <input
          ref={picker}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            void attach(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className={`grid size-[30px] shrink-0 place-items-center rounded-full border-none bg-transparent ${DIM}`}
          title="Adjuntar PDF de referencia"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => picker.current?.click()}
        >
          <Paperclip size={15} strokeWidth={1.75} />
        </button>
        <button type="submit" className={PROMPT.send} disabled={!value.trim() || reading > 0} title="Enviar (↵)">
          <ArrowUp size={16} strokeWidth={2} />
        </button>
      </div>
    </form>
  );
}
