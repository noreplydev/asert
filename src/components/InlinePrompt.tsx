import { ArrowUp, Sparkle, TextSelect, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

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

interface Props {
  /** Offset from the top of the page, just under the selection or cursor. */
  top: number;
  scope: string;
  targeted: boolean;
  placeholder?: string;
  quick?: Quick[];
  /** "write" generates new text, "figure" draws the selection; "edit" rewrites existing text. */
  mode?: "edit" | "write" | "figure";
  onSubmit: (instruction: string) => void;
  onClose: () => void;
}

/** Ask-Claude field that opens inside the sheet, under the text it will change. */
export function InlinePrompt({ top, scope, targeted, placeholder, quick = EDIT_QUICK, mode = "edit", onSubmit, onClose }: Props) {
  const [value, setValue] = useState("");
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
    if (instruction) onSubmit(instruction);
  };

  return (
    <form
      ref={box}
      className={`prompt ${mode} ${targeted ? "targeted" : ""}`}
      style={{ top }}
      onSubmit={(e) => {
        e.preventDefault();
        submit(value);
      }}
    >
      <div className="prompt-input">
        <Sparkle className="spark" size={16} strokeWidth={0} fill="currentColor" />
        <textarea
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
        <button type="button" className="prompt-close" onClick={onClose} title="Cerrar (Esc)">
          <X size={14} />
        </button>
      </div>
      <div className="prompt-foot">
        <span className="scope">
          {targeted && <TextSelect size={12} strokeWidth={1.75} />}
          {scope}
        </span>
        {!value && quick.length > 0 && (
          <div className="quick">
            {quick.map((q) => (
              <button
                key={q.label}
                type="button"
                title={q.instruction}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => submit(q.instruction)}
              >
                {q.label}
              </button>
            ))}
          </div>
        )}
        <span className="prompt-spacer" />
        <button type="submit" className="send" disabled={!value.trim()} title="Enviar (↵)">
          <ArrowUp size={16} strokeWidth={2} />
        </button>
      </div>
    </form>
  );
}
