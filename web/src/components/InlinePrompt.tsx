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
      className={`prompt ${mode} ${targeted ? "targeted" : ""} ${dragging ? "dropping" : ""}`}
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
      <div className="prompt-input">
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
      {(refs.length > 0 || reading > 0 || note) && (
        <div className="prompt-refs">
          {refs.map((r, i) => (
            <span key={`${r.name}-${i}`} className="prompt-ref" title={r.name}>
              <FileText size={12} strokeWidth={1.75} />
              <span className="prompt-ref-name">{r.name}</span>
              <button
                type="button"
                title="Quitar"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setRefs((prev) => prev.filter((_, k) => k !== i))}
              >
                <X size={11} />
              </button>
            </span>
          ))}
          {reading > 0 && <span className="prompt-ref reading">Leyendo…</span>}
          {note && <span className="prompt-note">{note}</span>}
        </div>
      )}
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
          className="prompt-attach"
          title="Adjuntar PDF de referencia"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => picker.current?.click()}
        >
          <Paperclip size={15} strokeWidth={1.75} />
        </button>
        <button type="submit" className="send" disabled={!value.trim() || reading > 0} title="Enviar (↵)">
          <ArrowUp size={16} strokeWidth={2} />
        </button>
      </div>
    </form>
  );
}
