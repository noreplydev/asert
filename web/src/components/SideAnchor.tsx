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
    // Full gutter width so the panel's hairlines reach the canvas edge; `translate` leaves the flow alone.
    // Without a gutter (doc ≤ 1240px, or the chat open) a translated ancestor would become the fixed panel's containing block.
    <div
      ref={ref}
      className="side-anchor min-w-0 self-stretch [transition:translate_0.18s_cubic-bezier(0.2,0.7,0.2,1),opacity_0.15s] [translate:0_var(--anchor-y,0)] @max-[1240px]/doc:[translate:none] in-[.chat-open]:[translate:none] [&.away]:pointer-events-none [&.away]:invisible [&.away]:opacity-0 [&.away]:[transition:opacity_0.15s,visibility_0s_0.15s]"
    >
      {children}
    </div>
  );
}
