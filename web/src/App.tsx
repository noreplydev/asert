import type { ChainedCommands } from "@tiptap/core";
import { ZoomIn, ZoomOut } from "lucide-react";
import { type EditorState, NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import type { Editor as TiptapEditor } from "@tiptap/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useSetAtom, useStore } from "jotai";
import { AsciiField } from "./components/AsciiField";
import { Anchored } from "./components/Anchored";
import { type FigureAttrs, FigurePanel } from "./components/FigurePanel";
import { SideAnchor } from "./components/SideAnchor";
import { TablePanel } from "./components/TablePanel";
import { SuggestionNav } from "./components/SuggestionNav";
import { DocTab, type SaveState } from "./components/DocTab";
import { chatRoomAtom, sidebarClosedAtom } from "./lib/sidebar";
import { type BlockRange, Editor, countBlocks } from "./components/Editor";
import { InlinePrompt, type Quick } from "./components/InlinePrompt";
import { type ChatTurn, ChatPanel } from "./components/ChatPanel";
import { type Menu, MenuBar } from "./components/MenuBar";
import { streamChat, streamEdit, streamFigure } from "./lib/ai";
import { applyEdits, parseReply } from "./lib/chat";
import type { ChatMessage, EditRequest, Reference } from "./lib/protocol";
import { isFigureLine } from "./lib/figure";
import { withHtml, withImage } from "./lib/figureLine";
import { croppedSrc } from "./lib/imageFigure";
import { extractHtml, snapshotHtml } from "./lib/htmlFigure";
import { loadMargins, saveMargins } from "./lib/margins";
import { markLocked } from "./lib/lockedPages";
import { blockPages } from "./lib/pagination";
import { pageBreaks, printDocument } from "./lib/print";
import { type CellRef, canonicalize, markCell, plainText, replaceCell, serializeBlock, serializeDoc, stripFences } from "./lib/blocks";
import { type Doc, type DocSummary, saveDoc } from "./lib/documents";
import {
  type SuggestionState,
  acceptSuggestions,
  hunkBlocks,
  busyWith,
  inReview,
  lockedBy,
  suggestionsKey,
  beginRequest,
  endRequest,
  rejectSuggestions,
  restoreSuggestions,
  revealSuggestion,
  storeSuggestions,
  updateLive,
  updateProposal,
} from "./lib/suggestions";

/** The top-level block holding the cursor: where a prompt over the whole document was asked from. */
function cursorBlock(view: TiptapEditor["view"]): Element | null {
  const { $from } = view.state.selection;
  const el = $from.depth > 0 ? view.nodeDOM($from.before(1)) : null;
  return el instanceof Element ? el : null;
}

/** The first block a request works on, read before the request ends and takes its target with it. */
function requestBlock(view: TiptapEditor["view"], id: number): Element | null {
  const target = suggestionsKey.getState(view.state)?.requests.find((r) => r.id === id)?.target;
  const el = target && target.to > target.from ? view.nodeDOM(target.from) : null;
  return el instanceof Element ? el : null;
}

function toBlocks(html: string): string[] {
  const canon = canonicalize(html);
  return canon ? canon.split("\n") : [];
}

const EMPTY: SuggestionState = { hunks: [], requests: [], decks: [] };

/** Distance from the prompt's top edge to the middle of its text line. */
const WRITE_LINE_OFFSET = 22;

const WRITE_QUICK: Quick[] = [
  { label: "Continue", instruction: "Continue the text from here" },
  { label: "Summarize the above", instruction: "Write a short summary of the above" },
  { label: "List of ideas", instruction: "Write a list of ideas related to the topic" },
  { label: "Table", instruction: "Write a table that organizes the information above" },
];

const FIGURE_QUICK: Quick[] = [
  { label: "Diagram", instruction: "A diagram showing how the ideas relate" },
  { label: "Steps", instruction: "An outline of the steps in order" },
  { label: "Chart", instruction: "A chart of the data in the text" },
];

const FIGURE_EDIT_QUICK: Quick[] = [
  { label: "Simplify", instruction: "Simplify the figure: fewer elements and more white space" },
  { label: "Translate to Spanish", instruction: "Translate all the text in the figure to Spanish" },
  { label: "More color", instruction: "Use the accent color more to highlight what matters" },
];

const escapeAttr = (t: string) => t.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The document as it travels to the AI: figures as short placeholders, as their SVG is heavy and an edit never needs
 * it, and locked pages marked so they come back as they were (lockedPages.ts).
 */
function hideForAi(blocks: string[]): { lines: string[]; restore: (text: string) => string } {
  const figures: string[] = [];
  const shown = blocks.map((line) => (isFigureLine(line) ? `<figure data-ref="${figures.push(line) - 1}"></figure>` : line));
  const locked = markLocked(blocks, shown);
  const unref = (text: string) => text.replace(/<figure data-ref="(\d+)"\s*>\s*<\/figure>/g, (_, i) => figures[+i] ?? "");
  return { lines: locked.lines, restore: (text) => unref(locked.restore(text)) };
}

/** The top-level table cell holding the whole text selection, if the user selected inside one. */
function selectedCell(state: EditorState): { index: number; at: CellRef; range: { from: number; to: number } } | null {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || sel.empty) return null;
  const { $from, $to } = sel;
  for (let d = $from.depth; d > 2; d--) {
    const name = $from.node(d).type.name;
    if (name !== "tableCell" && name !== "tableHeader") continue;
    if ($from.node(1).type.name !== "table" || $to.depth < d || $to.before(d) !== $from.before(d)) return null;
    return { index: $from.index(0), at: { row: $from.index(d - 2), col: $from.index(d - 1) }, range: { from: $from.before(d), to: $from.after(d) } };
  }
  return null;
}

/** The table row holding the cursor: the table panel lines up with the row that was clicked. */
function currentRow(editor: TiptapEditor): Element | null {
  const { node } = editor.view.domAtPos(editor.state.selection.from);
  return (node instanceof Element ? node : node.parentElement)?.closest("tr") ?? null;
}

function download(name: string, type: string, data: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function fileName(title: string): string {
  return (title.trim() || "document").replace(/[\\/:*?"<>|]+/g, "-");
}

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");


/** How long the chat takes to open or close (its own fade, then the sheet's 260ms slide), plus pagination's 200ms fallback pass. */
const CHAT_SLIDE_MS = 750;
/** Two Esc presses closer than this toggle the chat. */
const DOUBLE_ESC_MS = 400;
/** Older chat turns are dropped from what the AI sees; the backend refuses more than 40. */
const MAX_CHAT_MESSAGES = 30;

/** Quiet time after the last keystroke before the document is sent. */
const SAVE_DELAY = 800;

interface Props {
  /** Mounted once per document: the workspace keys the editor by its id. */
  initial: Doc;
  /** The user's other documents, for File → Open recent. */
  docs: DocSummary[];
  /** A rename made outside the editor, in the tree; a new object each time. */
  retitled?: { title: string };
  /** A request to write this new, empty document from, sent once as it opens. */
  ask?: string;
  onAsked: () => void;
  onTitle: (title: string) => void;
  onSaved: (updatedAt: number) => void;
  onNew: () => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
  /** The tab in front: it alone answers Esc. */
  active: boolean;
  /** This document's place in the workspace's tab strip. */
  tabSlot: HTMLElement | null;
}

export default function App({ initial, docs, retitled, ask, onAsked, onTitle, onSaved, onNew, onOpen, onClose, onBusy, active, tabSlot }: Props) {
  const chatRoom = useSetAtom(chatRoomAtom);
  const [doc, setDoc] = useState<Doc>(initial);
  const [range, setRange] = useState<BlockRange | null>(null);
  /** Requests in flight; several can run at once on different blocks. */
  const [running, setRunning] = useState(0);
  const busy = running > 0;
  /** `at`: the block the failed request was made on; without one the notice follows the review (statusAnchor). */
  const [error, setErrorState] = useState<{ text: string; at: Element | null } | null>(null);
  const setError = (text: string | null, at: Element | null = null) => setErrorState(text === null ? null : { text, at });
  const [suggestions, setSuggestions] = useState<SuggestionState>(EMPTY);
  const [cursor, setCursor] = useState(0);
  const [showToolbar, setShowToolbar] = useState(true);
  const [showAscii, setShowAscii] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  // A brand-new document opens with its name to fill in; a tab restored behind others must not steal focus.
  const [startRenaming] = useState(() => active && initial.title === "" && !ask);
  const controllers = useRef(new Set<AbortController>());
  const stopAll = () => controllers.current.forEach((c) => c.abort());
  /**
   * Inline prompt position in the sheet. `refine`: the suggestion being re-edited.
   * `write`: the empty block where new text will be generated. `id` is new per opening, so each
   * prompt is a fresh element that animates in where it belongs instead of one that moves.
   */
  const [inline, setInline] = useState<{ id: number; top: number; refine: string | null; write?: number; figure?: boolean; edit?: number } | null>(null);
  const promptCount = useRef(0);
  const editorRef = useRef<TiptapEditor | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chat, setChat] = useState<ChatTurn[]>([]);
  const chatRef = useRef(chat);
  chatRef.current = chat;
  /** Every file attached in this conversation: each turn sends them all, so later questions can still read them. */
  const chatRefs = useRef<Reference[]>([]);

  const pending = suggestions.hunks.filter((h) => !h.streaming);
  const pendingByRequest = new Map<number, number>();
  for (const h of pending) pendingByRequest.set(h.requestId, (pendingByRequest.get(h.requestId) ?? 0) + 1);
  // One per AI request still under review, at the change its deck is on, in reading order.
  const revisions = suggestions.decks
    .flatMap((d) => suggestions.hunks.filter((h) => h.id === d.current))
    .sort((a, b) => a.from - b.from);

  const [save, setSave] = useState<SaveState>("saved");
  const latest = useRef(doc);
  const dirty = useRef(false);
  /** Saves run one after another, so an older one can never land after a newer one. */
  const queue = useRef(Promise.resolve());

  const flush = () => {
    if (!dirty.current) return queue.current;
    dirty.current = false;
    const { id, title, content, suggestions } = latest.current;
    setSave("saving");
    queue.current = queue.current.then(() =>
      saveDoc(id, { title, content, suggestions: suggestions ?? [] }).then(
        (updatedAt) => {
          onSaved(updatedAt);
          if (!dirty.current) setSave("saved");
        },
        (err: unknown) => {
          dirty.current = true;
          setSave("failed");
          setError(`Couldn't save the document: ${err instanceof Error ? err.message : String(err)}`);
        },
      ),
    );
    return queue.current;
  };

  useEffect(() => {
    if (doc === latest.current) return;
    latest.current = doc;
    dirty.current = true;
    setSave("unsaved");
    const timer = setTimeout(flush, SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [doc]);

  // Leaving the document (another one, or the home) sends what the timer hadn't yet.
  useEffect(() => () => void flush(), []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || save === "saving") e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save]);

  useEffect(() => onBusy(busy), [busy]);

  const [margins, setMargins] = useState(loadMargins);
  /** The drawing under a node selection, for the inspector; null when anything else is selected. */
  const [figure, setFigure] = useState<{ pos: number; attrs: FigureAttrs; locked: "request" | "review" | null } | null>(null);
  const [inTable, setInTable] = useState(false);
  useEffect(() => saveMargins(margins), [margins]);

  // The chat restacks the gutters and narrows the sheet: the block at the top of the view stays where it was.
  // Measured before the toggle renders, since by the layout effect the restack has already moved it.
  const chatPin = useRef<{ anchor: Element; offset: number } | null>(null);
  const toggleChat = (open: boolean, refocus = true) => {
    if (open === chatOpen) return;
    const view = editorRef.current?.view;
    const scroller = view?.dom.closest<HTMLElement>(".canvas");
    if (view && scroller) {
      const top = scroller.getBoundingClientRect().top;
      // Not a widget or fill line: pagination rebuilds those on every pass.
      const anchor = [...view.dom.children].find(
        (el) => !el.matches(".ProseMirror-widget, [data-page-fill]") && el.getBoundingClientRect().bottom > top,
      );
      chatPin.current = anchor ? { anchor, offset: anchor.getBoundingClientRect().top - top } : null;
    }
    if (open) chatRoom(true);
    else if (refocus) editorRef.current?.commands.focus(null, { scrollIntoView: false });
    setChatOpen(open);
  };
  useLayoutEffect(() => {
    const pin = chatPin.current;
    chatPin.current = null;
    const dom = editorRef.current?.view.dom;
    const scroller = dom?.closest<HTMLElement>(".canvas");
    if (!pin || !dom || !scroller) return;
    const { anchor, offset } = pin;
    const correct = () => {
      if (anchor.isConnected) scroller.scrollTop += anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
    };
    // Frames catch the slide; the observers catch pagination, which re-lays the sheets in a frame callback queued
    // after this one: both report before that frame paints.
    const reflow = new ResizeObserver(correct);
    reflow.observe(dom);
    const repaged = new MutationObserver(correct);
    repaged.observe(dom, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    const started = performance.now();
    const hold = () => {
      correct();
      if (performance.now() - started < CHAT_SLIDE_MS) frame = requestAnimationFrame(hold);
      else stop();
    };
    const stop = () => {
      reflow.disconnect();
      repaged.disconnect();
    };
    let frame = requestAnimationFrame(hold);
    // The reader scrolling takes over.
    const release = () => {
      cancelAnimationFrame(frame);
      stop();
    };
    scroller.addEventListener("wheel", release, { once: true, passive: true });
    scroller.addEventListener("touchmove", release, { once: true, passive: true });
    return () => {
      release();
      scroller.removeEventListener("wheel", release);
      scroller.removeEventListener("touchmove", release);
    };
  }, [chatOpen]);

  // Esc twice in quick succession toggles the chat.
  const toggleChatByKey = useEffectEvent(() => toggleChat(!chatOpen));
  useEffect(() => {
    if (!active) return;
    let last = -Infinity;
    const toggle = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat) return;
      if (e.timeStamp - last > DOUBLE_ESC_MS) return void (last = e.timeStamp);
      toggleChatByKey();
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [active]);
  // However it closes, and when its tab does.
  useEffect(() => {
    if (chatOpen) return () => chatRoom(false);
  }, [chatOpen]);
  // The sidebar and the chat never share the window. Subscribed, not read: a sidebar toggle must not render the
  // editors. Background tabs too, or theirs would be open beside the sidebar on return.
  const store = useStore();
  const yieldToSidebar = useEffectEvent(() => {
    if (chatOpen && !store.get(sidebarClosedAtom)) toggleChat(false, false);
  });
  useEffect(() => store.sub(sidebarClosedAtom, yieldToSidebar), [store]);

  /**
   * Registers a request (for AI → Stop and the running count), or refuses it when Claude is
   * already working on any of these blocks: two requests never touch the same ones.
   */
  function claim(editor: TiptapEditor, blocks: BlockRange | null): { controller: AbortController; done: () => void } | null {
    const doc = editor.state.doc;
    let from = 0;
    let to = doc.content.size;
    if (blocks) {
      from = 0;
      for (let i = 0; i < blocks.start; i++) from += doc.child(i).nodeSize;
      to = from;
      for (let i = blocks.start; i <= blocks.end; i++) to += doc.child(i).nodeSize;
    }
    if (busyWith(editor.state, from, to)) {
      setError(
        blocks
          ? "The AI is already working on this part: wait for it to finish or stop it (AI → Stop)."
          : "To ask for a change to the whole document, wait for the other requests to finish.",
      );
      return null;
    }
    const controller = new AbortController();
    controllers.current.add(controller);
    setRunning((n) => n + 1);
    setError(null);
    return {
      controller,
      done: () => {
        controllers.current.delete(controller);
        setRunning((n) => n - 1);
      },
    };
  }

  const updateDoc = (patch: Partial<Doc>) => {
    if (patch.title !== undefined) onTitle(patch.title);
    setDoc((d) => ({ ...d, ...patch, updatedAt: Date.now() }));
  };

  // The one this tab opened with was already saved, and may be older than the title it loaded.
  const appliedTitle = useRef(retitled);
  useEffect(() => {
    if (!retitled || retitled === appliedTitle.current) return;
    appliedTitle.current = retitled;
    updateDoc({ title: retitled.title });
  }, [retitled]);

  const live = editorRef.current;
  const blockCount = range && live && !live.isDestroyed && range.end < live.state.doc.childCount ? countBlocks(live.state.doc, range) : 0;
  const scope = range ? `${blockCount} ${blockCount === 1 ? "block" : "blocks"}` : "Document";

  async function requestEdit(instruction: string, refineId: string | null = null, write?: number, references: Reference[] = []) {
    const editor = editorRef.current;
    if (!editor) return;
    setInline(null);
    const view = editor.view;
    const live = () => !editor.isDestroyed;

    const origin = cursorBlock(view);
    const blocks = serializeDoc(editor.state.doc).split("\n");
    const refined = refineId ? suggestionsKey.getState(editor.state)?.hunks.find((h) => h.id === refineId) : undefined;

    // `target`: blocks of the live doc being replaced. `sent`/`sel`: what Claude sees and rewrites.
    let target: BlockRange | null;
    let sent = blocks;
    let sel: BlockRange | null;
    let before: string[];
    let after: string[];
    let cell: ReturnType<typeof selectedCell> = null;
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
    } else if ((cell = selectedCell(editor.state))) {
      // Text selected inside one cell: Claude rewrites that cell; the review still shows the whole table.
      sel = { start: cell.index, end: cell.index };
      target = sel;
      before = blocks.slice(0, cell.index);
      after = blocks.slice(cell.index + 1);
    } else {
      sel = range && range.end < blocks.length ? range : null;
      target = sel;
      before = sel ? blocks.slice(0, sel.start) : [];
      after = sel ? blocks.slice(sel.end + 1) : [];
    }

    const job = claim(editor, target);
    if (!job) return;
    const { controller } = job;

    // The block now carries the suggestion panel; a lingering selection highlight would sit on top of it.
    if (!editor.state.selection.empty) editor.commands.setTextSelection(editor.state.selection.to);

    const id = beginRequest(view, blocks, target);

    // One block per output line: only lines Claude has closed are shown, so blocks land whole.
    const hidden = hideForAi(sent);
    // Claude's reply as the blocks replacing the selection: in a cell, the whole table with that cell swapped.
    const proposed = (reply: string) =>
      cell ? [replaceCell(blocks[cell.index], cell.at, stripFences(reply))] : toBlocks(hidden.restore(stripFences(reply)));
    let shown = "";
    const onPartial = (partial: string) => {
      if (!live()) return;
      const cut = partial.lastIndexOf("\n") + 1;
      const closed = partial.slice(0, cut);
      // A cell's partial reply would show as a whole new table: its progress is the live marks alone.
      if (!cell && closed !== shown) {
        shown = closed;
        // Blocks after the selection stay out until done, so the frontier tracks Claude's progress.
        updateProposal(view, id, [...before, ...proposed(closed)], false);
      }
      // The line still open is marked over the original it rewrites; a cell's reply is all one cell.
      if (cell) updateLive(view, id, partial, cell.range);
      else updateLive(view, id, partial.slice(cut));
    };

    const request: EditRequest = cell
      ? { text: hidden.lines.map((l, i) => (i === cell!.index ? markCell(l, cell!.at) : l)).join("\n"), instruction, mode: "cell", references }
      : { text: hidden.lines.join("\n"), instruction, selection: sel, mode: write !== undefined ? "write" : "edit", references };

    try {
      const out = await streamEdit(request, onPartial, controller.signal);
      if (!live()) return;
      const result = proposed(out);
      updateProposal(view, id, [...before, ...result, ...after], true);
      endRequest(view, id, true);
      setCursor(0);
      return result;
    } catch (err) {
      const at = live() ? (requestBlock(view, id) ?? origin) : null;
      if (live()) endRequest(view, id, false);
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err), at);
    } finally {
      job.done();
    }
  }

  // Deferred: StrictMode's rehearsal mount would send it twice.
  useEffect(() => {
    if (!ask) return;
    const timer = setTimeout(async () => {
      onAsked();
      const written = await requestEdit(ask, null, 0);
      // Unless it was named meanwhile: after its own heading, or else what was asked for.
      if (!written || latest.current.title) return;
      const heading = written.find((b) => /^<h[1-3]/.test(b));
      const name = heading && new DOMParser().parseFromString(heading, "text/html").body.textContent?.trim();
      updateDoc({ title: (name || ask).slice(0, 80) });
    });
    return () => clearTimeout(timer);
  }, []);

  /** One chat turn: the reply streams into the panel, and any changes it proposes land in the document as suggestions. */
  async function requestChat(message: string, attached: Reference[] = []) {
    const editor = editorRef.current;
    if (!editor) return;
    const view = editor.view;
    const live = () => !editor.isDestroyed;
    const blocks = serializeDoc(editor.state.doc).split("\n");
    const selection = range && range.end < blocks.length ? range : null;
    const history: ChatTurn[] = [...chatRef.current, { role: "user", text: message, files: attached.map((r) => r.name) }];
    const setReply = (turn: ChatTurn) => setChat([...history, turn]);

    const job = claim(editor, null);
    if (!job) return;
    chatRefs.current = [...chatRefs.current, ...attached];
    setReply({ role: "assistant", text: "", pending: true });
    const id = beginRequest(view, blocks, null);
    const hidden = hideForAi(blocks);
    // Past replies go back as what the user saw: the prose, and how many changes it left, not the blocks themselves.
    const messages: ChatMessage[] = history.map((t) => ({
      role: t.role,
      content: [
        t.files?.length ? `[Attached: ${t.files.join(", ")}]` : "",
        t.text,
        t.changes ? `[${t.changes} proposed change(s) to the document]` : "",
      ].filter(Boolean).join("\n"),
    }));

    try {
      const out = await streamChat(
        {
          text: hidden.lines.join("\n"),
          messages: messages.slice(-MAX_CHAT_MESSAGES),
          selection,
          references: chatRefs.current,
          pages: blockPages(view) ?? undefined,
        },
        (partial) => {
          const { prose, editing } = parseReply(partial);
          setReply({ role: "assistant", text: prose, pending: true, editing });
        },
        job.controller.signal,
      );
      const { prose, edits } = parseReply(out);
      const proposal = edits.length ? applyEdits(hidden.lines, edits) : null;
      if (!live()) return;
      if (proposal) updateProposal(view, id, toBlocks(hidden.restore(proposal.join("\n"))), true);
      const changes = suggestionsKey.getState(view.state)?.hunks.filter((h) => h.requestId === id).length ?? 0;
      endRequest(view, id, changes > 0);
      if (edits.length && !proposal) {
        setReply({ role: "assistant", text: prose, note: { text: "I couldn't apply the changes to the document. Ask again.", error: true } });
      } else if (edits.length && !changes) {
        // Either the text they fell on was edited meanwhile, or they only moved empty lines, which the review treats as spacing.
        const edited = serializeDoc(editor.state.doc) !== blocks.join("\n");
        setReply({
          role: "assistant",
          text: prose,
          note: edited
            ? { text: "The document changed while I was replying, and the changes no longer fit. Ask again.", error: true }
            : { text: "No changes to review: it only moved empty lines.", error: false },
        });
      } else {
        setReply({ role: "assistant", text: prose, changes, requestId: id });
      }
    } catch (err) {
      if (live()) endRequest(view, id, false);
      const stopped = job.controller.signal.aborted;
      setReply({ role: "assistant", text: stopped ? "Stopped." : err instanceof Error ? err.message : String(err), failed: !stopped });
    } finally {
      job.done();
    }
  }

  function showChatChanges(requestId: number) {
    const view = editorRef.current?.view;
    const first = view && suggestionsKey.getState(view.state)?.hunks.find((h) => h.requestId === requestId);
    if (view && first) revealSuggestion(view, first);
  }

  const at = Math.min(cursor, Math.max(revisions.length - 1, 0));

  function navigate(delta: number) {
    const view = editorRef.current?.view;
    if (!view || !revisions.length) return;
    const next = (at + delta + revisions.length) % revisions.length;
    setCursor(next);
    revealSuggestion(view, revisions[next]);
  }

  const withView = (fn: (view: TiptapEditor["view"]) => void) => () => {
    const editor = editorRef.current;
    if (editor && !editor.isDestroyed) fn(editor.view);
  };

  /** Opens the inline prompt just under the selection (or cursor), inside the sheet. */
  /** Asks Claude to draw the selected blocks; the SVG is proposed as a new block right after them. */
  async function requestFigure(instruction: string, references: Reference[] = []) {
    const editor = editorRef.current;
    if (!editor) return;
    setInline(null);
    const view = editor.view;
    const live = () => !editor.isDestroyed;
    const blocks = serializeDoc(editor.state.doc).split("\n");
    const sel = range && range.end < blocks.length ? range : null;
    if (!sel) return;
    const job = claim(editor, sel);
    if (!job) return;
    const { controller } = job;

    if (!editor.state.selection.empty) editor.commands.setTextSelection(editor.state.selection.to);
    const id = beginRequest(view, blocks, sel, { rewrite: false, label: "Drawing", kind: "figure" });

    try {
      const out = await streamFigure({ text: hideForAi(blocks).lines.join("\n"), instruction, selection: sel, references }, () => {}, controller.signal);
      if (!live()) return;
      const html = extractHtml(out);
      const figure = html ? toBlocks(`<figure data-figure data-prompt="${escapeAttr(instruction)}" data-html="${escapeAttr(html)}"></figure>`) : [];
      if (figure.length !== 1) throw new Error("The AI didn't return a valid figure. Try asking another way.");
      updateProposal(view, id, [...blocks.slice(0, sel.end + 1), figure[0], ...blocks.slice(sel.end + 1)], true);
      endRequest(view, id, true);
      setCursor(0);
    } catch (err) {
      const at = live() ? requestBlock(view, id) : null;
      if (live()) endRequest(view, id, false);
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err), at);
    } finally {
      job.done();
    }
  }

  /** Applies inspector edits to the selected drawing, keeping it selected (a leaf's markup change is a replace). */
  function updateFigure(patch: FigureAttrs) {
    const editor = editorRef.current;
    // Styling a drawing Claude is redrawing (or whose redraw awaits review) would drop that proposal.
    if (!editor || editor.isDestroyed || !figure || figure.locked) return;
    const node = editor.state.doc.nodeAt(figure.pos);
    if (node?.type.name !== "figure") return;
    const tr = editor.state.tr.setNodeMarkup(figure.pos, undefined, { ...node.attrs, ...patch });
    tr.setSelection(NodeSelection.create(tr.doc, figure.pos));
    editor.view.dispatch(tr);
  }

  /** The prompt for revising a drawing, just under it. */
  function openFigureEdit(pos: number) {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name !== "figure") return;
    if (node.attrs.src) return void setError("The AI doesn't edit pasted images: select text to edit it.");
    if (busyWith(editor.state, pos, pos + node.nodeSize)) return void setError("The AI is already working on this part: wait for it to finish or stop it (AI → Stop).");
    if (inReview(editor.state, pos, pos + node.nodeSize)) {
      setError("This figure already has a pending suggestion: accept or reject it before asking for another.");
      return;
    }
    const page = editor.view.dom.closest(".page");
    const dom = editor.view.nodeDOM(pos);
    if (!page || !(dom instanceof HTMLElement)) return;
    // The box, not the figure: a free drawing's figure is a zero-height anchor.
    const box = dom.querySelector(".fig-box") ?? dom;
    setInline({ id: ++promptCount.current, top: box.getBoundingClientRect().bottom - page.getBoundingClientRect().top + 12, refine: null, edit: pos });
  }

  /**
   * Asks Claude to revise a drawing. The proposal replaces it like any edit, and keeps the figure's
   * size, layout and styling: only the SVG inside changes.
   */
  async function requestFigureEdit(instruction: string, pos: number, references: Reference[] = []) {
    const editor = editorRef.current;
    if (!editor) return;
    setInline(null);
    const view = editor.view;
    const live = () => !editor.isDestroyed;
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name !== "figure") return;
    const index = editor.state.doc.resolve(pos).index(0);
    const blocks = serializeDoc(editor.state.doc).split("\n");
    const old = blocks[index];
    if (!old || !isFigureLine(old)) return;
    const sel = { start: index, end: index };

    const job = claim(editor, sel);
    if (!job) return;
    const { controller } = job;

    // Off the drawing, so its bar and inspector don't sit over the proposal.
    const after = view.state.doc.resolve(pos + node.nodeSize);
    view.dispatch(view.state.tr.setSelection(Selection.near(after)));
    const id = beginRequest(view, blocks, sel, { label: "Redrawing" });

    try {
      const out = await streamFigure(
        { text: hideForAi(blocks).lines.join("\n"), instruction, selection: sel, current: (node.attrs.html as string | null) ?? (node.attrs.svg as string), references },
        () => {},
        controller.signal,
      );
      if (!live()) return;
      const html = extractHtml(out);
      // Same figure (layout, styling, prompt), new drawing; older SVG figures become HTML here.
      const revised = html ? toBlocks(withHtml(old, html)) : [];
      if (revised.length !== 1 || !isFigureLine(revised[0])) throw new Error("The AI didn't return a valid figure. Try asking another way.");
      updateProposal(view, id, [...blocks.slice(0, index), revised[0], ...blocks.slice(index + 1)], true);
      endRequest(view, id, true);
      setCursor(0);
    } catch (err) {
      const at = live() ? requestBlock(view, id) : null;
      if (live()) endRequest(view, id, false);
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err), at);
    } finally {
      job.done();
    }
  }

  /** The prompt for a drawing, under the selection it will illustrate. */
  function openFigure() {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    const { from, to, empty } = editor.state.selection;
    if (empty || !range) {
      setError("Select the text you want to turn into a figure.");
      return;
    }
    if (busyWith(editor.state, from, to)) return void setError("The AI is already working on this part: wait for it to finish or stop it (AI → Stop).");
    if (inReview(editor.state, from, to)) {
      setError("This block already has a pending suggestion: accept or reject it before asking for another.");
      return;
    }
    const page = editor.view.dom.closest(".page");
    if (!page) return;
    const below = editor.view.coordsAtPos(to).bottom;
    setInline({ id: ++promptCount.current, top: below - page.getBoundingClientRect().top + 10, refine: null, figure: true });
  }

  function askAi() {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    const selected = editor.state.selection;
    // ⌘J on a selected drawing edits the drawing, as on text it edits the text.
    if (selected instanceof NodeSelection && selected.node.type.name === "figure") return openFigureEdit(selected.from);
    const { from, to, empty, $from } = editor.state.selection;
    // On an empty line ⌘J writes there, as a double click on it does.
    if (empty && $from.depth === 1 && $from.parent.isTextblock && $from.parent.content.size === 0) return openWrite($from.index(0));
    if (!empty && busyWith(editor.state, from, to)) return void setError("The AI is already working on this part: wait for it to finish or stop it (AI → Stop).");
    if (!empty && inReview(editor.state, from, to)) {
      setError("This block already has a pending suggestion: accept or reject it before asking for another change.");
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
    if (!editor || editor.isDestroyed) return;
    const doc = editor.state.doc;
    if (block >= doc.childCount) return;
    let pos = 0;
    for (let i = 0; i < block; i++) pos += doc.child(i).nodeSize;
    if (inReview(editor.state, pos, pos + doc.child(block).nodeSize)) return;
    if (busyWith(editor.state, pos, pos + doc.child(block).nodeSize)) return void setError("The AI is already working on this part: wait for it to finish or stop it (AI → Stop).");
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
    if (!editor || editor.isDestroyed) return;
    const page = editor.view.dom.closest(".page");
    const anchor = editor.view.dom.querySelector(`[data-hunk="${CSS.escape(id)}"]`);
    // The suggestion floats over the text: the prompt goes under its card, not under its zero-height anchor.
    const widget = anchor?.querySelector(".sg-pop") ?? anchor;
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

  async function print() {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    const blocks = serializeDoc(editor.state.doc).split("\n");
    try {
      // HTML drawings print as stills: their sandboxed frames don't come along into the print page.
      const lines = await Promise.all(
        blocks.map(async (line, i) => {
          const node = editor.state.doc.child(i);
          // Printed already cropped: the print page has no stage to slide the image in.
          if (node.type.name === "figure" && node.attrs.src) return withImage(line, await croppedSrc(node.attrs.src, node.attrs.crop));
          if (node.type.name !== "figure" || !node.attrs.html) return line;
          let pos = 0;
          for (let j = 0; j < i; j++) pos += editor.state.doc.child(j).nodeSize;
          const host = (editor.view.nodeDOM(pos) as HTMLElement | null)?.querySelector(".fig-box > .fig-art.fig-html");
          if (!host) return line;
          const shot = await snapshotHtml(host, 3 * host.clientWidth);
          return withImage(line, shot.url);
        }),
      );
      printDocument(doc.title, lines, pageBreaks(editor.view.dom), margins);
    } catch (err) {
      setError(`Couldn't prepare the document for printing: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function downloadPdf() {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    try {
      // pdf-lib and the fonts are only needed here; keep them out of the app bundle.
      const { exportPdf } = await import("./lib/pdf");
      await exportPdf(doc.title, serializeDoc(editor.state.doc), margins);
    } catch (err) {
      setError(`Couldn't export the PDF: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function insertLink() {
    const url = prompt("Link URL");
    if (url) run((c) => c.extendMarkRange("link").setLink({ href: url }))();
  }

  const recent = docs
    .filter((d) => d.id !== doc.id)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 8);

  const menus: Menu[] = [
    {
      label: "File",
      items: [
        { label: "New document", disabled: busy, onSelect: onNew },
        {
          label: "Open recent",
          disabled: busy,
          empty: "No other documents",
          items: recent.map((d) => ({
            label: d.title || "Untitled document",
            onSelect: () => onOpen(d.id),
          })),
        },
        { label: "Close document", disabled: busy, onSelect: onClose },
        "sep",
        {
          label: "Download",
          items: [
            {
              label: "Web page (.html)",
              onSelect: () =>
                download(
                  `${fileName(doc.title)}.html`,
                  "text/html",
                  `<!doctype html>\n<meta charset="utf-8">\n<title>${escapeHtml(doc.title || "Document")}</title>\n${doc.content}\n`,
                ),
            },
            { label: "PDF (.pdf)", onSelect: downloadPdf },
            {
              label: "Plain text (.txt)",
              onSelect: () => download(`${fileName(doc.title)}.txt`, "text/plain", plainText(doc.content)),
            },
          ],
        },
        { label: "Export to PDF", onSelect: downloadPdf },
        { label: "Print", shortcut: "⌘P", onSelect: print },
      ],
    },
    {
      label: "Edit",
      items: [
        { label: "Undo", shortcut: "⌘Z", onSelect: run((c) => c.undo()) },
        { label: "Redo", shortcut: "⇧⌘Z", onSelect: run((c) => c.redo()) },
        "sep",
        { label: "Select all", shortcut: "⌘A", onSelect: run((c) => c.selectAll()) },
        { label: "Clear formatting", onSelect: run((c) => c.unsetAllMarks().clearNodes()) },
      ],
    },
    {
      label: "View",
      items: [
        { label: "Toolbar", checked: showToolbar, onSelect: () => setShowToolbar((v) => !v) },
        { label: "Background texture", checked: showAscii, onSelect: () => setShowAscii((v) => !v) },
        { label: "Whole pages", checked: zoomed, onSelect: () => setZoomed((v) => !v) },
      ],
    },
    {
      label: "Insert",
      items: [
        { label: "Link", shortcut: "⌘K", onSelect: insertLink },
        { label: "Horizontal line", onSelect: run((c) => c.setHorizontalRule()) },
        "sep",
        { label: "Bulleted list", onSelect: run((c) => c.toggleBulletList()) },
        { label: "Numbered list", onSelect: run((c) => c.toggleOrderedList()) },
        { label: "Checklist", onSelect: run((c) => c.toggleTaskList()) },
        "sep",
        { label: "Quote", onSelect: run((c) => c.toggleBlockquote()) },
        { label: "Code block", onSelect: run((c) => c.toggleCodeBlock()) },
        { label: "Table", onSelect: run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })) },
      ],
    },
    {
      label: "Format",
      items: [
        { label: "Normal text", onSelect: run((c) => c.setParagraph()) },
        { label: "Heading 1", onSelect: run((c) => c.setHeading({ level: 1 })) },
        { label: "Heading 2", onSelect: run((c) => c.setHeading({ level: 2 })) },
        { label: "Heading 3", onSelect: run((c) => c.setHeading({ level: 3 })) },
        "sep",
        {
          label: "Align",
          items: [
            { label: "Left", onSelect: run((c) => c.setTextAlign("left")) },
            { label: "Center", onSelect: run((c) => c.setTextAlign("center")) },
            { label: "Right", onSelect: run((c) => c.setTextAlign("right")) },
            { label: "Justify", onSelect: run((c) => c.setTextAlign("justify")) },
          ],
        },
      ],
    },
    {
      label: "AI",
      items: [
        { label: "Ask for a change", shortcut: "⌘J", onSelect: askAi },
        { label: chatOpen ? "Close chat" : "Chat with the document", shortcut: "Esc Esc", onSelect: () => toggleChat(!chatOpen) },
        { label: "Generate figure", disabled: !range, onSelect: openFigure },
        { label: "Fix spelling", onSelect: () => requestEdit("Fix spelling and grammar") },
        "sep",
        { label: "Previous revision", disabled: !revisions.length, onSelect: () => navigate(-1) },
        { label: "Next revision", disabled: !revisions.length, onSelect: () => navigate(1) },
        { label: "Accept all", disabled: !pending.length, onSelect: withView((v) => acceptSuggestions(v)) },
        { label: "Reject all", disabled: !pending.length, onSelect: withView((v) => rejectSuggestions(v)) },
        "sep",
        { label: running > 1 ? `Stop all ${running} requests` : "Stop", disabled: !busy, onSelect: stopAll },
      ],
    },
  ];

  /** Where an error notice sits: the current suggestion, else what Claude was rewriting or writing next. */
  function statusAnchor(editor: TiptapEditor): Element | null {
    const state = suggestionsKey.getState(editor.state);
    const view = editor.view;
    const hunk = revisions[Math.min(cursor, revisions.length - 1)] ?? state?.hunks[0];
    if (hunk) {
      const old = hunk.from < hunk.to ? view.nodeDOM(hunk.from) : null;
      return old instanceof Element ? old : view.dom.querySelector(`[data-hunk="${CSS.escape(hunk.id)}"]`);
    }
    const target = state?.requests.at(-1)?.target;
    if (target && target.to > target.from) {
      const el = view.nodeDOM(target.from);
      if (el instanceof Element) return el;
    }
    return view.dom.querySelector(".sg-new.streaming, .sg-writing, .sg-drawing");
  }

  return (
    <div className={chatOpen ? "app chat-open" : "app"}>

      <DocTab
        slot={tabSlot}
        title={doc.title}
        active={active}
        pending={pending.length}
        save={save}
        startRenaming={startRenaming}
        closeDisabled={busy}
        onRename={(title) => updateDoc({ title })}
        onRenamed={() => editorRef.current?.commands.focus()}
        onClose={onClose}
      />

      <div className="body">
        <main className="main">
          {showAscii && active && <AsciiField active={busy} />}
          <Editor
            key={doc.id}
            showToolbar={showToolbar}
            toolbarStart={<MenuBar menus={menus} />}
            header={
              <div className="doc-head">
                <div className="doc-left">
                  <div className="doc-meta">
                    <button
                      type="button"
                      className="doc-zoom"
                      aria-pressed={zoomed}
                      aria-label={zoomed ? "Back to full size" : "See whole pages"}
                      title={zoomed ? "Back to full size" : "See whole pages"}
                      onClick={() => setZoomed((v) => !v)}
                    >
                      {zoomed ? <ZoomIn size={12} strokeWidth={2.2} /> : <ZoomOut size={12} strokeWidth={2.2} />}
                    </button>
                  </div>
                </div>
                <div className="doc-side">
                  {/* First, so it stays at the top of the gutter whatever panel opens below it. */}
                  {revisions.length > 0 && (
                    <SuggestionNav
                      at={at}
                      total={revisions.length}
                      onPrev={() => navigate(-1)}
                      onNext={() => navigate(1)}
                      onAcceptAll={withView((v) => acceptSuggestions(v))}
                      onRejectAll={withView((v) => rejectSuggestions(v))}
                    />
                  )}
                  {figure && editorRef.current && (
                    <SideAnchor editor={editorRef.current} find={(e) => e.view.nodeDOM(figure.pos) as Element | null}>
                      <FigurePanel attrs={figure.attrs} locked={figure.locked} onChange={updateFigure} />
                    </SideAnchor>
                  )}
                  {inTable && editorRef.current && (
                    <SideAnchor editor={editorRef.current} find={currentRow}>
                      <TablePanel editor={editorRef.current} />
                    </SideAnchor>
                  )}
                </div>
              </div>
            }
            content={doc.content}
            margins={margins}
            onMargins={setMargins}
            zoomed={zoomed}
            live={active}
            onZoom={setZoomed}
            onChange={(content) => updateDoc({ content })}
            onSelection={setRange}
            onReady={(e) => {
              editorRef.current = e;
              if (!e) {
                setFigure(null);
                setInTable(false);
                return setSuggestions(EMPTY);
              }
              const syncFigure = () => {
                const sel = e.state.selection;
                const node = sel instanceof NodeSelection && sel.node.type.name === "figure" ? sel.node : null;
                const locked = node ? lockedBy(e.state, sel.from, sel.to) : null;
                setFigure((prev) =>
                  !node
                    ? null
                    : prev && prev.pos === sel.from && prev.attrs === node.attrs && prev.locked === locked
                      ? prev
                      : { pos: sel.from, attrs: node.attrs, locked },
                );
              };
              e.on("transaction", syncFigure);
              e.on("transaction", () => setInTable(e.isActive("table")));
              syncFigure();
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
            onGenerate={openFigure}
            onEditFigure={openFigureEdit}
            onError={setError}
            onRefine={refine}
            onWrite={openWrite}
            aside={
              <ChatPanel
                open={chatOpen}
                turns={chat}
                scope={scope}
                targeted={range !== null}
                busy={busy}
                pending={pendingByRequest}
                usedBytes={chatRefs.current.reduce((n, r) => n + Math.floor((r.data.length * 3) / 4), 0)}
                onSend={requestChat}
                onShowChanges={showChatChanges}
                onOpen={() => toggleChat(true)}
                onClose={() => toggleChat(false)}
              />
            }
            overlay={
              <>
                {inline && (
                  <InlinePrompt
                    key={inline.id}
                    top={inline.top}
                    scope={inline.figure || inline.edit !== undefined ? "Figure" : inline.refine ? "Suggestion" : inline.write !== undefined ? "New text" : scope}
                    targeted={inline.figure || inline.edit !== undefined || inline.refine !== null || inline.write !== undefined || range !== null}
                    placeholder={
                      inline.edit !== undefined
                        ? "What should I change in the figure?"
                        : inline.figure
                          ? "What figure should I make from this text?"
                          : inline.refine
                            ? "How should I adjust it?"
                            : inline.write !== undefined
                              ? "What should I write here?"
                              : undefined
                    }
                    quick={inline.edit !== undefined ? FIGURE_EDIT_QUICK : inline.figure ? FIGURE_QUICK : inline.write !== undefined ? WRITE_QUICK : undefined}
                    mode={inline.figure || inline.edit !== undefined ? "figure" : inline.write !== undefined ? "write" : "edit"}
                    onSubmit={(instruction, references) =>
                      inline.edit !== undefined
                        ? requestFigureEdit(instruction, inline.edit, references)
                        : inline.figure
                          ? requestFigure(instruction, references)
                          : requestEdit(instruction, inline.refine, inline.write, references)
                    }
                    onClose={closePrompt}
                  />
                )}
                {error && (
                  <Anchored editor={editorRef.current} find={(e) => (error.at?.isConnected ? error.at : statusAnchor(e))} className="right-[calc(var(--m-right)-10px)] transition-[top] duration-180 ease-[cubic-bezier(0.2,0.7,0.2,1)] max-[900px]:right-2">
                    <div className="ai-error" role="alert">
                      <span>{error.text}</span>
                      <button onMouseDown={(e) => e.preventDefault()} onClick={() => setError(null)} aria-label="Dismiss">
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
