import { toHtml } from "./blocks";
import type { StoredSuggestion } from "./suggestions";

export interface Doc {
  id: string;
  title: string;
  /** Canonical HTML, one top-level block per line. */
  content: string;
  /** Unreviewed Claude suggestions, kept so they can be reviewed in a later session. */
  suggestions?: StoredSuggestion[];
  updatedAt: number;
}

const KEY = "notes.docs.v1";

const WELCOME: Doc = {
  id: "welcome",
  title: "Bienvenida",
  updatedAt: Date.now(),
  content: [
    "<h1>Bienvenido a Notes</h1>",
    "<p>Un editor de documentos donde <strong>Claude propone cambios</strong> y tú decides cuáles entran.</p>",
    "<h2>Cómo funciona</h2>",
    "<ol><li><p>Escribe y da formato como en cualquier procesador de textos: títulos, listas, colores, enlaces.</p></li><li><p>Selecciona texto y pulsa <strong>Editar</strong> (o ⌘J) para pedir un cambio, por ejemplo <em>“hazlo más conciso”</em>.</p></li><li><p>Revisa la propuesta: en rojo lo que se quita, en verde lo que entra.</p></li></ol>",
    "<p>Si seleccionas texto antes de pedir el cambio, Claude solo reescribe esos bloques. Sin selección, trabaja sobre el documento entero.</p>",
    "<blockquote><p>Acepta o rechaza cada bloque por separado, o todos a la vez, y pulsa Aplicar.</p></blockquote>",
    "<p>Los documentos se guardan en este navegador.</p>",
  ].join("\n"),
};

function readAll(): Doc[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Doc[]) : [];
  } catch {
    return [];
  }
}

/** The app edits a single document: the most recently touched one, or the welcome doc. */
export function loadDoc(): Doc {
  const docs = readAll();
  if (!docs.length) return WELCOME;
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

/** Replaces only this document's entry, so documents saved by earlier multi-doc versions survive. */
export function saveDoc(doc: Doc): void {
  try {
    const others = readAll().filter((d) => d.id !== doc.id);
    localStorage.setItem(KEY, JSON.stringify([doc, ...others]));
  } catch {
    // Quota or privacy mode: the session keeps working in memory.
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
