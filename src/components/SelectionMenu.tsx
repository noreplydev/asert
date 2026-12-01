import { type Editor, useEditorState } from "@tiptap/react";
import { Bold, Italic, Shapes, Sparkle, Underline } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { inReview } from "../lib/suggestions";

interface Props {
  editor: Editor;
  onAsk: () => void;
  onGenerate: () => void;
}

/** Where the popover goes, in page coordinates; `id` changes per appearance so React mounts a fresh one. */
interface Pop {
  id: number;
  x: number;
  y: number;
  up: boolean;
}

const GAP = 10;
/** Keyboard selections settle before the popover reappears. */
const KEYBOARD_DELAY = 280;

const keep = (e: React.MouseEvent) => e.preventDefault();

function hasTextSelection(e: Editor): boolean {
  const { from, to } = e.state.selection;
  return e.isEditable && e.isFocused && from !== to && e.state.doc.textBetween(from, to).trim() !== "";
}

/**
 * Sits at the end of the selection the user moved: above its top line when dragged upward,
 * below its bottom line when dragged downward. Each appearance is a new element (so it
 * animates in) and it is removed, not hidden, when it goes away.
 */
export function SelectionMenu({ editor, onAsk, onGenerate }: Props) {
  const [pop, setPop] = useState<Pop | null>(null);
  const counter = useRef(0);

  useEffect(() => {
    const dom = editor.view.dom;
    let dragging = false;
    let timer = 0;

    const hide = () => {
      clearTimeout(timer);
      setPop(null);
    };

    const show = () => {
      if (editor.isDestroyed || !hasTextSelection(editor)) return;
      // Blocks with a pending suggestion are locked until it's reviewed: no popover over them.
      if (inReview(editor.state, editor.state.selection.from, editor.state.selection.to)) return;
      const page = dom.closest(".page");
      if (!page) return;
      const { head, anchor } = editor.state.selection;
      const up = head < anchor;
      // Bias to the selected side, so a line-end head doesn't measure the next line.
      const c = editor.view.coordsAtPos(head, up ? 1 : -1);
      const box = page.getBoundingClientRect();
      setPop({
        id: ++counter.current,
        x: c.left - box.left,
        y: (up ? c.top - GAP : c.bottom + GAP) - box.top,
        up,
      });
    };

    const down = (e: MouseEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      hide();
    };
    const release = () => {
      if (!dragging) return;
      dragging = false;
      // Let the final selection land before measuring.
      timer = window.setTimeout(show);
    };
    const selectionMoved = () => {
      if (dragging) return;
      hide();
      timer = window.setTimeout(show, KEYBOARD_DELAY);
    };

    dom.addEventListener("mousedown", down);
    document.addEventListener("mouseup", release);
    editor.on("selectionUpdate", selectionMoved);
    editor.on("blur", hide);
    return () => {
      clearTimeout(timer);
      dom.removeEventListener("mousedown", down);
      document.removeEventListener("mouseup", release);
      editor.off("selectionUpdate", selectionMoved);
      editor.off("blur", hide);
    };
  }, [editor]);

  if (!pop) return null;
  return (
    <Bubble
      key={pop.id}
      pop={pop}
      editor={editor}
      onAsk={() => {
        setPop(null);
        onAsk();
      }}
      onGenerate={() => {
        setPop(null);
        onGenerate();
      }}
    />
  );
}

function Bubble({ pop, editor, onAsk, onGenerate }: { pop: Pop; editor: Editor; onAsk: () => void; onGenerate: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const marks = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
    }),
  });

  // Centre on the selection end, kept inside the page.
  useLayoutEffect(() => {
    const el = ref.current;
    const page = el?.offsetParent as HTMLElement | null;
    if (!el || !page) return;
    const w = el.offsetWidth;
    el.style.left = `${Math.min(Math.max(pop.x - w / 2, 8), page.clientWidth - w - 8)}px`;
  }, [pop]);

  return (
    <div
      ref={ref}
      className={`bubble-pos ${pop.up ? "up" : "down"}`}
      style={{ top: pop.y, left: pop.x }}
      onMouseDown={keep}
    >
      <div className="bubble">
        <button className="bubble-ai" onClick={onAsk} title="Editar la selección con Claude (⌘J)">
          <Sparkle size={15} strokeWidth={0} fill="currentColor" />
          Editar
          <kbd>⌘J</kbd>
        </button>
        <button className="bubble-gen" onClick={onGenerate} title="Generar un dibujo a partir de la selección">
          <Shapes size={14} strokeWidth={1.75} />
          Generar
        </button>
        <span className="bubble-sep" />
        <button
          className={`bubble-icon ${marks.bold ? "on" : ""}`}
          onClick={() => editor.chain().focus().toggleBold().run()}
          aria-label="Negrita"
        >
          <Bold size={15} />
        </button>
        <button
          className={`bubble-icon ${marks.italic ? "on" : ""}`}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          aria-label="Cursiva"
        >
          <Italic size={15} />
        </button>
        <button
          className={`bubble-icon ${marks.underline ? "on" : ""}`}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          aria-label="Subrayado"
        >
          <Underline size={15} />
        </button>
      </div>
    </div>
  );
}
