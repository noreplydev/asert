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
export interface Pop {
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

const BTN = "h-7 rounded-full border-none font-mono text-[10px] tracking-[0.14em] uppercase";
const IDLE = "bg-transparent text-[#d9d9d9] hover:bg-[#262626] hover:text-white";

/** Also drawn by the sign-in's demo, over a selection of its own. */
export function Bubble({ pop, editor, onAsk, onGenerate }: { pop: Pop; editor: Editor; onAsk: () => void; onGenerate: () => void }) {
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
      className={`absolute z-20 ${pop.up ? "-translate-y-full" : ""}`}
      style={{ top: pop.y, left: pop.x }}
      onMouseDown={keep}
    >
      <div
        className={`flex animate-[bubble-in_0.16s_cubic-bezier(0.2,0.8,0.25,1.15)_both] items-center gap-0.5 rounded-full bg-ink p-1 whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.18)] motion-reduce:[animation-duration:0.01s] ${pop.up ? "origin-[50%_100%]" : "origin-[50%_0]"}`}
      >
        <button className={`${BTN} flex items-center gap-[7px] bg-blue px-3 text-white hover:bg-blue-hover`} onClick={onAsk} title="Edit the selection with AI (⌘J)">
          <Sparkle size={15} strokeWidth={0} fill="currentColor" />
          Edit
          <kbd className="rounded-[4px] border border-[rgba(255,255,255,0.3)] px-1 font-mono text-[9px] tracking-[0.04em] text-[#cbdaff]">⌘J</kbd>
        </button>
        <button className={`${BTN} ${IDLE} flex items-center gap-1.5 pr-[11px] pl-2.5`} onClick={onGenerate} title="Generate a figure from the selection">
          <Shapes size={14} strokeWidth={1.75} />
          Generate
        </button>
        <span className="mx-1 h-3.5 w-px bg-[#3a3a3a]" />
        <button
          className={`${BTN} grid w-7 place-items-center ${marks.bold ? "bg-white text-ink" : IDLE}`}
          onClick={() => editor.chain().focus().toggleBold().run()}
          aria-label="Bold"
        >
          <Bold size={15} />
        </button>
        <button
          className={`${BTN} grid w-7 place-items-center ${marks.italic ? "bg-white text-ink" : IDLE}`}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          aria-label="Italic"
        >
          <Italic size={15} />
        </button>
        <button
          className={`${BTN} grid w-7 place-items-center ${marks.underline ? "bg-white text-ink" : IDLE}`}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          aria-label="Underline"
        >
          <Underline size={15} />
        </button>
      </div>
    </div>
  );
}
