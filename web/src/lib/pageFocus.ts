import type { Editor } from "@tiptap/core";
import { atom, useSetAtom } from "jotai";
import { useEffect } from "react";
import { GAP, NARROW, SHEET, STRIDE } from "./pagination";

const focused = atom(1);

/** The page taking up most of the view in the tab in front, numbered from 1, as its label. */
export const focusedPageAtom = atom((get) => get(focused));

function pageInFocus(canvas: HTMLElement, page: HTMLElement): number {
  // One column, no sheets.
  if (matchMedia(NARROW).matches) return 1;
  const rect = page.getBoundingClientRect();
  // Zoomed out, the sheets are drawn scaled.
  const k = rect.height / page.offsetHeight;
  const middle = (canvas.getBoundingClientRect().top + canvas.clientHeight / 2 - rect.top) / k;
  const sheets = Math.max(1, Math.round((page.offsetHeight - SHEET) / STRIDE) + 1);
  // The gap between two sheets is split between them.
  return Math.min(sheets, Math.max(1, Math.floor((middle + GAP / 2) / STRIDE) + 1));
}

/** Keeps `focusedPageAtom` up to date with the editor in front. Scrolling renders its readers only when the page changes. */
export function usePageFocus(editor: Editor | null, live: boolean, zoomed: boolean) {
  const set = useSetAtom(focused);
  useEffect(() => {
    const page = live ? editor?.view.dom.closest<HTMLElement>(".page") : null;
    const canvas = page?.closest<HTMLElement>(".canvas");
    if (!page || !canvas) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => set(pageInFocus(canvas, page)));
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(canvas);
    resize.observe(page);
    canvas.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      canvas.removeEventListener("scroll", schedule);
    };
    // `zoomed` scales the sheets without resizing them.
  }, [editor, live, zoomed]);
}
