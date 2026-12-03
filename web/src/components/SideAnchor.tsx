import type { Editor } from "@tiptap/react";
import { type ReactNode, useLayoutEffect, useRef } from "react";

const BOTTOM_GAP = 16;

interface Props {
  editor: Editor;
  /** Element in the document the panel lines up with. */
  find: (editor: Editor) => Element | null;
  /** Keep the panel above the canvas's bottom edge even if that lifts it off its target; on by default. */
  clamp?: boolean;
  children: ReactNode;
}

/**
 * Slides a gutter panel down to the height of what it edits. The gutter is sticky, so the offset is
 * recomputed on scroll, and clamped to the visible canvas so the panel stays in reach; while what it
 * edits is scrolled out of view, the panel hides.
 */
export function SideAnchor({ editor, find, clamp = true, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const findRef = useRef(find);
  findRef.current = find;

  useLayoutEffect(() => {
    const el = ref.current;
    const side = el?.parentElement;
    const scroller = el?.closest(".canvas");
    if (!el || !side || !scroller) return;
    const place = () => {
      if (editor.isDestroyed) return;
      const target = findRef.current(editor);
      if (!target) return;
      // Scrolled out of view, the table or drawing it edits leaves the panel with nothing to point at.
      const shown = (target.closest("table, figure") ?? target).getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      el.classList.toggle("away", shown.bottom <= view.top || shown.top >= view.bottom);
      const sideTop = side.getBoundingClientRect().top;
      const y = target.getBoundingClientRect().top - sideTop - el.offsetTop;
      // A row near the bottom of the view would push the panel's lower fields out of reach.
      const max = scroller.getBoundingClientRect().bottom - sideTop - el.offsetTop - el.offsetHeight - BOTTOM_GAP;
      el.style.setProperty("--anchor-y", `${Math.max(0, Math.round(clamp ? Math.min(y, max) : y))}px`);
    };
    place();
    editor.on("transaction", place);
    scroller.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      editor.off("transaction", place);
      scroller.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [editor]);

  return (
    <div ref={ref} className="side-anchor">
      {children}
    </div>
  );
}
