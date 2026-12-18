import type { Editor } from "@tiptap/react";
import { Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { defaultMargins, deleteSheet, pageConfigs, previewSheetBackground, setSheetBackground, setSheetMargins } from "../lib/pagination";
import { FP, Swatches, Wide } from "./FigurePanel";
import { PageImageField } from "./PageImageField";

const BACKGROUNDS = [null, "#f7f5f0", "#eaf0ff", "#effcf3", "#fff8d6", "#0a0a0a", "#0d5bff"];

export const pagePanelText = {
  page: (n: number) => `Page ${n}`,
  delete: (n: number) => `Delete page ${n}`,
  background: "Background",
  margins: "Margins",
  documentMargins: "Document",
  customMargins: "Custom",
};

/** Settings for the sheet whose number was clicked (the labels pagination.ts draws). */
export function PagePanel({ editor }: { editor: Editor }) {
  const [page, setPage] = useState<number | null>(null);
  const [, redraw] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Labels are plain DOM drawn by pagination. On the document, not the sheet: on first load this runs before the
  // editor is mounted into it.
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const label = (e.target as Element).closest<HTMLElement>(".page-label");
      if (!label || label.closest(".page") !== editor.view.dom.closest(".page")) return;
      const n = Number(label.dataset.page);
      setPage((open) => (open === n ? null : n));
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, [editor]);

  // Follows its label, found again each time since layout replaces it.
  useLayoutEffect(() => {
    if (page === null) return;
    const host = editor.view.dom.closest(".page");
    const place = () => {
      const label = host?.querySelector<HTMLElement>(`.page-label[data-page="${page}"]`);
      if (!label || !box.current) return setPage(null);
      host!.querySelectorAll(".page-label[aria-expanded]").forEach((l) => l !== label && l.removeAttribute("aria-expanded"));
      label.setAttribute("aria-expanded", "true");
      const a = label.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = box.current;
      const below = a.bottom + 6;
      const top = below + height > window.innerHeight - 8 && a.top - 6 - height > 8 ? a.top - 6 - height : below;
      setPos({ top, left: Math.min(Math.max(8, a.right - width), window.innerWidth - width - 8) });
      redraw((n) => n + 1);
    };
    place();
    editor.on("transaction", place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      editor.off("transaction", place);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      host?.querySelectorAll(".page-label[aria-expanded]").forEach((l) => l.removeAttribute("aria-expanded"));
    };
  }, [editor, page]);

  useEffect(() => {
    if (page === null) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Element;
      // The colour picker opens in its own portal.
      if (!box.current?.contains(t) && !t.closest(".page-label, [role='dialog']")) setPage(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPage(null);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [page]);

  if (page === null) return null;
  const sheet = page - 1;
  const configs = pageConfigs(editor.view);
  const config = configs[sheet];
  const bg = config?.bg ?? null;
  const custom = !!config?.custom;

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={pagePanelText.page(page)}
      className="fixed z-60 w-[264px] animate-[bubble-in_140ms_ease-out] overflow-hidden rounded-xl border border-line bg-bg shadow-[0_14px_40px_rgba(0,0,0,0.14)]"
      style={pos ?? { visibility: "hidden", top: 0, left: 0 }}
    >
      <header className={FP.head}>
        {pagePanelText.page(page)}
        <button
          type="button"
          className="grid size-6 place-items-center rounded-md border-none bg-transparent text-muted not-disabled:hover:bg-[#fff2f0] not-disabled:hover:text-[#d93025] disabled:text-line-strong"
          title={pagePanelText.delete(page)}
          aria-label={pagePanelText.delete(page)}
          // A locked page stays whole, and a document keeps at least one.
          disabled={!!config?.locked || configs.length < 2}
          onClick={() => {
            deleteSheet(editor.view, sheet);
            setPage(null);
          }}
        >
          <Trash2 size={13} strokeWidth={1.75} />
        </button>
      </header>
      {/* A locked page's settings are frozen with its content. */}
      <div inert={!!config?.locked} className={config?.locked ? "opacity-40" : ""}>
        <div className={FP.section}>
          <Wide label={pagePanelText.background}>
            <Swatches
              colors={BACKGROUNDS}
              value={bg}
              onPreview={(c) => previewSheetBackground(editor.view, sheet, c)}
              onChange={(c) => setSheetBackground(editor.view, sheet, c)}
            />
          </Wide>
        </div>
        <div className={FP.section}>
          <PageImageField key={sheet} view={editor.view} sheet={sheet} value={config?.image ?? null} bg={bg} />
        </div>
        <div className={FP.section}>
          {/* Custom starts from the document's margins; the sheet's own rulers then set it. */}
          <Wide label={pagePanelText.margins}>
            <div className={FP.segmented}>
              {[false, true].map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  className={FP.option(custom === on)}
                  aria-pressed={custom === on}
                  onClick={() => custom !== on && setSheetMargins(editor.view, sheet, on ? defaultMargins(editor.view.dom) : null)}
                >
                  {on ? pagePanelText.customMargins : pagePanelText.documentMargins}
                </button>
              ))}
            </div>
          </Wide>
        </div>
      </div>
    </div>,
    document.body,
  );
}
