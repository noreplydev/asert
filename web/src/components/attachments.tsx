import { FileText, Paperclip, X } from "lucide-react";
import { type ClipboardEvent, type DragEvent, useRef, useState } from "react";
import { MAX_REFERENCE_BYTES, REFERENCE_TYPES, type Reference, type ReferenceType } from "../lib/protocol";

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

const typeOf = (f: File): ReferenceType | null =>
  (REFERENCE_TYPES as readonly string[]).includes(f.type) ? (f.type as ReferenceType) : f.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : null;

/** Longest edge sent: the model sees no more detail past it, and a phone photo would eat the size cap. */
const IMAGE_EDGE = 2000;
const IMAGE_BYTES = 3.5 * 1024 * 1024;

/** An image as it goes to the model: as it is when already small, else scaled down and re-encoded. */
async function readImage(file: File, type: ReferenceType): Promise<{ type: ReferenceType; data: string; size: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= IMAGE_BYTES) return { type, data: await readBase64(file), size: file.size };
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // PNG keeps transparency and sharp screenshots; photos come out far smaller as JPEG.
    let out: ReferenceType = type === "image/png" ? "image/png" : "image/jpeg";
    const encode = (as: ReferenceType) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, as, 0.9));
    let blob = await encode(out);
    // The API turns away images over 5 MB; a busy screenshot can be that big even as PNG.
    if (out === "image/png" && blob && blob.size > IMAGE_BYTES) [out, blob] = ["image/jpeg", await encode("image/jpeg")];
    if (!blob) throw new Error("encode");
    return { type: out, data: await readBase64(new File([blob], file.name)), size: blob.size };
  } finally {
    bitmap.close();
  }
}

/** PDFs and images attached to a prompt. `usedBytes`: references already going with it, counted against the same cap. */
export function useAttachments(usedBytes = 0, onRead?: () => void) {
  const [refs, setRefs] = useState<Attached[]>([]);
  const [reading, setReading] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  const attach = async (files: File[]) => {
    const typed = files.flatMap((f) => {
      const type = typeOf(f);
      return type ? [{ file: f, type }] : [];
    });
    setNote(typed.length < files.length ? "Only PDFs and images can be attached." : null);
    if (!typed.length) return;
    setReading((n) => n + 1);
    try {
      const read = await Promise.all(
        typed.map(async ({ file, type }): Promise<Attached> => {
          const { data, size, type: sent } = type === "application/pdf" ? { data: await readBase64(file), size: file.size, type } : await readImage(file, type);
          return { name: file.name, type: sent, data, size };
        }),
      );
      // Measured once read: an image's size is what it shrank to, not what was picked.
      let used = usedBytes + refs.reduce((n, r) => n + r.size, 0);
      const fits = read.filter((r) => (used += r.size) <= MAX_REFERENCE_BYTES);
      if (fits.length < read.length) setNote(`Attachments can total at most ${MAX_REFERENCE_BYTES / 1024 / 1024} MB.`);
      setRefs((prev) => [...prev, ...fits]);
    } catch {
      setNote("Couldn't read the file.");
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

/** Images (or PDFs) pasted into a prompt's field attach instead of landing as nothing; pasted text is left alone. */
export function pasteFiles(e: ClipboardEvent, onFiles: (files: File[]) => void) {
  const files = Array.from(e.clipboardData.files).filter((f) => typeOf(f));
  if (!files.length) return;
  e.preventDefault();
  onFiles(files);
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
          {r.type?.startsWith("image/") ? (
            <img src={`data:${r.type};base64,${r.data}`} alt="" className="size-4 shrink-0 rounded-[3px] object-cover" />
          ) : (
            <FileText size={12} strokeWidth={1.75} />
          )}
          <span className="truncate">{r.name}</span>
          <button
            type="button"
            className={`grid size-[18px] shrink-0 place-items-center rounded-[5px] border-none bg-transparent ${DIM}`}
            title="Remove"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onRemove(i)}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      {reading > 0 && <span className={`${REF} pr-2 text-[#8a8a8a]`}>Reading…</span>}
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
        accept={`${REFERENCE_TYPES.join(",")},.pdf`}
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
        title="Attach a PDF or image"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => picker.current?.click()}
      >
        <Paperclip size={15} strokeWidth={1.75} />
      </button>
    </>
  );
}
