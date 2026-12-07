import { FileText, Paperclip, X } from "lucide-react";
import { type DragEvent, useRef, useState } from "react";
import { MAX_REFERENCE_BYTES, type Reference } from "../lib/protocol";

/** Icon buttons on the AI's dark surface. */
export const DIM = "text-[#8a8a8a] hover:bg-[rgba(255,255,255,0.08)] hover:text-[#f2f2f2]";

// The X inside a chip takes the tint too: the rule reaches every icon in it.
const REF =
  "inline-flex h-6 max-w-[220px] items-center gap-[5px] rounded-[7px] bg-[rgba(255,255,255,0.08)] pl-2 text-[12px] [&_svg]:shrink-0 [&_svg]:text-(--p-ink)";

export interface Attached extends Reference {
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

/** PDFs attached to a prompt. `usedBytes`: references already going with it, counted against the same cap. */
export function useAttachments(usedBytes = 0, onRead?: () => void) {
  const [refs, setRefs] = useState<Attached[]>([]);
  const [reading, setReading] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  const attach = async (files: File[]) => {
    const pdfs = files.filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    let used = usedBytes + refs.reduce((n, r) => n + r.size, 0);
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
      onRead?.();
    }
  };

  return {
    refs,
    reading,
    note,
    attach,
    remove: (i: number) => setRefs((prev) => prev.filter((_, k) => k !== i)),
    clear: () => {
      setRefs([]);
      setNote(null);
    },
  };
}

/** Drop-target handlers to spread on an element; `dragging` is for its highlight. */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false);
  const handlers = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      setDragging(false);
      onFiles(Array.from(e.dataTransfer.files));
    },
  };
  return { dragging, handlers };
}

export function AttachmentRow({ refs, reading, note, onRemove }: { refs: Attached[]; reading: number; note: string | null; onRemove: (i: number) => void }) {
  if (!refs.length && !reading && !note) return null;
  return (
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
            onClick={() => onRemove(i)}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      {reading > 0 && <span className={`${REF} pr-2 text-[#8a8a8a]`}>Leyendo…</span>}
      {note && <span className="text-[12px] text-(--p-ink)">{note}</span>}
    </div>
  );
}

export function AttachButton({ onFiles }: { onFiles: (files: File[]) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={picker}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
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
    </>
  );
}
