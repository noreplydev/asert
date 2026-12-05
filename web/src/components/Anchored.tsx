import type { Editor } from "@tiptap/react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

interface Props {
  editor: Editor | null;
  /** Element in the document to sit next to; null pins to the top of the page. */
  find: (editor: Editor) => Element | null;
  /** Horizontal placement and motion: the two callers place it differently. */
  className: string;
  children: ReactNode;
}

const GAP = 10;

/**
 * Floats its children just above an element of the document, inside the sheet, so it scrolls
 * with the text. Re-anchors on every editor transaction (typing, suggestions, pagination).
 */
export function Anchored({ editor, find, className, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  const findRef = useRef(find);
  findRef.current = find;

  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const place = () => {
      if (editor.isDestroyed) return;
      const page = editor.view.dom.closest(".page");
      if (!page) return;
      const pageTop = page.getBoundingClientRect().top;
      const target = findRef.current(editor);
      const height = ref.current?.offsetHeight ?? 32;
      const y = target ? target.getBoundingClientRect().top - pageTop - height - GAP : 24;
      setTop(Math.max(8, Math.round(y)));
    };
    place();
    editor.on("transaction", place);
    window.addEventListener("resize", place);
    return () => {
      editor.off("transaction", place);
      window.removeEventListener("resize", place);
    };
  });

  return (
    <div ref={ref} className={`absolute z-14 ${className ?? ""}`} style={{ top: top ?? 0, visibility: top === null ? "hidden" : undefined }}>
      {children}
    </div>
  );
}
