import { toHtml } from "./blocks";
import type { StoredSuggestion } from "./suggestions";

export interface Doc {
  id: string;
  title: string;
  /** Canonical HTML, one top-level block per line. */
  content: string;
  /** Unreviewed AI suggestions, kept so they can be reviewed in a later session. */
  suggestions?: StoredSuggestion[];
  updatedAt: number;
}

const KEY = "notes.docs.v1";

function readAll(): Doc[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Doc[]) : [];
  } catch {
    return [];
  }
}

/** The app edits a single document: the most recently touched one, or a blank page. */
export function loadDoc(): Doc {
  const docs = readAll();
  if (!docs.length) return createDoc();
  const latest = docs.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
  return { ...latest, content: toHtml(latest.content) };
}

export function listDocs(): Doc[] {
  return readAll().sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getDoc(id: string): Doc | undefined {
  const doc = readAll().find((d) => d.id === id);
  return doc && { ...doc, content: toHtml(doc.content) };
}

export function createDoc(): Doc {
  return { id: crypto.randomUUID(), title: "", content: "<p></p>", updatedAt: Date.now() };
}

/**
 * Replaces only this document's entry, so documents saved by earlier multi-doc versions survive.
 * False when the browser refused it (quota, privacy mode): the session keeps working in memory only.
 */
export function saveDoc(doc: Doc): boolean {
  try {
    const others = readAll().filter((d) => d.id !== doc.id);
    localStorage.setItem(KEY, JSON.stringify([doc, ...others]));
    return true;
  } catch {
    return false;
  }
}

const TABS_KEY = "notes.tabs.v1";

/** Ids of the documents open as tabs, in tab order; ids no longer stored are dropped. */
export function loadTabs(active: string): string[] {
  let ids: string[] = [];
  try {
    ids = JSON.parse(localStorage.getItem(TABS_KEY) ?? "[]") as string[];
  } catch {
    // Unreadable: start with the active document alone.
  }
  const stored = new Set(readAll().map((d) => d.id));
  const open = ids.filter((id) => stored.has(id));
  return open.includes(active) ? open : [...open, active];
}

export function saveTabs(ids: string[]): void {
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify(ids));
  } catch {
    // Quota or privacy mode: tabs reset next session.
  }
}
