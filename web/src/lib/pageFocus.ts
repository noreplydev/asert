import type { Editor } from "@tiptap/core";
import { atom, useSetAtom } from "jotai";
import { useEffect } from "react";
import { GAP, NARROW, type PageConfig, SHEET, STRIDE, pageConfigs, samePage } from "./pagination";

interface Focused {
  page: number;
  config: PageConfig | null;
}

const focused = atom<Focused>({ page: 1, config: null });

/** The page taking up most of the view in the tab in front, numbered from 1, as its label. */
export const focusedPageAtom = atom((get) => get(focused).page);
/** That page's margins, background and lock, its own or the document's. Null until the first layout, and on narrow screens, which have no pages. */
export const focusedPageConfigAtom = atom((get) => get(focused).config);

// Every layout builds its configs anew: an equal one keeps the old object, or typing would render the readers.
const focusAtom = atom(null, (get, set, page: number, next: PageConfig | null) => {
  const { config } = get(focused);
  set(focused, { page, config: config && next && samePage(config, next) ? config : next });
});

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

/** Keeps the focused page and its config up to date with the editor in front. Scrolling renders their readers only when the page changes. */
export function usePageFocus(editor: Editor | null, live: boolean, zoomed: boolean) {
  const focus = useSetAtom(focusAtom);
  useEffect(() => {
    const page = live ? editor?.view.dom.closest<HTMLElement>(".page") : null;
    const canvas = page?.closest<HTMLElement>(".canvas");
    if (!editor || !page || !canvas) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const n = pageInFocus(canvas, page);
        focus(n, pageConfigs(editor.view)[n - 1] ?? null);
      });
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(canvas);
    resize.observe(page);
    canvas.addEventListener("scroll", schedule, { passive: true });
    // A layout reports its configs in a transaction.
    editor.on("transaction", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      canvas.removeEventListener("scroll", schedule);
      editor.off("transaction", schedule);
    };
    // `zoomed` scales the sheets without resizing them.
  }, [editor, live, zoomed]);
}
