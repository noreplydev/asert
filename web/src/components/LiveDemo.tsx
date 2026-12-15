import { Extension } from "@tiptap/core";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Minus, Sparkle, TextSelect, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type CellRef, replaceCell, serializeDoc } from "../lib/blocks";
import { PROMPT } from "./InlinePrompt";
import { BarMenu, type MenuItem } from "./TablePanel";
import { extensions } from "../lib/extensions";
import { beginRequest, endRequest, foldAll, suggestionsKey, updateLive, updateProposal } from "../lib/suggestions";

/** Panels and bars beside a demo stay live to the touch, but only accepting a suggestion changes the text. */
const ReadOnly = Extension.create({
  name: "demoReadOnly",
  addProseMirrorPlugins: () => [new Plugin({ filterTransaction: (tr) => !tr.docChanged || !!tr.getMeta(suggestionsKey) })],
});

/** The editor's own extensions; pagination would size the demo as a full A4 sheet. */
export const demoExtensions = [...extensions.filter((e) => e.name !== "pagination"), ReadOnly];

export interface Script {
  /** Top-level block the AI rewrites. */
  block: number;
  /** When set, only this cell of the table at `block` is rewritten. */
  cell?: CellRef;
  /** The rewrite: the block's HTML line, or the cell's inner HTML. */
  next: string;
  /**
   * Writes into `block`, an empty line, as the app's write prompt does: a caret blinks there, the
   * prompt opens and types this request, then the new text arrives in its change card.
   */
  ask?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** App.tsx's offset from a clicked line's middle to the write prompt's top. */
const WRITE_LINE_OFFSET = 22;

/** Position of a top-level block and, for a table, of one cell inside it. */
function locate(editor: Editor, script: Script): { from: number; to: number } {
  const { doc } = editor.state;
  let pos = 0;
  for (let i = 0; i < script.block; i++) pos += doc.child(i).nodeSize;
  const node = doc.child(script.block);
  if (!script.cell) return { from: pos, to: pos + node.nodeSize };
  pos += 1;
  for (let r = 0; r < script.cell.row; r++) pos += node.child(r).nodeSize;
  const row = node.child(script.cell.row);
  pos += 1;
  for (let c = 0; c < script.cell.col; c++) pos += row.child(c).nodeSize;
  return { from: pos, to: pos + row.child(script.cell.col).nodeSize };
}

/**
 * A read-only editor that replays AI edits, one after another, through the real suggestion engine:
 * each reply strikes through the original as it streams, then the proposal waits to be folded or
 * reopened. Nothing is sent anywhere; the replies are scripted.
 *
 * `start`: "load" plays at once, "view" the first time the demo is mostly on screen.
 * `fold`: end folded to the chip, as a document reopened with a pending change.
 * `onWords`: the document's word count, on load and after every accepted change.
 * `onSelectTable`: given the editor when the table is selected (cursor in its first cell), null when
 *   it's let go, for a side panel.
 */
export function LiveDemo({
  content,
  script,
  className,
  start = "view",
  fold = false,
  onSelectTable,
  onWords,
}: {
  content: string;
  /** None: the document is shown as it is, nothing replayed. */
  script?: Script | Script[];
  className?: string;
  start?: "load" | "view";
  fold?: boolean;
  onSelectTable?: (editor: Editor | null) => void;
  onWords?: (words: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const run = useRef(0);
  // The write flow's stand-ins, as tops inside the demo: the caret on the empty line, then the prompt.
  const [caret, setCaret] = useState<{ top: number; height: number } | null>(null);
  const [prompt, setPrompt] = useState<{ top: number; text: string } | null>(null);

  // The table selected as a whole, its bar open over it; `bar` is that bar's top inside the demo.
  const [selected, setSelected] = useState(false);
  const [bar, setBar] = useState<number | null>(null);

  // A press anywhere but the table, its bar or its side panel lets go of it.
  useEffect(() => {
    if (!selected) return;
    const away = (e: MouseEvent) =>
      (e.target instanceof Element && e.target.closest(".lv table, .lv .table-bar, .side-anchor")) || setSelected(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [selected]);

  const editor = useEditor({
    extensions: demoExtensions,
    content,
    editable: false,
    editorProps: { attributes: { class: "doc-content", spellcheck: "false" } },
  });

  useEffect(() => {
    if (!editor || !onWords) return;
    const count = () => {
      const { doc } = editor.state;
      const text = doc.textBetween(0, doc.content.size, " ", " ").trim();
      onWords(text ? text.split(/\s+/).length : 0);
    };
    count();
    editor.on("update", count);
    return () => {
      editor.off("update", count);
    };
  }, [editor]);

  // Re-measured whenever the text above can reflow: fonts landing, margins dragged, the window resized.
  useLayoutEffect(() => {
    const el = box.current;
    if (!selected || !el || !editor) return setBar(null);
    const place = () => {
      const table = el.querySelector("table");
      setBar(table ? table.getBoundingClientRect().top - el.getBoundingClientRect().top : null);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    editor.on("transaction", place);
    void document.fonts.ready.then(place);
    return () => {
      ro.disconnect();
      editor.off("transaction", place);
    };
  }, [selected, editor]);

  // The app's panels read the table from the cursor: put it in the first cell, as a click would.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (!selected) return onSelectTable?.(null);
    let at = -1;
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.type.name === "table") at = pos;
      return at < 0;
    });
    if (at < 0) return;
    // table > row > cell > paragraph, then its text.
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at + 4)));
    onSelectTable?.(editor);
  }, [selected, editor]);

  /** The app's write flow on an empty line: caret, prompt typing the request, then the new text's card. */
  async function write(script: Script, live: () => boolean): Promise<boolean> {
    const view = editor!.view;
    const el = box.current!;
    const line = (view.nodeDOM(locate(editor!, script).from) as HTMLElement).getBoundingClientRect();
    const top = line.top - el.getBoundingClientRect().top;

    setCaret({ top, height: line.height });
    await sleep(1600);
    setCaret(null);
    if (!live()) return false;
    // Where the app opens it: centred on the clicked line, less the prompt's own text offset.
    const at = top + line.height / 2 - WRITE_LINE_OFFSET;
    for (let i = 0; i <= script.ask!.length; i++) {
      if (!live()) return (setPrompt(null), false);
      setPrompt({ top: at, text: script.ask!.slice(0, i) });
      await sleep(i ? 28 : 500);
    }
    await sleep(600);
    setPrompt(null);
    if (!live()) return false;

    const blocks = serializeDoc(view.state.doc).split("\n");
    const before = blocks.slice(0, script.block);
    const after = blocks.slice(script.block + 1);
    // Straight to the change card, its words revealing one by one as they're written: no separate
    // "Writing" stage before it.
    const id = beginRequest(view, blocks, { start: script.block, end: script.block });
    updateProposal(view, id, [...before, script.next, ...after], true);
    endRequest(view, id, true);
    return true;
  }

  /** One scripted edit, start to proposal; false when the demo was cancelled midway. */
  async function edit(script: Script, live: () => boolean): Promise<boolean> {
    if (script.ask) return write(script, live);
    const view = editor!.view;
    const target = locate(editor!, script);
    const blocks = serializeDoc(view.state.doc).split("\n");
    const id = beginRequest(view, blocks, { start: script.block, end: script.block });
    await sleep(400);

    // The reply streams word by word, marked over the original as it arrives.
    const words = new globalThis.DOMParser().parseFromString(script.next, "text/html").body.textContent!.split(/\s+/).filter(Boolean);
    for (let i = 1; i <= words.length; i++) {
      if (!live()) return (endRequest(view, id, false), false);
      const partial = `<p>${words.slice(0, i).join(" ")} `;
      if (script.cell) updateLive(view, id, partial, target);
      else updateLive(view, id, partial);
      await sleep(120);
    }
    if (!live()) return (endRequest(view, id, false), false);

    const replaced = script.cell ? replaceCell(blocks[script.block], script.cell, script.next) : script.next;
    updateProposal(view, id, [...blocks.slice(0, script.block), replaced, ...blocks.slice(script.block + 1)], true);
    endRequest(view, id, true);
    return true;
  }

  async function play() {
    if (!editor || editor.isDestroyed) return;
    const me = ++run.current;
    const live = () => run.current === me && !editor.isDestroyed;
    // Folding each proposal as it lands keeps its card from covering the next edit.
    for (const s of script === undefined ? [] : Array.isArray(script) ? script : [script]) {
      if (!(await edit(s, live))) return;
      if (fold) foldAll(editor.view);
    }
  }

  useEffect(() => {
    const el = box.current;
    if (!el || !editor) return;
    const cancel = () => {
      run.current++;
    };
    if (start === "load") {
      void play();
      return cancel;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          io.disconnect();
          void play();
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancel();
    };
  }, [editor]);

  return (
    <div
      ref={box}
      // On the box, not the table: ProseMirror redraws the table's own element and would drop a class.
      className={`lv ${selected ? "table-on" : ""} ${className ?? ""}`}
      // Edit is shown as in the editor but stopped before its own listener, keyboard activation
      // included: there's no prompt here to refine with. Hide, Reject and Accept work.
      onClickCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest(".sg-actions .sg-refine")) {
          e.preventDefault();
          e.stopPropagation();
        }
        // A click in a table opens the editor's table bar over it, as in the app (read-only here).
        if (target.closest("table") && !target.closest(".sg-new")) setSelected(true);
      }}
    >
      <EditorContent editor={editor} />
      {selected && bar !== null && <TableBar top={bar} />}
      {caret && <span className="lv-caret" style={caret} aria-hidden="true" />}
      {prompt && <DemoPrompt top={prompt.top} text={prompt.text} />}
    </div>
  );
}

/** The editor's table bar (TablePanel's TableBubble), drawn with its classes and menus; nothing in it acts. */
function TableBar({ top }: { top: number }) {
  const [menu, setMenu] = useState<"row" | "col" | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // As the app's bar: a press outside it or Escape closes the open menu.
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => ref.current?.contains(e.target as Node) || setMenu(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const item = (icon: MenuItem["icon"], label: string, del?: boolean): MenuItem => ({ icon, label, del, run: () => setMenu(null) });
  return (
    <div className="anchored table-anchor" style={{ top }}>
      <div className="fig-bar table-bar" ref={ref}>
        <button type="button" className="fig-edit" tabIndex={-1}>
          <Sparkle size={13} fill="currentColor" strokeWidth={0} />
          <span>Edit</span>
        </button>
        <span className="fig-sep" />
        <BarMenu
          label="Row"
          open={menu === "row"}
          onToggle={() => setMenu(menu === "row" ? null : "row")}
          items={[item(ArrowUp, "Insert row above"), item(ArrowDown, "Insert row below"), item(Minus, "Delete row", true)]}
        />
        <BarMenu
          label="Column"
          open={menu === "col"}
          onToggle={() => setMenu(menu === "col" ? null : "col")}
          items={[item(ArrowLeft, "Insert column left"), item(ArrowRight, "Insert column right"), item(Minus, "Delete column", true)]}
        />
        <span className="fig-sep" />
        <button type="button" className="not-disabled:hover:bg-[#3a1210] not-disabled:hover:text-[#ff8a80]" tabIndex={-1} aria-label="Delete table">
          <Trash2 size={14} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

export interface DemoPromptProps {
  top: number;
  text: string;
  mode?: "edit" | "write" | "figure";
  scope?: string;
  placeholder?: string;
}

/** The app's InlinePrompt, drawn with its classes, typing on its own. */
export function DemoPrompt({ top, text, mode = "write", scope = "New text", placeholder = "What should I write here?" }: DemoPromptProps) {
  return (
    <div className={PROMPT.root(mode, true)} style={{ top }} aria-hidden="true">
      <div className={PROMPT.input}>
        <textarea className={PROMPT.textarea} rows={1} value={text} placeholder={placeholder} readOnly tabIndex={-1} />
      </div>
      <div className={PROMPT.foot}>
        <span className={PROMPT.scope(true)}>
          <TextSelect size={12} strokeWidth={1.75} />
          {scope}
        </span>
        <span className={PROMPT.spacer} />
        <button type="button" className={PROMPT.send} disabled={!text} tabIndex={-1}>
          <ArrowUp size={16} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
