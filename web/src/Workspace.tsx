import { Plus } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import App from "./App";
import { HomePage } from "./components/HomePage";
import { type Account, Sidebar } from "./components/Sidebar";
import {
  type Doc,
  type DocSummary,
  type Folder,
  createDoc,
  createFolder,
  deleteDoc,
  deleteFolder,
  duplicateDoc,
  getDoc,
  listDocs,
  listFolders,
  saveDoc,
  updateFolder,
} from "./lib/documents";
import { DocGlyph } from "./components/TreeIcons";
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

/** Accounts hold no name, only an email: its first word stands in. */
function nameFrom(email: string): string {
  const word = email.split("@")[0].split(/[._+-]/)[0].replace(/\d+$/, "");
  return word ? word[0].toUpperCase() + word.slice(1) : "";
}

/** The home's own tab: a greeting, not a field. */
function MenuTab({ label }: { label: string }) {
  return (
    <div className="workspace-start">
      <div className="tabbar">
        <span className="workspace-mark" aria-hidden="true" />
        <div className="tab active">
          <h1 className="menu-title">{label}</h1>
        </div>
      </div>
    </div>
  );
}

const RECENT = 4;
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31536e6],
  ["month", 2592e6],
  ["week", 6048e5],
  ["day", 864e5],
  ["hour", 36e5],
  ["minute", 6e4],
];
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function ago(then: number): string {
  const diff = then - Date.now();
  const [unit, ms] = UNITS.find(([, ms]) => Math.abs(diff) >= ms) ?? ["minute", 6e4];
  return Math.abs(diff) < 6e4 ? "just now" : relative.format(Math.round(diff / ms), unit);
}

/** Under the home's empty tab: the documents edited last. */
function Recent({ docs, folders, onOpen }: { docs: DocSummary[]; folders: Folder[]; onOpen: (id: string) => void }) {
  const recent = [...docs].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, RECENT);
  if (!recent.length) return null;
  const folderName = (id: string | null) => folders.find((f) => f.id === id)?.name;
  return (
    <ul className="workspace-recent" aria-label="Recent documents">
      {recent.map((d) => (
        <li key={d.id}>
          <button onClick={() => onOpen(d.id)}>
            <DocGlyph size={16} />
            <span className={`recent-title ${d.title ? "" : "untitled"}`}>{d.title || "Untitled"}</span>
            {folderName(d.folderId) && <span className="recent-folder">{folderName(d.folderId)}</span>}
            <time dateTime={new Date(d.updatedAt).toISOString()}>{ago(d.updatedAt)}</time>
          </button>
        </li>
      ))}
    </ul>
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
  const [loaded, setLoaded] = useState<Record<string, Doc>>({});
  // An open document's title lives in its editor, which saves it: a rename from the tree is handed over, not saved here.
  const [retitled, setRetitled] = useState<Record<string, { title: string }>>({});
  /** Documents created from a request, until their editor has sent it. */
  const [asks, setAsks] = useState<Record<string, string>>({});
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

  // Ctrl, not Cmd: a Mac's browser keeps Cmd+W for its own tab and the page never sees it. Where Ctrl+W is the
  // browser's (Windows, Linux) only an installed window hands it over. With no tab left it falls through.
  const closeByKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== "w" || !e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const id = openRef.current;
    if (!id) return;
    e.preventDefault();
    // Its tab's own close button is off meanwhile: the AI is still writing into it.
    if (!e.repeat && !busyPanes.has(id)) closePane(id);
  });
  useEffect(() => {
    window.addEventListener("keydown", closeByKey);
    return () => window.removeEventListener("keydown", closeByKey);
  }, []);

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

  async function newDoc(title = "", folderId: string | null = null, ask?: string) {
    try {
      const doc = await createDoc({ title, folderId });
      setDocs((d) => [...(d ?? []), doc]);
      setLoaded((l) => ({ ...l, [doc.id]: doc }));
      if (ask) setAsks((a) => ({ ...a, [doc.id]: ask }));
      go(doc.id);
    } catch (err) {
      report(err);
    }
  }

  async function renameDoc(id: string, title: string) {
    if (loaded[id]) return setRetitled((r) => ({ ...r, [id]: { title } }));
    const before = docs?.find((d) => d.id === id)?.title ?? "";
    patchDoc(id, { title });
    try {
      patchDoc(id, { updatedAt: await saveDoc(id, { title }) });
    } catch (err) {
      patchDoc(id, { title: before });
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

  async function copyDoc(id: string) {
    try {
      const doc = await duplicateDoc(id);
      setDocs((d) => [...(d ?? []), doc]);
      setLoaded((l) => ({ ...l, [doc.id]: doc }));
      go(doc.id);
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
        onOpen={go}
        onNewDoc={newDoc}
        onRenameDoc={renameDoc}
        onDuplicateDoc={copyDoc}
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
                      retitled={retitled[id]}
                      ask={asks[id]}
                      onAsked={() => setAsks(({ [id]: _, ...rest }) => rest)}
                      tabSlot={tabSlots[id] ?? null}
                      onTitle={(title) => patchDoc(id, { title })}
                      onSaved={(updatedAt) => patchDoc(id, { updatedAt })}
                      onNew={() => newDoc("", doc.folderId)}
                      onOpen={go}
                      onClose={() => closePane(id)}
                      onBusy={(on) => paneBusy(id, on)}
                    />
                  )}
                </section>
              );
            })
          ) : (
            <main className="workspace-home">
              {docs && (
                <div className="home">
                  <MenuTab label={["Hi", account && nameFrom(account.email)].filter(Boolean).join(" ")} />
                  <Recent docs={docs} folders={folders} onOpen={go} />
                  <HomePage onAsk={(ask) => newDoc("", null, ask)} />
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
