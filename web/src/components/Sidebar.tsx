import {
  ArrowUpToLine,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  CircleArrowUp,
  CreditCard,
  FilePlus,
  FileText,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  type Dispatch,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { DocSummary, Folder } from "../lib/documents";
import { type ContextItem, ContextMenu } from "./ContextMenu";
import { DocGlyph, FolderGlyph, PanelGlyph, PersonGlyph } from "./TreeIcons";

export interface Account {
  email: string;
  plan: string;
  edits: { used: number; limit: number | null; resetsAt: string };
  documents: { limit: number | null };
  /** On free too while a payment is failing. */
  subscription: { status: string; periodEnd: string; cancelAtPeriodEnd: boolean } | null;
}

interface Props {
  /** Null while loading. */
  docs: DocSummary[] | null;
  folders: Folder[];
  openId: string | null;
  account: Account | null;
  /** The AI is working on the open document: it stays put until the request ends. */
  locked: boolean;
  /** Owned by the workspace, which also closes it to make room for the chat. */
  closed: boolean;
  setClosed: Dispatch<SetStateAction<boolean>>;
  /** Reopening as the chat closes: it waits for the chat to leave, so the sheet moves back once. */
  afterChat: boolean;
  onOpen: (id: string | null) => void;
  onNewDoc: (title: string, folderId: string | null) => void;
  onRenameDoc: (id: string, title: string) => void;
  onDeleteDoc: (id: string) => void;
  onMoveDoc: (id: string, folderId: string | null) => void;
  onNewFolder: (name: string, parentId: string | null) => void;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
  onMoveFolder: (id: string, parentId: string | null) => void;
  /** Checkout without a subscription, Stripe's portal with one. */
  onBilling: () => void;
}

type Draft = { kind: "doc" | "folder"; parentId: string | null };
type Dragged = { kind: "doc" | "folder"; id: string };
type MenuTarget = { kind: "root" } | { kind: "account" } | { kind: "doc" | "folder"; id: string };
type MenuAt = { x: number; y: number; target: MenuTarget; above?: boolean; width?: number };
/** A row the keyboard can reach: everything not hidden inside a collapsed folder. */
type Visible = { key: string; kind: "doc" | "folder"; id: string; parentId: string | null; open: boolean };

const COLLAPSED_KEY = "asert.tree.collapsed";
const CLOSED_KEY = "asert.sidebar.closed";
const EXPAND_ON_HOVER_MS = 600;

function loadCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function loadSidebarClosed(): boolean {
  try {
    return localStorage.getItem(CLOSED_KEY) === "1";
  } catch {
    return false;
  }
}

const SHORTCUT = `${navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl+"}\\`;

async function logOut() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  location.href = "/";
}

const stop = (e: MouseEvent) => e.stopPropagation();

const ICON_BTN =
  "grid size-7 cursor-pointer place-items-center rounded-[7px] border-none bg-transparent text-muted transition-colors duration-[120ms] enabled:hover:bg-sb-hover enabled:hover:text-text disabled:opacity-40";
const SECTION_BTN =
  "grid size-[22px] cursor-pointer place-items-center rounded-[6px] border-none bg-transparent text-muted enabled:hover:bg-sb-hover enabled:hover:text-text disabled:opacity-40";
const ROW = "flex h-[30px] cursor-pointer items-center rounded-[7px] py-0 pr-2 pl-0 bg-(--row) transition-colors duration-[120ms]";
const ROW_IDLE = "[--row:var(--canvas)] hover:[--row:var(--color-sb-hover)]";
const ROW_MENU = "[--row:var(--color-sb-hover)]";
// Monochrome, as Notion's: the names carry the tree, not the colours.
// The glyphs sit 3px inside their box, so 4px more puts the name about 8px from the drawn icon.
const ICON = "mr-1 grid w-5 shrink-0 place-items-center";
const CHEV = "grid size-4 shrink-0 place-items-center text-muted";
const ITEM = "outline-none [&:focus-visible>div]:shadow-[inset_0_0_0_1.5px_#0056ff]";
/** ITEM's keyboard outline, for a row the mouse picked: :focus-visible doesn't match a focus taken by a click. */
const PICKED = "shadow-[inset_0_0_0_1.5px_#0056ff]";
const LABEL = "min-w-0 truncate [&_mark]:rounded-[3px] [&_mark]:bg-[rgba(0,86,255,0.16)] [&_mark]:text-inherit";
const HINT = "mx-2 mt-1 mb-0 text-[13px] text-muted";
const keyOf = (t: MenuTarget) => ("id" in t ? `${t.kind[0]}:${t.id}` : null);
const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Case and accents don't count: "nino" finds "Niño". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** `text` with the part `query` matched wrapped in <mark>, found on the folded text and mapped back. */
function highlight(text: string, query: string): ReactNode {
  if (!query) return text;
  const starts: number[] = [];
  let folded = "";
  for (let i = 0; i < text.length; i++) {
    starts.push(folded.length);
    folded += fold(text[i]!);
  }
  const at = folded.indexOf(query);
  if (at < 0) return text;
  const from = starts.findIndex((s) => s >= at);
  let to = starts.findIndex((s) => s >= at + query.length);
  if (to < 0) to = text.length;
  return (
    <>
      {text.slice(0, from)}
      <mark>{text.slice(from, to)}</mark>
      {text.slice(to)}
    </>
  );
}

/** A row that doesn't exist yet: typing its name and Enter creates it, as the landing's empty tab does. */
function NameInput(props: { placeholder: string; initial?: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(props.initial ?? "");
  // Enter unmounts the input, and the blur that follows must not commit a second time.
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    props.onDone(name === null ? null : name.trim());
  };
  return (
    <input
      className="h-[26px] min-w-0 flex-1 rounded-[6px] border border-line-strong bg-bg px-2 py-0 [font:inherit] text-ink caret-ink outline-none placeholder:text-muted focus:border-brand"
      autoFocus
      value={value}
      placeholder={props.placeholder}
      spellCheck={false}
      onClick={stop}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(value);
        if (e.key === "Escape") finish(null);
      }}
      onBlur={() => finish(value.trim() ? value : null)}
    />
  );
}

export function Sidebar(props: Props) {
  const { docs, folders, openId, account, locked, onOpen, closed, setClosed, afterChat } = props;
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The row the mouse picked (a document double-clicked off its name, a folder right-clicked): focused and outlined as the keyboard's, so Delete acts on it. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The context menu holds the focus meanwhile; the row it opened on stays picked under it. */
  const menuOpen = useRef(false);
  const pick = (key: string) => {
    setPicked(key);
    focusRow(key);
  };
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [dropOn, setDropOn] = useState<string | null | undefined>(undefined);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [search, setSearch] = useState("");
  const tree = useRef<HTMLUListElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const accountButton = useRef<HTMLButtonElement>(null);
  const expandTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    try {
      localStorage.setItem(CLOSED_KEY, closed ? "1" : "0");
    } catch {
      // Private mode: the sidebar comes back open next visit.
    }
  }, [closed]);

  // Notion's and VS Code's chord, so hands already know it.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "\\" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      setClosed((c) => !c);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
    } catch {
      // Private mode: folders reopen next visit.
    }
  }, [collapsed]);

  const limit = account?.documents.limit ?? null;
  const editsLimit = account?.edits.limit ?? null;
  const full = limit !== null && (docs?.length ?? 0) >= limit;
  const parentOf = new Map(folders.map((f) => [f.id, f.parentId]));
  // Searching shows the matches, a matching folder's whole contents, and the folders above them, all unfolded.
  const query = fold(search.trim());
  let shownFolders: Set<string> | null = null;
  let shownDocs: Set<string> | null = null;
  if (query) {
    const parentOfFolder = new Map(folders.map((f) => [f.id, f.parentId]));
    const hit = new Set(folders.filter((f) => fold(f.name).includes(query)).map((f) => f.id));
    const insideHit = (id: string | null): boolean => !!id && (hit.has(id) || insideHit(parentOfFolder.get(id) ?? null));
    shownFolders = new Set();
    shownDocs = new Set();
    const withAncestors = (id: string | null) => {
      for (let at = id; at && !shownFolders!.has(at); at = parentOfFolder.get(at) ?? null) shownFolders!.add(at);
    };
    for (const f of folders) if (insideHit(f.id)) withAncestors(f.id);
    for (const d of docs ?? []) {
      if (fold(d.title || "Untitled").includes(query) || insideHit(d.folderId)) {
        shownDocs.add(d.id);
        withAncestors(d.folderId);
      }
    }
  }
  const childFolders = (parentId: string | null) =>
    folders.filter((f) => f.parentId === parentId && (!shownFolders || shownFolders.has(f.id)));
  const childDocs = (parentId: string | null) =>
    (docs ?? []).filter((d) => d.folderId === parentId && (!shownDocs || shownDocs.has(d.id)));
  const isOpen = (folderId: string) => !!query || !collapsed.has(folderId);

  // The open document is never hidden: opening or moving it unfolds the folders above it.
  const openFolderId = docs?.find((d) => d.id === openId)?.folderId ?? null;
  useEffect(() => {
    if (!openFolderId) return;
    setCollapsed((c) => {
      let next: Set<string> | null = null;
      for (let at: string | null = openFolderId; at; at = parentOf.get(at) ?? null) {
        if (c.has(at)) (next ??= new Set(c)).delete(at);
      }
      return next ?? c;
    });
  }, [openId, openFolderId, folders.length]);

  const setOpenFolder = (id: string, open: boolean) =>
    setCollapsed((c) => {
      if (c.has(id) !== open) return c;
      const next = new Set(c);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });

  const startDraft = (kind: Draft["kind"], parentId: string | null) => {
    if (parentId) setOpenFolder(parentId, true);
    setDraft({ kind, parentId });
  };

  const visible: Visible[] = [];
  (function walk(parentId: string | null) {
    for (const f of childFolders(parentId)) {
      const open = isOpen(f.id);
      visible.push({ key: `f:${f.id}`, kind: "folder", id: f.id, parentId, open });
      if (open) walk(f.id);
    }
    for (const d of childDocs(parentId)) visible.push({ key: `d:${d.id}`, kind: "doc", id: d.id, parentId, open: false });
  })(null);

  const tabbable = (visible.find((v) => v.key === focusKey) ?? visible.find((v) => v.key === `d:${openId}`) ?? visible[0])?.key;

  const focusRow = (key: string | undefined) => {
    if (!key) return;
    setFocusKey(key);
    tree.current?.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();
  };

  /** The WAI-ARIA tree keys, plus F2 to rename and Delete. */
  function onTreeKey(e: KeyboardEvent<HTMLUListElement>) {
    const at = visible.findIndex((v) => v.key === (e.target as HTMLElement).dataset.key);
    if (at < 0) return;
    const item = visible[at];
    const step = (i: number) => focusRow(visible[Math.max(0, Math.min(visible.length - 1, i))]?.key);
    switch (e.key) {
      case "ArrowDown":
        step(at + 1);
        break;
      case "ArrowUp":
        if (at === 0) searchField.current?.focus();
        else step(at - 1);
        break;
      case "Home":
        step(0);
        break;
      case "End":
        step(visible.length - 1);
        break;
      case "ArrowRight":
        if (item.kind !== "folder") break;
        if (!item.open) setOpenFolder(item.id, true);
        else if (visible[at + 1]?.parentId === item.id) step(at + 1);
        break;
      case "ArrowLeft":
        if (item.kind === "folder" && item.open) setOpenFolder(item.id, false);
        else if (item.parentId) focusRow(`f:${item.parentId}`);
        break;
      case "Enter":
      case " ":
        if (item.kind === "folder") setOpenFolder(item.id, !item.open);
        else if (!locked) onOpen(item.id);
        break;
      case "F2":
        setRenaming(item.id);
        break;
      case "ContextMenu":
        openMenuAtRow(item);
        break;
      case "F10":
        if (!e.shiftKey) return;
        openMenuAtRow(item);
        break;
      case "Delete":
      case "Backspace":
        if (locked) break;
        if (item.kind === "folder") props.onDeleteFolder(item.id);
        else props.onDeleteDoc(item.id);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  const anyOpen = folders.some((f) => !collapsed.has(f.id));
  const collapseAll = () => setCollapsed(new Set(folders.map((f) => f.id)));

  const openMenu = (target: MenuTarget) => (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    menuOpen.current = true;
    if (target.kind === "folder") setPicked(keyOf(target));
    setMenu({ x: e.clientX, y: e.clientY, target });
  };

  function openMenuAtRow(item: Visible) {
    const row = tree.current?.querySelector(`[data-key="${item.key}"] > div`);
    if (!row) return;
    const r = row.getBoundingClientRect();
    setMenu({ x: r.left + 24, y: r.bottom, target: { kind: item.kind, id: item.id } });
  }

  const closeMenu = (restore: boolean) => {
    const key = menu && keyOf(menu.target);
    const fromAccount = menu?.target.kind === "account";
    menuOpen.current = false;
    setMenu(null);
    // Before the item's own effect, so a rename's field or a click elsewhere still takes the focus after.
    if (key && key === picked) focusRow(key);
    if (!restore) return;
    if (key) focusRow(key);
    if (fromAccount) accountButton.current?.focus();
  };

  function openAccountMenu() {
    const r = accountButton.current!.getBoundingClientRect();
    if (menu?.target.kind === "account") return setMenu(null);
    setMenu({ x: r.left, y: r.top - 6, target: { kind: "account" }, above: true, width: r.width });
  }

  function menuTitle(target: MenuTarget): string {
    if (target.kind === "account") return account?.email ?? "";
    if (target.kind === "root") return "Your documents";
    if (target.kind === "folder") return folders.find((f) => f.id === target.id)?.name ?? "";
    return docs?.find((d) => d.id === target.id)?.title || "Untitled";
  }

  function menuItems(target: MenuTarget): ContextItem[] {
    const newDoc = (parentId: string | null): ContextItem => ({
      label: "New document",
      icon: <FilePlus size={13} />,
      hint: full && docs ? `${docs.length}/${limit}` : undefined,
      disabled: locked || full,
      onSelect: () => startDraft("doc", parentId),
    });
    const newFolder = (parentId: string | null): ContextItem => ({
      label: "New folder",
      icon: <FolderPlus size={13} />,
      disabled: locked,
      onSelect: () => startDraft("folder", parentId),
    });

    if (target.kind === "account") {
      return [
        ...(!account
          ? []
          : account.plan !== "free"
            ? [{ label: "Manage billing", icon: <CreditCard size={16} />, onSelect: props.onBilling }]
            : account.subscription
              ? [{ label: "Update payment", icon: <CreditCard size={16} />, accent: true, onSelect: props.onBilling }]
              : [{ label: "Upgrade to Pro", icon: <CircleArrowUp size={16} />, accent: true, onSelect: props.onBilling }]),
        { label: "Log out", onSelect: logOut },
      ];
    }

    if (target.kind === "root") {
      return [newDoc(null), newFolder(null), ...(anyOpen ? ["sep" as const, { label: "Collapse all", icon: <ChevronsDownUp size={13} />, onSelect: collapseAll }] : [])];
    }

    if (target.kind === "folder") {
      const folder = folders.find((f) => f.id === target.id);
      if (!folder) return [];
      return [
        newDoc(folder.id),
        newFolder(folder.id),
        "sep",
        { label: "Rename", icon: <Pencil size={13} />, hint: "F2", onSelect: () => setRenaming(folder.id) },
        ...(folder.parentId ? [{ label: "Move to top level", icon: <ArrowUpToLine size={13} />, disabled: locked, onSelect: () => props.onMoveFolder(folder.id, null) }] : []),
        "sep",
        { label: "Delete folder", icon: <Trash2 size={13} />, hint: "⌫", danger: true, disabled: locked, onSelect: () => props.onDeleteFolder(folder.id) },
      ];
    }

    const doc = docs?.find((d) => d.id === target.id);
    if (!doc) return [];
    return [
      { label: "Open", icon: <FileText size={13} />, disabled: doc.id === openId || locked, onSelect: () => onOpen(doc.id) },
      { label: "Rename", icon: <Pencil size={13} />, hint: "F2", onSelect: () => setRenaming(doc.id) },
      ...(doc.folderId ? [{ label: "Move to top level", icon: <ArrowUpToLine size={13} />, disabled: locked, onSelect: () => props.onMoveDoc(doc.id, null) }] : []),
      "sep",
      { label: "Delete", icon: <Trash2 size={13} />, hint: "⌫", danger: true, disabled: locked, onSelect: () => props.onDeleteDoc(doc.id) },
    ];
  }

  /** A folder can't go into itself or anything inside it. */
  const canDrop = (target: string | null) => {
    if (!dragged) return false;
    if (dragged.kind === "doc") return docs?.find((d) => d.id === dragged.id)?.folderId !== target;
    for (let at = target; at; at = parentOf.get(at) ?? null) if (at === dragged.id) return false;
    return parentOf.get(dragged.id) !== target;
  };

  const endHover = () => {
    window.clearTimeout(expandTimer.current);
    expandTimer.current = undefined;
  };

  /** Any row drops into the folder it sits in, so a folder's whole open subtree is its target. */
  const dropZone = (target: string | null) => ({
    onDragOver: (e: DragEvent) => {
      // Even a refused row stops here: otherwise the tree behind it reads the drop as "top level".
      e.stopPropagation();
      if (!canDrop(target)) return;
      e.preventDefault();
      if (dropOn === target) return;
      setDropOn(target);
      endHover();
      if (target && collapsed.has(target)) {
        expandTimer.current = window.setTimeout(() => setOpenFolder(target, true), EXPAND_ON_HOVER_MS);
      }
    },
    onDragLeave: (e: DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      endHover();
      setDropOn((t) => (t === target ? undefined : t));
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      endHover();
      setDropOn(undefined);
      if (!dragged || !canDrop(target)) return;
      if (dragged.kind === "doc") props.onMoveDoc(dragged.id, target);
      else props.onMoveFolder(dragged.id, target);
    },
  });

  const dragHandle = (kind: Dragged["kind"], id: string) => ({
    draggable: !locked && renaming !== id,
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.setData("text/plain", id);
      e.dataTransfer.effectAllowed = "move";
      setDragged({ kind, id });
    },
    onDragEnd: () => {
      endHover();
      setDragged(null);
      setDropOn(undefined);
    },
  });

  const treeItem = (key: string, level: number) => ({
    "data-key": key,
    "aria-level": level,
    tabIndex: key === tabbable ? 0 : -1,
    "data-picked": picked === key || undefined,
    onFocus: (e: FocusEvent) => {
      if (e.target === e.currentTarget) setFocusKey(key);
    },
    onBlur: (e: FocusEvent) => {
      if (e.target === e.currentTarget && !menuOpen.current) setPicked((p) => (p === key ? null : p));
    },
  });

  function draftRow(parentId: string | null): ReactNode {
    if (!draft || draft.parentId !== parentId) return null;
    const { kind } = draft;
    return (
      <li key="draft" role="none" className={ITEM}>
        <div className={`${ROW} ${ROW_IDLE}`}>
          <span className={CHEV} />
          <span className={ICON} aria-hidden="true">
            {kind === "doc" ? <DocGlyph /> : <FolderGlyph />}
          </span>
          <NameInput
            placeholder={kind === "doc" ? "Untitled document" : "Folder name"}
            onDone={(name) => {
              setDraft(null);
              if (kind === "doc" && name !== null) props.onNewDoc(name, parentId);
              if (kind === "folder" && name) props.onNewFolder(name, parentId);
            }}
          />
        </div>
      </li>
    );
  }

  function docRow(doc: DocSummary, level: number): ReactNode {
    const on = doc.id === openId;
    const blocked = locked && !on;
    return (
      <li
        key={doc.id}
        role="treeitem"
        aria-selected={on}
        aria-disabled={blocked || undefined}
        className={ITEM}
        {...treeItem(`d:${doc.id}`, level)}
      >
        <div
          className={`${ROW} ${on ? "[--row:var(--color-sb-selected)] text-ink" : menu && keyOf(menu.target) === `d:${doc.id}` ? ROW_MENU : ROW_IDLE} ${blocked ? "cursor-default opacity-40" : ""} ${picked === `d:${doc.id}` ? PICKED : ""}`}
          title={doc.title || "Untitled"}
          onClick={() => !blocked && onOpen(doc.id)}
          onDoubleClick={(e) => !(e.target as Element).closest("[data-name], input") && pick(`d:${doc.id}`)}
          onContextMenu={openMenu({ kind: "doc", id: doc.id })}
          {...dragHandle("doc", doc.id)}
          {...dropZone(doc.folderId)}
        >
          <span className={CHEV} />
          <span className={ICON} aria-hidden="true">
            <DocGlyph />
          </span>
          {renaming === doc.id ? (
            <NameInput
              placeholder="Untitled document"
              initial={doc.title}
              onDone={(name) => {
                setRenaming(null);
                if (name && name !== doc.title) props.onRenameDoc(doc.id, name);
                requestAnimationFrame(() => focusRow(`d:${doc.id}`));
              }}
            />
          ) : (
            <span className={`${LABEL} ${doc.title ? "" : "text-muted"}`} data-name onDoubleClick={() => setRenaming(doc.id)}>
              {highlight(doc.title || "Untitled", query)}
            </span>
          )}
        </div>
      </li>
    );
  }

  function folderRow(folder: Folder, level: number): ReactNode {
    const key = `f:${folder.id}`;
    const open = isOpen(folder.id);
    const inside = childFolders(folder.id).length + childDocs(folder.id).length;
    return (
      <li
        key={folder.id}
        role="treeitem"
        aria-expanded={open}
        aria-selected={false}
        className={ITEM}
        {...treeItem(key, level)}
      >
        <div
          className={`${ROW} ${dropOn === folder.id ? "[--row:var(--blue-soft)] shadow-[inset_0_0_0_1px_#0056ff]" : menu && keyOf(menu.target) === key ? ROW_MENU : ROW_IDLE} ${picked === key ? PICKED : ""}`}
          title={folder.name}
          // Every click toggles, a double-click's two included: a folder is renamed and picked from its menu.
          onClick={() => setOpenFolder(folder.id, !open)}
          onContextMenu={openMenu({ kind: "folder", id: folder.id })}
          {...dragHandle("folder", folder.id)}
          {...dropZone(folder.id)}
        >
          <span className={`${CHEV} ${inside ? "" : "invisible"}`} aria-hidden="true">
            <ChevronRight className={`transition-[rotate] duration-150 ease-[ease] ${open ? "rotate-90" : ""}`} size={13} strokeWidth={2} />
          </span>
          <span className={ICON} aria-hidden="true">
            <FolderGlyph />
          </span>
          {renaming === folder.id ? (
            <NameInput
              placeholder="Folder name"
              initial={folder.name}
              onDone={(name) => {
                setRenaming(null);
                if (name && name !== folder.name) props.onRenameFolder(folder.id, name);
                requestAnimationFrame(() => focusRow(key));
              }}
            />
          ) : (
            <>
              <span className={LABEL}>{highlight(folder.name, query)}</span>
              {!open && inside > 0 && <span className="ml-auto shrink-0 pl-2 text-[12px] text-muted">{inside}</span>}
            </>
          )}
        </div>
        {open && (inside > 0 || draft?.parentId === folder.id) && (
          // Each level steps in by one icon's width.
          <ul role="group" className="m-0 list-none py-0 pr-0 pl-4">
            {branch(folder.id, level + 1)}
          </ul>
        )}
      </li>
    );
  }

  function branch(parentId: string | null, level: number): ReactNode[] {
    return [
      ...childFolders(parentId).map((f) => folderRow(f, level)),
      ...childDocs(parentId).map((d) => docRow(d, level)),
      draftRow(parentId),
    ];
  }

  return (
    <>
      {closed && (
        // The close button's twin, centred in the tab strip's 40px left gutter, which widens for it (workspace.css).
        <button
          className={`${ICON_BTN} absolute top-1 left-1.5 z-40 motion-safe:animate-fade-in-late motion-reduce:transition-none`}
          onClick={() => setClosed(false)}
          aria-label="Open sidebar"
          title={`Open sidebar (${SHORTCUT})`}
        >
          <PanelGlyph size={14} strokeWidth={0.85} />
        </button>
      )}
      {/* `sb` and `closed` stay as hooks for the tab strip's inset (workspace.css). Closing slides it out whole so nothing inside reflows. */}
      <nav
        className={`sb flex h-full w-[260px] shrink-0 flex-col overflow-hidden border-r border-line bg-canvas font-sans text-[14px] font-medium tracking-[-0.01em] text-sb-text transition-[margin-left] duration-[260ms] ease-[cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:transition-none ${closed ? "closed -ml-[260px]" : ""} ${afterChat ? "after-chat delay-140" : ""}`}
        aria-label="Documents"
        inert={closed}
      >
        {/* As tall as the tab strip beside it, so both hairlines meet. */}
        <div className="flex h-9 shrink-0 items-center justify-between px-2">
          <button className={ICON_BTN} onClick={() => setClosed(true)} aria-label="Close sidebar" title={`Close sidebar (${SHORTCUT})`}>
            {/* About 1px drawn at 14px: lighter than the new-document icon beside it, a quiet control rather than an action. */}
            <PanelGlyph size={14} strokeWidth={0.85} />
          </button>
          <button
            className={ICON_BTN}
            // Home is where a new document gets its name, as on first visit.
            onClick={() => onOpen(null)}
            disabled={locked}
            aria-label="New document"
            title="New document"
          >
            <FilePlus size={16} />
          </button>
        </div>

        <label className="mx-2 mt-0.5 mb-1.5 flex h-8 shrink-0 cursor-text items-center gap-2 rounded-lg bg-sb-hover py-0 pr-1.5 pl-2.5 text-muted focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-brand">
          <Search size={14} />
          <input
            ref={searchField}
            className="h-full min-w-0 flex-1 border-none bg-transparent [font:inherit] text-ink caret-ink outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:appearance-none"
            type="search"
            value={search}
            placeholder="Search"
            aria-label="Search documents"
            spellCheck={false}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (search) setSearch("");
                else e.currentTarget.blur();
              } else if (e.key === "ArrowDown") {
                focusRow(visible[0]?.key);
              } else if (e.key === "Enter") {
                const first = visible.find((v) => v.kind === "doc");
                if (first && !locked) onOpen(first.id);
              } else return;
              e.preventDefault();
            }}
          />
          {search && (
            <button
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-[6px] border-none bg-transparent text-muted transition-colors duration-[120ms] hover:bg-[#e3e3e1] hover:text-ink"
              onClick={() => {
                setSearch("");
                searchField.current?.focus();
              }}
              aria-label="Clear search"
            >
              <X size={14} strokeWidth={2} />
            </button>
          )}
        </label>

        <div
          className={`min-h-0 flex-1 overflow-y-auto px-2 pt-0 pb-3 transition-colors duration-[120ms] ${dropOn === null ? "bg-[rgba(0,86,255,0.06)]" : ""}`} onContextMenu={openMenu({ kind: "root" })} {...dropZone(null)}>
          <div className="group/section mt-1 flex h-7 items-center justify-between py-0 pr-1 pl-2 text-[12px] font-medium tracking-normal text-muted">
            <span>Documents</span>
            <span className="flex opacity-0 transition-opacity duration-[120ms] group-hover/section:opacity-100 focus-within:opacity-100">
              <button className={SECTION_BTN} onClick={() => startDraft("folder", null)} disabled={locked} aria-label="New folder" title="New folder">
                <FolderPlus size={14} />
              </button>
              <button className={SECTION_BTN} onClick={() => startDraft("doc", null)} disabled={locked || full} aria-label="New document" title="New document">
                <Plus size={15} />
              </button>
            </span>
          </div>

          {query && !visible.length && <p className={HINT}>No documents match “{search.trim()}”.</p>}
          {docs && (
            <ul role="tree" aria-label="Documents" className="m-0 list-none p-0" ref={tree} onKeyDown={onTreeKey}>
              {branch(null, 1)}
            </ul>
          )}
          {!query && docs && !docs.length && !folders.length && !draft && <p className={HINT}>Nothing here yet.</p>}
        </div>

        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            above={menu.above}
            plain={menu.target.kind === "account"}
            minWidth={menu.width}
            title={menuTitle(menu.target)}
            items={menuItems(menu.target)}
            onClose={closeMenu}
          />
        )}

        {account && (
          <footer className="flex shrink-0 items-center gap-1 p-2">
            <button
              ref={accountButton}
              className={`flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border-none py-0 pr-2 pl-1.5 text-left transition-colors duration-[120ms] hover:bg-sb-hover focus-visible:shadow-[inset_0_0_0_1.5px_#0056ff] focus-visible:outline-none ${menu?.target.kind === "account" ? "bg-sb-hover" : "bg-transparent"}`}
              // Its own mousedown would count as "outside" the open menu and close it before the click reopened it.
              onMouseDown={(e) => menu?.target.kind === "account" && e.stopPropagation()}
              onClick={openAccountMenu}
              aria-haspopup="menu"
              aria-expanded={menu?.target.kind === "account"}
            >
              <span className="grid w-5 shrink-0 place-items-center" aria-hidden="true">
                <PersonGlyph />
              </span>
              <span className="flex min-w-0 items-baseline gap-[5px] whitespace-nowrap">
                <span className="min-w-0 overflow-hidden font-semibold text-ellipsis text-ink" title={account.email}>
                  {account.email.split("@")[0]}
                </span>
                <span className="shrink-0 text-muted">· {capitalized(account.plan)}</span>
              </span>
              <ChevronDown
                className={`shrink-0 text-muted transition-[rotate] duration-150 ease-[ease] ${menu?.target.kind === "account" ? "rotate-180" : ""}`}
                size={14}
                strokeWidth={2}
              />
            </button>
            {editsLimit !== null && <UsageRing used={account.edits.used} limit={editsLimit} resetsAt={account.edits.resetsAt} />}
          </footer>
        )}
      </nav>
    </>
  );
}

const RING_R = 7;
const RING_C = 2 * Math.PI * RING_R;

function UsageRing({ used, limit, resetsAt }: { used: number; limit: number; resetsAt: string }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const share = Math.min(1, used / limit);
  const left = Math.max(0, limit - used);
  const renews = new Date(resetsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <span
      className="grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-[120ms] hover:bg-sb-hover"
      role="meter"
      aria-label={`${left} of ${limit} AI edits left, renews ${renews}`}
      aria-valuenow={used}
      aria-valuemax={limit}
      onMouseEnter={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setAnchor(null)}
    >
      <svg className="-rotate-90" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <circle className="fill-none stroke-[#e3e3e1] stroke-[2.5]" cx="9" cy="9" r={RING_R} />
        {/* The round cap would draw a dot at zero. */}
        {used > 0 && (
          <circle
            className={`fill-none stroke-[2.5] [stroke-linecap:round] transition-[stroke-dashoffset] duration-300 ease-[ease] ${share >= 1 ? "stroke-del-rail" : "stroke-brand"}`}
            cx="9"
            cy="9"
            r={RING_R}
            strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - share)}
          />
        )}
      </svg>
      {anchor &&
        // Out to the body: the sidebar clips its overflow, and this sits past its edge.
        createPortal(
          <span
            className="pointer-events-none fixed z-50 -translate-y-1/2"
            style={{ left: anchor.right + 14, top: anchor.top + anchor.height / 2 }}
            aria-hidden="true"
          >
            <span className="inline-flex h-[26px] items-center gap-1.5 rounded-full bg-ink py-0 pr-2.5 pl-1 font-sans text-[12.5px] whitespace-nowrap text-white shadow-[0_6px_18px_rgba(0,0,0,0.14)] motion-safe:animate-nudge-in">
              <span
                className={`inline-grid h-[18px] min-w-[18px] place-items-center rounded-full px-[5px] text-[11.5px] leading-none font-bold ${left === 0 ? "bg-[#e5484d]" : "bg-brand"}`}
              >
                {left}
              </span>
              of {limit} edits left · renews {renews}
            </span>
          </span>,
          document.body,
        )}
    </span>
  );
}
