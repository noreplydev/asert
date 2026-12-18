import type { Editor } from "@tiptap/core";
import { atom, useSetAtom } from "jotai";
import { useEffect } from "react";
import { GAP, NARROW, type PageConfig, SHEET, STRIDE, pageConfigs, samePage } from "./pagination";

interface Focused {
  page: number;
  config: PageConfig | null;
}

const focused = atom<Focused>({ page: 1, config: null });

/** The page in focus in the tab in front: the last to fill most of the view, numbered from 1, as its label. */
export const focusedPageAtom = atom((get) => get(focused).page);
/** That page's margins, background and lock, its own or the document's. Null until the first layout, and on narrow screens, which have no pages. */
export const focusedPageConfigAtom = atom((get) => get(focused).config);

// Every layout builds its configs anew: an equal one keeps the old object, or typing would render the readers.
const focusAtom = atom(null, (get, set, page: number, next: PageConfig | null) => {
  const { config } = get(focused);
  set(focused, { page, config: config && next && samePage(config, next) ? config : next });
});

/** Share of the view a page has to fill to take the focus. */
const TAKES = 0.7;

/** The page to focus, coming from `current`: that one keeps the focus until another fills enough of the view, or it's out of it. */
function pageInFocus(canvas: HTMLElement, page: HTMLElement, current: number | null): number {
  // One column, no sheets.
  if (matchMedia(NARROW).matches) return 1;
  const rect = page.getBoundingClientRect();
  // Zoomed out, the sheets are drawn scaled.
  const k = rect.height / page.offsetHeight;
  const view = canvas.clientHeight / k;
  const from = (canvas.getBoundingClientRect().top - rect.top) / k;
  const sheets = Math.max(1, Math.round((page.offsetHeight - SHEET) / STRIDE) + 1);
  // The gap between two sheets is split between them.
  const middle = Math.min(sheets, Math.max(1, Math.floor((from + view / 2 + GAP / 2) / STRIDE) + 1));
  const visible = (n: number) => Math.min(from + view, (n - 1) * STRIDE + SHEET) - Math.max(from, (n - 1) * STRIDE);
  if (current === null || current > sheets || visible(current) <= 0) return middle;
  // A view taller than a sheet can't be filled by one: all of it in view is enough.
  return visible(middle) > TAKES * Math.min(view, SHEET) ? middle : current;
}

/** Keeps the focused page and its config up to date with the editor in front. Scrolling renders their readers only when the page changes. */
export function usePageFocus(editor: Editor | null, live: boolean, zoomed: boolean) {
  const focus = useSetAtom(focusAtom);
  useEffect(() => {
    const page = live ? editor?.view.dom.closest<HTMLElement>(".page") : null;
    const canvas = page?.closest<HTMLElement>(".canvas");
    if (!editor || !page || !canvas) return;
    let frame = 0;
    let current: number | null = null;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        current = pageInFocus(canvas, page, current);
        focus(current, pageConfigs(editor.view)[current - 1] ?? null);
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
