import {
  ArrowUpToLine,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  CircleArrowUp,
  FilePlus,
  FileText,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import {
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { DocSummary, Folder } from "../lib/documents";
import { type ContextItem, ContextMenu } from "./ContextMenu";
import { DocGlyph, FolderGlyph, PanelGlyph, PersonGlyph } from "./TreeIcons";
import "./Sidebar.css";

export interface Account {
  email: string;
  plan: string;
  edits: { used: number; limit: number | null };
  documents: { limit: number | null };
}

interface Props {
  /** Null while loading. */
  docs: DocSummary[] | null;
  folders: Folder[];
  openId: string | null;
  account: Account | null;
  /** The AI is working on the open document: it stays put until the request ends. */
  locked: boolean;
  onOpen: (id: string | null) => void;
  onNewDoc: (title: string, folderId: string | null) => void;
  onDeleteDoc: (id: string) => void;
  onMoveDoc: (id: string, folderId: string | null) => void;
  onNewFolder: (name: string, parentId: string | null) => void;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
  onMoveFolder: (id: string, parentId: string | null) => void;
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

function loadClosed(): boolean {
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
      className="sb-name"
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
  const { docs, folders, openId, account, locked, onOpen } = props;
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [dropOn, setDropOn] = useState<string | null | undefined>(undefined);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [search, setSearch] = useState("");
  const [closed, setClosed] = useState(loadClosed);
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
        if (item.kind === "folder") setRenaming(item.id);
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
    setMenu({ x: e.clientX, y: e.clientY, target });
  };

  function openMenuAtRow(item: Visible) {
    const row = tree.current?.querySelector(`[data-key="${item.key}"] > .sb-row`);
    if (!row) return;
    const r = row.getBoundingClientRect();
    setMenu({ x: r.left + 24, y: r.bottom, target: { kind: item.kind, id: item.id } });
  }

  const closeMenu = (restore: boolean) => {
    const key = menu && keyOf(menu.target);
    const fromAccount = menu?.target.kind === "account";
    setMenu(null);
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
        ...(account?.plan === "free" ? [{ label: "Upgrade to Pro", icon: <CircleArrowUp size={16} />, accent: true, onSelect: () => (location.href = "/pricing") }] : []),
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
    onFocus: (e: FocusEvent) => {
      if (e.target === e.currentTarget) setFocusKey(key);
    },
  });

  function draftRow(parentId: string | null): ReactNode {
    if (!draft || draft.parentId !== parentId) return null;
    const { kind } = draft;
    return (
      <li key="draft" role="none" className="sb-item">
        <div className="sb-row">
          <span className="sb-chev" />
          <span className={`sb-icon ${kind}`} aria-hidden="true">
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
        className={`sb-item ${on ? "on" : ""} ${menu && keyOf(menu.target) === `d:${doc.id}` ? "menu" : ""}`}
        {...treeItem(`d:${doc.id}`, level)}
      >
        <div
          className="sb-row sb-doc"
          title={doc.title || "Untitled"}
          onClick={() => !blocked && onOpen(doc.id)}
          onContextMenu={openMenu({ kind: "doc", id: doc.id })}
          {...dragHandle("doc", doc.id)}
          {...dropZone(doc.folderId)}
        >
          <span className="sb-chev" />
          <span className="sb-icon doc" aria-hidden="true">
            <DocGlyph />
          </span>
          <span className={`sb-label ${doc.title ? "" : "sb-untitled"}`}>{highlight(doc.title || "Untitled", query)}</span>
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
        className={`sb-item sb-dir ${inside ? "" : "empty"} ${dropOn === folder.id ? "drop" : ""} ${menu && keyOf(menu.target) === key ? "menu" : ""}`}
        {...treeItem(key, level)}
      >
        <div
          className="sb-row sb-folder"
          title={folder.name}
          // The first click of a double-click already toggled; the second one is the rename's.
          onClick={(e) => e.detail < 2 && setOpenFolder(folder.id, !open)}
          onDoubleClick={() => {
            setOpenFolder(folder.id, !open);
            setRenaming(folder.id);
          }}
          onContextMenu={openMenu({ kind: "folder", id: folder.id })}
          {...dragHandle("folder", folder.id)}
          {...dropZone(folder.id)}
        >
          <span className="sb-chev" aria-hidden="true">
            <ChevronRight size={13} strokeWidth={2} />
          </span>
          <span className="sb-icon folder" aria-hidden="true">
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
              <span className="sb-label">{highlight(folder.name, query)}</span>
              {!open && inside > 0 && <span className="sb-inside">{inside}</span>}
            </>
          )}
        </div>
        {open && (inside > 0 || draft?.parentId === folder.id) && (
          <ul role="group" className="sb-group">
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
        <button className="sb-reopen" onClick={() => setClosed(false)} aria-label="Open sidebar" title={`Open sidebar (${SHORTCUT})`}>
          <PanelGlyph />
        </button>
      )}
      <nav className={`sb ${closed ? "closed" : ""}`} aria-label="Documents" inert={closed}>
        <div className="sb-topbar">
          <button className="sb-iconbtn" onClick={() => setClosed(true)} aria-label="Close sidebar" title={`Close sidebar (${SHORTCUT})`}>
            {/* At 16px its 1px strokes scale to lucide's 1.33, so it matches the pen beside it. */}
          <PanelGlyph size={16} />
          </button>
          <button
            className="sb-iconbtn"
            // Home is where a new document gets its name, as on first visit.
            onClick={() => onOpen(null)}
            disabled={locked}
            aria-label="New document"
            title="New document"
          >
            <SquarePen size={16} />
          </button>
        </div>

        <label className="sb-search">
          <Search size={14} />
          <input
            ref={searchField}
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
              className="sb-search-clear"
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

        <div className={`sb-tree ${dropOn === null ? "drop" : ""}`} onContextMenu={openMenu({ kind: "root" })} {...dropZone(null)}>
          <div className="sb-section">
            <span>Documents</span>
            <span className="sb-section-actions">
              <button onClick={() => startDraft("folder", null)} disabled={locked} aria-label="New folder" title="New folder">
                <FolderPlus size={14} />
              </button>
              <button onClick={() => startDraft("doc", null)} disabled={locked || full} aria-label="New document" title="New document">
                <Plus size={15} />
              </button>
            </span>
          </div>

          {query && !visible.length && <p className="sb-hint">No documents match “{search.trim()}”.</p>}
          {docs && (
            <ul role="tree" aria-label="Documents" className="sb-group sb-top" ref={tree} onKeyDown={onTreeKey}>
              {branch(null, 1)}
            </ul>
          )}
          {!query && docs && !docs.length && !folders.length && !draft && <p className="sb-hint">Nothing here yet.</p>}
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
          <footer className="sb-foot">
            <button
              ref={accountButton}
              className={`sb-account ${menu?.target.kind === "account" ? "open" : ""}`}
              // Its own mousedown would count as "outside" the open menu and close it before the click reopened it.
              onMouseDown={(e) => menu?.target.kind === "account" && e.stopPropagation()}
              onClick={openAccountMenu}
              aria-haspopup="menu"
              aria-expanded={menu?.target.kind === "account"}
              title={account.email}
            >
              <span className="sb-icon" aria-hidden="true">
                <PersonGlyph />
              </span>
              <span className="sb-who">
                <span className="sb-username">{account.email.split("@")[0]}</span>
                <span className="sb-plan">· {capitalized(account.plan)}</span>
              </span>
              <ChevronDown className="sb-caret" size={14} strokeWidth={2} />
              {editsLimit !== null && <UsageRing used={account.edits.used} limit={editsLimit} />}
            </button>
          </footer>
        )}
      </nav>
    </>
  );
}

const RING_R = 7;
const RING_C = 2 * Math.PI * RING_R;

function UsageRing({ used, limit }: { used: number; limit: number }) {
  const share = Math.min(1, used / limit);
  const label = `${used} / ${limit} AI edits this month`;
  return (
    <span className={`sb-ring ${share >= 1 ? "spent" : ""}`} role="meter" aria-label={label} aria-valuenow={used} aria-valuemax={limit} title={label}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r={RING_R} />
        {/* The round cap would draw a dot at zero. */}
        {used > 0 && <circle cx="9" cy="9" r={RING_R} strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - share)} />}
      </svg>
    </span>
  );
}
