import type { ChainedCommands } from "@tiptap/core";
import { Plus, X } from "lucide-react";
import type { Editor as TiptapEditor } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { AsciiField } from "./components/AsciiField";
import { Anchored } from "./components/Anchored";
import { SuggestionNav } from "./components/SuggestionNav";
import { TitleField } from "./components/TitleField";
import { type BlockRange, Editor, countBlocks } from "./components/Editor";
import { InlinePrompt, type Quick } from "./components/InlinePrompt";
import { type Menu, MenuBar } from "./components/MenuBar";
import { streamEdit } from "./lib/ai";
import { loadMargins, saveMargins } from "./lib/margins";
import { pageBreaks, printDocument } from "./lib/print";
import { canonicalize, plainText, serializeBlock, serializeDoc, stripFences } from "./lib/blocks";
import { type Doc, createDoc, getDoc, listDocs, loadDoc, loadTabs, saveDoc, saveTabs } from "./lib/storage";
import {
  type SuggestionState,
  acceptSuggestions,
  hunkBlocks,
  inReview,
  suggestionsKey,
  beginRequest,
  endRequest,
  rejectSuggestions,
  restoreSuggestions,
  revealSuggestion,
  storeSuggestions,
  updateProposal,
} from "./lib/suggestions";

function toBlocks(html: string): string[] {
  const canon = canonicalize(html);
  return canon ? canon.split("\n") : [];
}

function wordCount(html: string): number {
  const text = plainText(html).trim();
  return text ? text.split(/\s+/).length : 0;
}

const EMPTY: SuggestionState = { hunks: [], request: null };

/** Distance from the prompt's top edge to the middle of its text line. */
const WRITE_LINE_OFFSET = 22;

const WRITE_QUICK: Quick[] = [
  { label: "Continuar", instruction: "Continúa el texto desde aquí" },
  { label: "Resumir lo anterior", instruction: "Escribe un resumen breve de lo anterior" },
  { label: "Lista de ideas", instruction: "Escribe una lista de ideas relacionadas con el tema" },
];

function download(name: string, type: string, data: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function fileName(title: string): string {
  return (title.trim() || "documento").replace(/[\\/:*?"<>|]+/g, "-");
}

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export default function App() {
  const [doc, setDoc] = useState<Doc>(loadDoc);
  const [tabs, setTabs] = useState<string[]>(() => loadTabs(doc.id));
  const [range, setRange] = useState<BlockRange | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionState>(EMPTY);
  const [cursor, setCursor] = useState(0);
  const [showToolbar, setShowToolbar] = useState(true);
  const [showAscii, setShowAscii] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  /**
   * Inline prompt position in the sheet. `refine`: the suggestion being re-edited.
   * `write`: the empty block where new text will be generated. `id` is new per opening, so each
   * prompt is a fresh element that animates in where it belongs instead of one that moves.
   */
  const [inline, setInline] = useState<{ id: number; top: number; refine: string | null; write?: number } | null>(null);
  const promptCount = useRef(0);
  const editorRef = useRef<TiptapEditor | null>(null);

  const pending = suggestions.hunks.filter((h) => !h.streaming);

  useEffect(() => saveDoc(doc), [doc]);
  useEffect(() => saveTabs(tabs), [tabs]);

  const [margins, setMargins] = useState(loadMargins);
  useEffect(() => saveMargins(margins), [margins]);

  // With no status chip, Esc is how a running request is stopped (also IA → Detener).
  useEffect(() => {
    if (!busy) return;
    const stop = (e: KeyboardEvent) => {
      if (e.key === "Escape") abortRef.current?.abort();
    };
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, [busy]);

  const updateDoc = (patch: Partial<Doc>) => setDoc((d) => ({ ...d, ...patch, updatedAt: Date.now() }));

  const live = editorRef.current;
  const blockCount = range && live && !live.isDestroyed && range.end < live.state.doc.childCount ? countBlocks(live.state.doc, range) : 0;
  const scope = range ? `${blockCount} ${blockCount === 1 ? "bloque" : "bloques"}` : "Documento";

  async function requestEdit(instruction: string, refineId: string | null = null, write?: number) {
    const editor = editorRef.current;
    if (!editor || busy) return;
    setInline(null);
    const view = editor.view;
    const live = () => !editor.isDestroyed;

    const blocks = serializeDoc(editor.state.doc).split("\n");
    const refined = refineId ? suggestionsKey.getState(editor.state)?.hunks.find((h) => h.id === refineId) : undefined;

    // `target`: blocks of the live doc being replaced. `sent`/`sel`: what Claude sees and rewrites.
    let target: BlockRange | null;
    let sent = blocks;
    let sel: BlockRange | null;
    let before: string[];
    let after: string[];
    if (write !== undefined && write < blocks.length) {
      sel = { start: write, end: write };
      target = sel;
      before = blocks.slice(0, write);
      after = blocks.slice(write + 1);
    } else if (refined) {
      // Refining edits the proposal, not the original: Claude gets the suggestion in place,
      // and the result is still diffed against the user's text.
      const { start, count } = hunkBlocks(editor.state, refined);
      before = blocks.slice(0, start);
      after = blocks.slice(start + count);
      sent = [...before, ...refined.after, ...after];
      sel = { start, end: start + refined.after.length - 1 };
      target = { start, end: start + count - 1 };
      rejectSuggestions(view, [refined.id]);
    } else {
      sel = range && range.end < blocks.length ? range : null;
      target = sel;
      before = sel ? blocks.slice(0, sel.start) : [];
      after = sel ? blocks.slice(sel.end + 1) : [];
    }

    // The block now carries the suggestion panel; a lingering selection highlight would sit on top of it.
    if (!editor.state.selection.empty) editor.commands.setTextSelection(editor.state.selection.to);

    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setBusy(true);
    beginRequest(view, blocks, target);

    // One block per output line: only lines Claude has closed are shown, so blocks land whole.
    let shown = "";
    const onPartial = (partial: string) => {
      const closed = partial.slice(0, partial.lastIndexOf("\n") + 1);
      if (closed === shown || !live()) return;
      shown = closed;
      // Blocks after the selection stay out until done, so the frontier tracks Claude's progress.
      updateProposal(view, [...before, ...toBlocks(stripFences(closed))], false);
    };

    try {
      const out = await streamEdit({ text: sent.join("\n"), instruction, selection: sel, mode: write !== undefined ? "write" : "edit" }, onPartial, controller.signal);
      if (!live()) return;
      updateProposal(view, [...before, ...toBlocks(stripFences(out)), ...after], true);
      endRequest(view, true);
      setCursor(0);
    } catch (err) {
      if (live()) endRequest(view, false);
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  const at = Math.min(cursor, Math.max(pending.length - 1, 0));

  function navigate(delta: number) {
    const view = editorRef.current?.view;
    if (!view || !pending.length) return;
    const next = (at + delta + pending.length) % pending.length;
    setCursor(next);
    revealSuggestion(view, pending[next]);
  }

  const withView = (fn: (view: TiptapEditor["view"]) => void) => () => {
    const editor = editorRef.current;
    if (editor && !editor.isDestroyed) fn(editor.view);
  };

  /** Opens the inline prompt just under the selection (or cursor), inside the sheet. */
  function askAi() {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || busy) return;
    const { from, to, empty } = editor.state.selection;
    if (!empty && inReview(editor.state, from, to)) {
      setError("Este bloque ya tiene una sugerencia pendiente: acéptala o recházala antes de pedir otro cambio.");
      return;
    }
    const page = editor.view.dom.closest(".page");
    if (!page) return;
    const below = editor.view.coordsAtPos(editor.state.selection.to).bottom;
    setInline({ id: ++promptCount.current, top: below - page.getBoundingClientRect().top + 10, refine: null });
  }

  /** Opens the prompt on an empty block to have Claude write something new there. */
  function openWrite(block: number) {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || busy) return;
    const doc = editor.state.doc;
    if (block >= doc.childCount) return;
    let pos = 0;
    for (let i = 0; i < block; i++) pos += doc.child(i).nodeSize;
    if (inReview(editor.state, pos, pos + doc.child(block).nodeSize)) return;
    // By position, not DOM index: suggestion and page-gap widgets sit between the blocks.
    const node = editor.view.nodeDOM(pos);
    const page = editor.view.dom.closest(".page");
    if (!(node instanceof HTMLElement) || !page) return;
    // Over the clicked line itself, so the prompt's text sits where the new text will go.
    const line = node.getBoundingClientRect();
    setInline({ id: ++promptCount.current, top: line.top + line.height / 2 - page.getBoundingClientRect().top - WRITE_LINE_OFFSET, refine: null, write: block });
  }

  /** Opens the prompt under a suggestion to ask Claude for another pass on it. */
  function refine(id: string) {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || busy) return;
    const page = editor.view.dom.closest(".page");
    const widget = editor.view.dom.querySelector(`[data-hunk="${CSS.escape(id)}"]`);
    if (!page || !widget) return;
    setInline({ id: ++promptCount.current, top: widget.getBoundingClientRect().bottom - page.getBoundingClientRect().top + 4, refine: id });
  }

  function closePrompt() {
    setInline(null);
    editorRef.current?.commands.focus();
  }

  const run = (fn: (c: ChainedCommands) => ChainedCommands) => () => {
    const editor = editorRef.current;
    if (editor && !editor.isDestroyed) fn(editor.chain().focus()).run();
  };

  /** Shows a document, opening it as the last tab if it isn't open yet. */
  function switchTo(next: Doc) {
    setTabs((t) => (t.includes(next.id) ? t : [...t, next.id]));
    setDoc(next);
    setRange(null);
    setInline(null);
  }

  function openTab(id: string) {
    if (id === doc.id) return;
    const next = getDoc(id);
    if (next) switchTo(next);
  }

  /** Closing the active tab moves to its right neighbour, or the left one at the end. */
  function closeTab(id: string) {
    if (tabs.length < 2) return;
    const i = tabs.indexOf(id);
    const rest = tabs.filter((t) => t !== id);
    setTabs(rest);
    if (id === doc.id) {
      const next = getDoc(rest[Math.min(i, rest.length - 1)]);
      if (next) switchTo(next);
    }
  }

  function print() {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    printDocument(doc.title, serializeDoc(editor.state.doc).split("\n"), pageBreaks(editor.view.dom), margins);
  }

  async function downloadPdf() {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    try {
      // pdf-lib and the fonts are only needed here; keep them out of the app bundle.
      const { exportPdf } = await import("./lib/pdf");
      await exportPdf(doc.title, serializeDoc(editor.state.doc), margins);
    } catch (err) {
      setError(`No se pudo exportar el PDF: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function insertLink() {
    const url = prompt("URL del enlace");
    if (url) run((c) => c.extendMarkRange("link").setLink({ href: url }))();
  }

  const titles = new Map(listDocs().map((d) => [d.id, d.title]));
  const recent = listDocs()
    .filter((d) => d.id !== doc.id)
    .slice(0, 8);

  const menus: Menu[] = [
    {
      label: "Archivo",
      items: [
        { label: "Nuevo documento", disabled: busy, onSelect: () => switchTo(createDoc()) },
        {
          label: "Abrir reciente",
          disabled: busy,
          empty: "No hay otros documentos",
          items: recent.map((d) => ({
            label: d.title || "Sin título",
            onSelect: () => {
              const full = getDoc(d.id);
              if (full) switchTo(full);
            },
          })),
        },
        "sep",
        {
          label: "Descargar",
          items: [
            {
              label: "Página web (.html)",
              onSelect: () =>
                download(
                  `${fileName(doc.title)}.html`,
                  "text/html",
                  `<!doctype html>\n<meta charset="utf-8">\n<title>${escapeHtml(doc.title || "Documento")}</title>\n${doc.content}\n`,
                ),
            },
            { label: "PDF (.pdf)", onSelect: downloadPdf },
            {
              label: "Texto sin formato (.txt)",
              onSelect: () => download(`${fileName(doc.title)}.txt`, "text/plain", plainText(doc.content)),
            },
          ],
        },
        { label: "Exportar a PDF", onSelect: downloadPdf },
        { label: "Imprimir", shortcut: "⌘P", onSelect: print },
      ],
    },
    {
      label: "Editar",
      items: [
        { label: "Deshacer", shortcut: "⌘Z", onSelect: run((c) => c.undo()) },
        { label: "Rehacer", shortcut: "⇧⌘Z", onSelect: run((c) => c.redo()) },
        "sep",
        { label: "Seleccionar todo", shortcut: "⌘A", onSelect: run((c) => c.selectAll()) },
        { label: "Borrar formato", onSelect: run((c) => c.unsetAllMarks().clearNodes()) },
      ],
    },
    {
      label: "Ver",
      items: [
        { label: "Barra de herramientas", checked: showToolbar, onSelect: () => setShowToolbar((v) => !v) },
        { label: "Textura de fondo", checked: showAscii, onSelect: () => setShowAscii((v) => !v) },
      ],
    },
    {
      label: "Insertar",
      items: [
        { label: "Enlace", shortcut: "⌘K", onSelect: insertLink },
        { label: "Línea horizontal", onSelect: run((c) => c.setHorizontalRule()) },
        "sep",
        { label: "Lista con viñetas", onSelect: run((c) => c.toggleBulletList()) },
        { label: "Lista numerada", onSelect: run((c) => c.toggleOrderedList()) },
        { label: "Lista de tareas", onSelect: run((c) => c.toggleTaskList()) },
        "sep",
        { label: "Cita", onSelect: run((c) => c.toggleBlockquote()) },
        { label: "Bloque de código", onSelect: run((c) => c.toggleCodeBlock()) },
      ],
    },
    {
      label: "Formato",
      items: [
        {
          label: "Estilo de párrafo",
          items: [
            { label: "Texto normal", onSelect: run((c) => c.setParagraph()) },
            { label: "Título 1", onSelect: run((c) => c.setHeading({ level: 1 })) },
            { label: "Título 2", onSelect: run((c) => c.setHeading({ level: 2 })) },
            { label: "Título 3", onSelect: run((c) => c.setHeading({ level: 3 })) },
          ],
        },
        {
          label: "Alinear",
          items: [
            { label: "Izquierda", onSelect: run((c) => c.setTextAlign("left")) },
            { label: "Centro", onSelect: run((c) => c.setTextAlign("center")) },
            { label: "Derecha", onSelect: run((c) => c.setTextAlign("right")) },
            { label: "Justificado", onSelect: run((c) => c.setTextAlign("justify")) },
          ],
        },
        "sep",
        { label: "Negrita", shortcut: "⌘B", onSelect: run((c) => c.toggleBold()) },
        { label: "Cursiva", shortcut: "⌘I", onSelect: run((c) => c.toggleItalic()) },
        { label: "Subrayado", shortcut: "⌘U", onSelect: run((c) => c.toggleUnderline()) },
        { label: "Tachado", onSelect: run((c) => c.toggleStrike()) },
      ],
    },
    {
      label: "IA",
      items: [
        { label: "Pedir un cambio", shortcut: "⌘J", disabled: busy, onSelect: askAi },
        { label: "Corregir ortografía", disabled: busy, onSelect: () => requestEdit("Corrige ortografía y gramática") },
        "sep",
        { label: "Sugerencia anterior", disabled: !pending.length, onSelect: () => navigate(-1) },
        { label: "Siguiente sugerencia", disabled: !pending.length, onSelect: () => navigate(1) },
        { label: "Aceptar todas", disabled: !pending.length, onSelect: withView((v) => acceptSuggestions(v)) },
        { label: "Rechazar todas", disabled: !pending.length, onSelect: withView((v) => rejectSuggestions(v)) },
        "sep",
        { label: "Detener", shortcut: "Esc", disabled: !busy, onSelect: () => abortRef.current?.abort() },
      ],
    },
  ];

  /** Where an error notice sits: the current suggestion, else what Claude was rewriting or writing next. */
  function statusAnchor(editor: TiptapEditor): Element | null {
    const state = suggestionsKey.getState(editor.state);
    const view = editor.view;
    const ready = state?.hunks.filter((h) => !h.streaming) ?? [];
    const hunk = ready[Math.min(cursor, ready.length - 1)] ?? state?.hunks[0];
    if (hunk) {
      const old = hunk.from < hunk.to ? view.nodeDOM(hunk.from) : null;
      return old instanceof Element ? old : view.dom.querySelector(`[data-hunk="${CSS.escape(hunk.id)}"]`);
    }
    const target = state?.request?.target;
    if (target && target.to > target.from) {
      const el = view.nodeDOM(target.from);
      if (el instanceof Element) return el;
    }
    return view.dom.querySelector(".sg-new.streaming, .sg-writing");
  }

  return (
    <div className="app">
      <header className="brandbar">
        <MenuBar menus={menus} />
      </header>

      <div className="tabbar">
        {tabs.map((id) => {
          const active = id === doc.id;
          const title = active ? doc.title : (titles.get(id) ?? "");
          return (
            <div
              key={id}
              className={`tab ${active ? "active" : ""} ${busy && !active ? "locked" : ""}`}
              onMouseDown={(e) => {
                // Middle click closes, as in browsers.
                if (e.button === 1) {
                  e.preventDefault();
                  if (!busy) closeTab(id);
                }
              }}
            >
              {active ? (
                <TitleField
                  value={doc.title}
                  onChange={(title) => updateDoc({ title })}
                  onDone={() => editorRef.current?.commands.focus("start")}
                />
              ) : (
                <button className="tab-open" title={title || undefined} disabled={busy} onClick={() => openTab(id)}>
                  {title || <span className="tab-untitled">Documento sin título</span>}
                </button>
              )}
              {tabs.length > 1 && (
                <button
                  className="tab-close"
                  title="Cerrar pestaña"
                  aria-label={`Cerrar ${title || "Documento sin título"}`}
                  disabled={busy}
                  onClick={() => closeTab(id)}
                >
                  <X size={13} strokeWidth={1.75} />
                </button>
              )}
            </div>
          );
        })}
        <button
          className="tab-new"
          title="Nuevo documento"
          aria-label="Nuevo documento"
          disabled={busy}
          onClick={() => switchTo(createDoc())}
        >
          <Plus size={15} strokeWidth={1.75} />
        </button>
      </div>

      <div className="body">
        <main className="main">
          {showAscii && <AsciiField active={busy} />}
          <Editor
            key={doc.id}
            showToolbar={showToolbar}
            header={
              <>
                <div className="doc-side">
                  <div className="doc-meta">
                    <span>{wordCount(doc.content)} palabras</span>
                    <span className="dot" />
                    <span>Guardado</span>
                  </div>
                  {pending.length > 0 && (
                    <SuggestionNav
                      at={at}
                      total={pending.length}
                      onPrev={() => navigate(-1)}
                      onNext={() => navigate(1)}
                      onAcceptAll={withView((v) => acceptSuggestions(v))}
                      onRejectAll={withView((v) => rejectSuggestions(v))}
                    />
                  )}
                </div>
              </>
            }
            content={doc.content}
            margins={margins}
            onMargins={setMargins}
            onChange={(content) => updateDoc({ content })}
            onSelection={setRange}
            onReady={(e) => {
              editorRef.current = e;
              if (!e) return setSuggestions(EMPTY);
              if (doc.suggestions?.length) {
                restoreSuggestions(e.view, doc.suggestions, serializeDoc(e.state.doc).split("\n"));
              }
            }}
            onSuggestions={(state) => {
              setSuggestions(state);
              const e = editorRef.current;
              if (!e || e.isDestroyed) return;
              const stored = storeSuggestions(e.state, serializeBlock);
              // The editor captured this callback when it mounted, so `doc.id` is the doc it belongs to.
              const owner = doc.id;
              setDoc((d) =>
                d.id !== owner || JSON.stringify(d.suggestions ?? []) === JSON.stringify(stored) ? d : { ...d, suggestions: stored },
              );
            }}
            onAskAi={askAi}
            onRefine={refine}
            onWrite={openWrite}
            overlay={
              <>
                {inline && (
                  <InlinePrompt
                    key={inline.id}
                    top={inline.top}
                    scope={inline.refine ? "Sugerencia" : inline.write !== undefined ? "Texto nuevo" : scope}
                    targeted={inline.refine !== null || inline.write !== undefined || range !== null}
                    placeholder={
                      inline.refine ? "¿Cómo la ajusto?" : inline.write !== undefined ? "¿Qué escribo aquí?" : undefined
                    }
                    quick={inline.write !== undefined ? WRITE_QUICK : undefined}
                    mode={inline.write !== undefined ? "write" : "edit"}
                    onSubmit={(instruction) => requestEdit(instruction, inline.refine, inline.write)}
                    onClose={closePrompt}
                  />
                )}
                {error && (
                  <Anchored editor={editorRef.current} find={statusAnchor} className="status-anchor">
                    <div className="ai-error" role="alert">
                      <span>{error}</span>
                      <button onMouseDown={(e) => e.preventDefault()} onClick={() => setError(null)} aria-label="Cerrar">
                        ✕
                      </button>
                    </div>
                  </Anchored>
                )}
              </>
            }
          />
        </main>
      </div>

    </div>
  );
}
