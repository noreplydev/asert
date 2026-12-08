import { Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import App from "./App";
import { type Account, loadSidebarClosed, Sidebar } from "./components/Sidebar";
import {
  type Doc,
  type DocSummary,
  type Folder,
  createDoc,
  createFolder,
  deleteDoc,
  deleteFolder,
  getDoc,
  listDocs,
  listFolders,
  saveDoc,
  updateFolder,
} from "./lib/documents";
import { openBilling } from "./lib/billing";
import "./workspace.css";

const docPath = (id: string | null) => (id ? `/app/d/${id}` : "/app");
const docFromPath = () => /^\/app\/d\/([^/]+)\/?$/.exec(location.pathname)?.[1] ?? null;
const byName = (a: Folder, b: Folder) => a.name.localeCompare(b.name);

const TABS_KEY = "asert.tabs";
/** Every tab keeps its editor alive, so its undo history and running requests survive a switch; this bounds them. */
const MAX_TABS = 8;

/** The tabs open last time, if the URL still points into them; otherwise just the URL's document. */
function initialTabs(): string[] {
  const id = docFromPath();
  if (!id) return [];
  try {
    const saved = JSON.parse(localStorage.getItem(TABS_KEY) ?? "[]") as string[];
    if (saved.includes(id)) return saved.slice(-MAX_TABS);
  } catch {
    // Unreadable: start from the URL alone.
  }
  return [id];
}

async function loadAccount(): Promise<Account | null> {
  const [me, usage] = await Promise.all([
    fetch("/api/auth/me").then((r) => r.json() as Promise<{ user: { email: string } | null }>),
    fetch("/api/usage").then((r) => (r.ok ? (r.json() as Promise<Omit<Account, "email">>) : null)),
  ]);
  return me.user && usage ? { email: me.user.email, ...usage } : null;
}

/** The landing's closing empty tab: name the document, Enter or + opens it. */
function StartTab({ onStart }: { onStart: (title: string) => void }) {
  const [title, setTitle] = useState("");
  return (
    <div className="workspace-start">
      <div className="tabbar">
        <label className="tab active">
          <input
            className="title"
            value={title}
            autoFocus
            placeholder="Untitled document"
            aria-label="Name your new document"
            spellCheck={false}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onStart(title.trim());
            }}
          />
        </label>
        <button className="tab-new" onClick={() => onStart(title.trim())} aria-label="Create the document">
          <Plus size={15} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

/**
 * /app is the user's documents with nothing open; /app/d/:id is the tab in front, with the other
 * open documents as tabs behind it. One menu bar serves them all and follows the tab in front.
 */
export function Workspace() {
  const [docs, setDocs] = useState<DocSummary[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [account, setAccount] = useState<Account | null>(null);
  const [panes, setPanes] = useState(initialTabs);
  const [openId, setOpenId] = useState(docFromPath);
  const [sidebarClosed, setSidebarClosed] = useState(loadSidebarClosed);
  const [sidebarAfterChat, setSidebarAfterChat] = useState(false);
  // The sidebar was open when Esc Esc took its room for the chat: it reopens when the chat closes, unless the
  // user opened or closed it themselves meanwhile.
  const sidebarLent = useRef(false);
  const chatRoom = (needed: boolean) => {
    if (needed) {
      sidebarLent.current = !sidebarClosed;
      setSidebarAfterChat(false);
      setSidebarClosed(true);
    } else if (sidebarLent.current) {
      sidebarLent.current = false;
      setSidebarAfterChat(true);
      setSidebarClosed(false);
    }
  };
  const setSidebarByHand: typeof setSidebarClosed = (closed) => {
    sidebarLent.current = false;
    setSidebarAfterChat(false);
    setSidebarClosed(closed);
  };
  const [loaded, setLoaded] = useState<Record<string, Doc>>({});
  const [busyPanes, setBusyPanes] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [tabSlots, setTabSlots] = useState<Record<string, HTMLElement>>({});
  const slotRefs = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const busy = busyPanes.size > 0;
  // Read by history and fetch callbacks, which outlive the render that made them.
  const openRef = useRef(openId);
  openRef.current = openId;
  const panesRef = useRef(panes);
  panesRef.current = panes;
  const loading = useRef(new Set<string>());

  const report = (err: unknown) => setNotice(err instanceof Error ? err.message : String(err));

  /** A new tab at the end; when full, the oldest other tab gives way. */
  const withTab = (p: string[], id: string) => {
    if (p.includes(id)) return p;
    const next = [...p, id];
    const drop = next.length > MAX_TABS ? next.find((x) => x !== id && x !== openRef.current) : undefined;
    return next.filter((x) => x !== drop);
  };

  /** Stable per tab: a fresh callback each render would detach and reattach the slot, looping on its own state. */
  const tabSlot = useCallback((id: string) => {
    let ref = slotRefs.current.get(id);
    if (!ref) {
      ref = (el) =>
        setTabSlots((s) => {
          if (el) return s[id] === el ? s : { ...s, [id]: el };
          if (!(id in s)) return s;
          const { [id]: _, ...rest } = s;
          return rest;
        });
      slotRefs.current.set(id, ref);
    }
    return ref;
  }, []);

  useEffect(() => {
    listDocs().then(setDocs, report);
    listFolders().then(setFolders, report);
    const back = () => {
      const id = docFromPath();
      setPanes((p) => (id ? withTab(p, id) : []));
      setOpenId(id);
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  // Edits are counted as the AI finishes, so the meter refreshes whenever a request ends.
  useEffect(() => {
    if (!busy) loadAccount().then(setAccount, () => {});
  }, [busy]);

  const billing = () => openBilling(account?.subscription ? "portal" : "checkout").catch(report);

  // The pricing page's "Start with Pro" comes through the sign-in to here; Checkout follows once the plan is known.
  useEffect(() => {
    if (!account || new URLSearchParams(location.search).get("upgrade") !== "pro") return;
    history.replaceState(history.state, "", location.pathname);
    if (!account.subscription) openBilling("checkout").catch(report);
  }, [account]);

  useEffect(() => {
    try {
      localStorage.setItem(TABS_KEY, JSON.stringify(panes));
    } catch {
      // Private mode: only the URL's document comes back.
    }
    for (const id of slotRefs.current.keys()) if (!panes.includes(id)) slotRefs.current.delete(id);
    // A closed tab's copy goes stale as soon as it's edited elsewhere; reopening fetches it again.
    setLoaded((l) => (Object.keys(l).every((id) => panes.includes(id)) ? l : Object.fromEntries(panes.flatMap((id) => (l[id] ? [[id, l[id]]] : [])))));
    setBusyPanes((b) => ([...b].every((id) => panes.includes(id)) ? b : new Set([...b].filter((id) => panes.includes(id)))));
    for (const id of panes) {
      if (loaded[id] || loading.current.has(id)) continue;
      loading.current.add(id);
      getDoc(id)
        .then(
          (doc) => setLoaded((l) => ({ ...l, [id]: doc })),
          () => {
            setNotice("That document doesn't exist or isn't yours.");
            closePane(id);
          },
        )
        .finally(() => loading.current.delete(id));
    }
  }, [panes]);

  /** Brings `id`'s tab to the front and into the address bar; the tabs themselves are set by the caller. */
  function focus(id: string | null, replace = false) {
    if (id === openRef.current) return;
    history[replace ? "replaceState" : "pushState"](null, "", docPath(id));
    openRef.current = id;
    setOpenId(id);
    setNotice(null);
  }

  /** To the document's tab, opening one if it has none; null is the home, which closes them all. */
  function go(id: string | null, replace = false) {
    setPanes((p) => (id ? withTab(p, id) : []));
    focus(id, replace);
  }

  function closePane(id: string) {
    const p = panesRef.current;
    if (!p.includes(id)) return;
    const next = p.filter((x) => x !== id);
    panesRef.current = next;
    setPanes(next);
    if (openRef.current === id) focus(next[Math.min(p.indexOf(id), next.length - 1)] ?? null, true);
  }

  function paneBusy(id: string, on: boolean) {
    setBusyPanes((b) => {
      if (b.has(id) === on) return b;
      const next = new Set(b);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  const patchDoc = (id: string, patch: Partial<DocSummary>) =>
    setDocs((d) => d?.map((x) => (x.id === id ? { ...x, ...patch } : x)) ?? null);

  async function newDoc(title = "", folderId: string | null = null) {
    try {
      const doc = await createDoc({ title, folderId });
      setDocs((d) => [...(d ?? []), doc]);
      setLoaded((l) => ({ ...l, [doc.id]: doc }));
      go(doc.id);
    } catch (err) {
      report(err);
    }
  }

  async function removeDoc(id: string) {
    const title = docs?.find((d) => d.id === id)?.title || "Untitled";
    if (!confirm(`Delete "${title}"? This can't be undone.`)) return;
    try {
      await deleteDoc(id);
      setDocs((d) => d?.filter((x) => x.id !== id) ?? null);
      closePane(id);
    } catch (err) {
      report(err);
    }
  }

  async function moveDoc(id: string, folderId: string | null) {
    const before = docs?.find((d) => d.id === id)?.folderId ?? null;
    patchDoc(id, { folderId });
    try {
      patchDoc(id, { updatedAt: await saveDoc(id, { folderId }) });
    } catch (err) {
      patchDoc(id, { folderId: before });
      report(err);
    }
  }

  async function newFolder(name: string, parentId: string | null) {
    try {
      const folder = await createFolder(name, parentId);
      setFolders((f) => [...f, folder].sort(byName));
    } catch (err) {
      report(err);
    }
  }

  async function changeFolder(id: string, patch: Partial<Pick<Folder, "name" | "parentId">>) {
    const before = folders;
    setFolders((f) => f.map((x) => (x.id === id ? { ...x, ...patch } : x)).sort(byName));
    try {
      await updateFolder(id, patch);
    } catch (err) {
      setFolders(before);
      report(err);
    }
  }

  async function removeFolder(id: string) {
    const folder = folders.find((f) => f.id === id);
    if (!folder || !confirm(`Delete the folder "${folder.name}"? What's inside moves up a level; no document is deleted.`)) return;
    try {
      await deleteFolder(id);
      setFolders((f) => f.filter((x) => x.id !== id).map((x) => (x.parentId === id ? { ...x, parentId: folder.parentId } : x)));
      setDocs((d) => d?.map((x) => (x.folderId === id ? { ...x, folderId: folder.parentId } : x)) ?? null);
    } catch (err) {
      report(err);
    }
  }

  return (
    <div className="workspace">
      <Sidebar
        docs={docs}
        folders={folders}
        openId={openId}
        account={account}
        locked={busy}
        closed={sidebarClosed}
        setClosed={setSidebarByHand}
        afterChat={sidebarAfterChat}
        onOpen={go}
        onNewDoc={newDoc}
        onDeleteDoc={removeDoc}
        onMoveDoc={moveDoc}
        onNewFolder={newFolder}
        onRenameFolder={(id, name) => changeFolder(id, { name })}
        onDeleteFolder={removeFolder}
        onMoveFolder={(id, parentId) => changeFolder(id, { parentId })}
        onBilling={billing}
      />
      <div className="workspace-main">
        {panes.length > 0 && (
          <div className="tabbar" role="tablist">
            {panes.map((id) => (
              <div key={id} className="tab-slot" ref={tabSlot(id)} />
            ))}
            <button className="tab-new" onClick={() => newDoc("", docs?.find((d) => d.id === openId)?.folderId ?? null)} disabled={busy} aria-label="New document" title="New document">
              <Plus size={15} strokeWidth={1.75} />
            </button>
          </div>
        )}
        <div className="panes">
          {panes.length ? (
            panes.map((id) => {
              const doc = loaded[id];
              // Capture, and through the portal: a click on this document's tab brings it to the front.
              const activate = () => focus(id, true);
              return (
                <section key={id} className={`pane ${id === openId ? "active" : ""}`} inert={id !== openId} onPointerDownCapture={activate} onFocusCapture={activate}>
                  {doc && (
                    <App
                      initial={doc}
                      docs={docs ?? []}
                      active={id === openId}
                      tabSlot={tabSlots[id] ?? null}
                      onTitle={(title) => patchDoc(id, { title })}
                      onSaved={(updatedAt) => patchDoc(id, { updatedAt })}
                      onNew={() => newDoc("", doc.folderId)}
                      onOpen={go}
                      onClose={() => closePane(id)}
                      onBusy={(on) => paneBusy(id, on)}
                      onChatRoom={chatRoom}
                    />
                  )}
                </section>
              );
            })
          ) : (
            <main className="workspace-home">
              {docs && (
                <div className="workspace-empty">
                  <h1>{docs.length ? "Pick up a document." : "Your first document."}</h1>
                  <p>{docs.length ? "Open one from the tree, or name a new one." : "Name it, and the AI is one ⌘J away."}</p>
                  <StartTab onStart={(title) => newDoc(title)} />
                </div>
              )}
            </main>
          )}
        </div>
        {notice && (
          <p className="workspace-notice" role="alert">
            {notice}
            <button onClick={() => setNotice(null)} aria-label="Dismiss">
              ✕
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
