import { type Editor as TiptapEditor, EditorContent, useEditor } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { useAtomValue } from "jotai";
import { type ReactNode, useEffect, useRef } from "react";
import { serializeDoc } from "../lib/blocks";
import { WRITE_EVENT } from "../lib/dragSelect";
import { extensions } from "../lib/extensions";
import { FIGURE_EDIT_EVENT } from "../lib/figure";
import { IMAGE_ERROR_EVENT } from "../lib/imageFigure";
import type { Margins } from "../lib/margins";
import { focusedPageAtom, focusedPageConfigAtom, usePageFocus } from "../lib/pageFocus";
import { type SuggestionState, suggestionsKey } from "../lib/suggestions";
import { PagePanel } from "./PagePanel";
import { Rulers } from "./Rulers";
import { SelectionMenu } from "./SelectionMenu";
import { TableBubble } from "./TablePanel";import { Toolbar } from "./Toolbar";

/** Top-level block indices covered by the selection, inclusive. */
export interface BlockRange {
  start: number;
  end: number;
}

/** A blank line: a text block with nothing but whitespace. */
const isBlank = (node: PMNode) => node.isTextblock && !node.textContent.trim();

/**
 * Top-level blocks the selection touches, trimmed of blank lines at either end so Claude
 * isn't handed empty paragraphs; null when only blank lines are selected.
 */
function selectedBlocks(doc: PMNode, from: number, to: number): BlockRange | null {
  let start = doc.resolve(from).index(0);
  let end = doc.resolve(to).index(0);
  while (start <= end && isBlank(doc.child(start))) start++;
  while (end >= start && isBlank(doc.child(end))) end--;
  return start <= end ? { start, end } : null;
}

/** Blocks with content in a range; blank lines between them don't count. */
export function countBlocks(doc: PMNode, range: BlockRange): number {
  let n = 0;
  for (let i = range.start; i <= range.end; i++) if (!isBlank(doc.child(i))) n++;
  return n;
}

interface Props {
  showToolbar: boolean;
  /** The app menus, at the start of the editor's bar; shown whether or not the formatting tools are. */
  toolbarStart?: ReactNode;
  /** Document-wide actions, at the end of the bar. */
  toolbarEnd?: ReactNode;
  /** Floating UI anchored inside the sheet (the inline AI prompt). */
  overlay?: ReactNode;
  /** Beside the sheet, in the canvas (document status, review controls). */
  header?: ReactNode;
  /** A column right of the canvas, under the bar: opening it narrows the canvas, never the bar. */
  aside?: ReactNode;
  content: string;
  margins: Margins;
  onMargins: (margins: Margins) => void;
  /** The sheets zoomed out to whole pages (Rulers.tsx). */
  zoomed: boolean;
  onZoom: (zoomed: boolean) => void;
  /** This document's tab is the one in front. */
  live: boolean;
  onChange: (html: string) => void;
  onSelection: (range: BlockRange | null) => void;
  onReady: (editor: TiptapEditor | null) => void;
  onSuggestions: (state: SuggestionState) => void;
  onAskAi: () => void;
  /** "Generate" on the selection: draw it as a figure. */
  onGenerate: () => void;
  /** An empty block was double-clicked: generate new content there. */
  onWrite: (block: number) => void;
  /** A figure's "Edit": revise it with the AI; the argument is its position. */
  onEditFigure: (pos: number) => void;
  onError: (message: string) => void;
}

export function Editor({ showToolbar, toolbarStart, toolbarEnd, overlay, header, aside, content, margins, onMargins, zoomed, onZoom, live, onChange, onSelection, onReady, onSuggestions, onAskAi, onGenerate, onWrite, onEditFigure, onError }: Props) {
  const editor = useEditor({
    extensions,
    content,
    // A document opened by the first click of a double-click in the tree must not take focus from the name field or the row it picked.
    autofocus: document.activeElement instanceof HTMLInputElement || document.activeElement?.hasAttribute("data-picked") ? false : "end",
    editorProps: {
      attributes: { class: "doc-content", spellcheck: "true" },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
          onAskAi();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => onChange(serializeDoc(editor.state.doc)),
    onSelectionUpdate: ({ editor }) => {
      const { from, to, empty } = editor.state.selection;
      if (empty) return onSelection(null);
      onSelection(selectedBlocks(editor.state.doc, from, to));
    },
  });

  // DOM listeners are bound once per editor; read the parent's latest handlers, not the first render's.
  const handlers = useRef({ onWrite, onEditFigure, onError });
  handlers.current = { onWrite, onEditFigure, onError };

  useEffect(() => {
    onReady(editor);
    let last: SuggestionState | undefined;
    const sync = () => {
      const state = suggestionsKey.getState(editor.state);
      if (state && state !== last) onSuggestions((last = state));
    };
    editor.on("transaction", sync);
    sync();
    const write = (e: Event) => handlers.current.onWrite((e as CustomEvent<number>).detail);
    editor.view.dom.addEventListener(WRITE_EVENT, write);
    const editFigure = (e: Event) => handlers.current.onEditFigure((e as CustomEvent<number>).detail);
    editor.view.dom.addEventListener(FIGURE_EDIT_EVENT, editFigure);
    const imageError = (e: Event) => handlers.current.onError((e as CustomEvent<string>).detail);
    editor.view.dom.addEventListener(IMAGE_ERROR_EVENT, imageError);
    return () => {
      editor.view.dom.removeEventListener(IMAGE_ERROR_EVENT, imageError);
      editor.view.dom.removeEventListener(WRITE_EVENT, write);
      editor.view.dom.removeEventListener(FIGURE_EDIT_EVENT, editFigure);
      editor.off("transaction", sync);
      onReady(null);
    };
  }, [editor]);

  usePageFocus(editor, live, zoomed);
  const focusedPage = useAtomValue(focusedPageAtom);
  const pageConfig = useAtomValue(focusedPageConfigAtom);
  useEffect(() => {
    if (live) console.log("focused page:", focusedPage, pageConfig);
  }, [live, focusedPage, pageConfig]);

  return (
    <>
      <Toolbar editor={editor} tools={showToolbar} start={toolbarStart} end={toolbarEnd} />
      {/* Its own `doc` container, so the sheet's gutters follow the canvas left beside the aside, not the whole column. */}
      <div className="flex min-h-0 flex-1 [container:doc/inline-size] print:block [&>.ruled]:min-w-0" data-focused-page={live ? focusedPage : undefined}>
        <Rulers margins={margins} onChange={onMargins} zoomed={zoomed} onZoom={onZoom} live={live} away={live && !!pageConfig?.custom}>
          {header}
          <div className="page">
            <EditorContent editor={editor} />
            {overlay}
            {editor && <SelectionMenu editor={editor} onAsk={onAskAi} onGenerate={onGenerate} />}
            {editor && <TableBubble editor={editor} onAsk={onAskAi} />}
            {editor && <PagePanel editor={editor} />}
          </div>
        </Rulers>
        {aside}
      </div>
    </>
  );
}
