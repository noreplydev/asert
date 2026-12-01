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

/** A drawn change card: what the editor does, before the first click. */
const WELCOME_ART = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 600 196\" role=\"img\" aria-label=\"Un cambio propuesto por la IA, listo para aceptar o rechazar\"><rect width=\"600\" height=\"196\" rx=\"16\" fill=\"#f3f6ff\"/><text x=\"32\" y=\"40\" font-family=\"Geist, -apple-system, sans-serif\" font-size=\"15\" fill=\"#c8261a\" text-decoration=\"line-through\">Este texto dice en muchas palabras lo que cabe en muy pocas.</text><rect x=\"24\" y=\"58\" width=\"552\" height=\"116\" rx=\"12\" fill=\"#ffffff\" stroke=\"#e2e6f0\"/><path d=\"M50 75l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z\" fill=\"#0056ff\"/><text x=\"62\" y=\"86\" font-family=\"Geist, -apple-system, sans-serif\" font-size=\"12.5\" fill=\"#6e6e6e\">La IA propone un cambio</text><rect x=\"42\" y=\"98\" width=\"182\" height=\"28\" rx=\"4\" fill=\"#c9f0d6\"/><text x=\"47\" y=\"117\" font-family=\"Geist, -apple-system, sans-serif\" font-size=\"16\" fill=\"#0a0a0a\">Dilo en pocas palabras.</text><rect x=\"229\" y=\"99\" width=\"13\" height=\"26\" fill=\"#0056ff\"/><rect x=\"376\" y=\"128\" width=\"184\" height=\"32\" rx=\"16\" fill=\"#0a0a0a\"/><text x=\"424\" y=\"148\" font-family=\"Geist Mono, ui-monospace, monospace\" font-size=\"10.5\" letter-spacing=\"1.2\" text-anchor=\"middle\" fill=\"#d4d4d4\">RECHAZAR</text><rect x=\"472\" y=\"132\" width=\"84\" height=\"24\" rx=\"12\" fill=\"#0056ff\"/><text x=\"514\" y=\"148\" font-family=\"Geist Mono, ui-monospace, monospace\" font-size=\"10.5\" letter-spacing=\"1.2\" text-anchor=\"middle\" fill=\"#ffffff\">ACEPTAR</text></svg>";

const WELCOME: Doc = {
  id: "welcome",
  title: "Bienvenida",
  updatedAt: Date.now(),
  content: [
    "<h1>Bienvenido a asert</h1>",
    "<p><span style=\"color: #6e6e6e; font-size: 13pt\">Escribe como siempre. Cuando quieras ayuda, señala una parte y pídesela a la IA: ella propone, <strong>tú decides qué se queda</strong>.</span></p>",
    `<figure data-figure data-prompt="Un cambio propuesto por la IA">${WELCOME_ART}</figure>`,
    "<h2>Pruébalo aquí</h2>",
    "<p>Este párrafo es un poco más largo de lo que debería a propósito, porque lo que en realidad queremos es que tengas algo con lo que practicar, y la verdad es que se podría decir exactamente lo mismo con bastantes menos palabras de las que estamos usando ahora mismo.</p>",
    "<ul data-type=\"taskList\"><li data-type=\"taskItem\" data-checked=\"false\"><p>Selecciona el párrafo de arriba, pulsa <strong>Editar</strong> (⌘J) y escribe <em>“hazlo más conciso”</em>.</p></li><li data-type=\"taskItem\" data-checked=\"false\"><p>Revisa la propuesta: en <span style=\"color: #c8261a\"><s>rojo</s></span> lo que sale, en <mark data-color=\"#c9f0d6\" style=\"background-color: #c9f0d6; color: inherit\">verde</mark> lo que entra. Luego, <strong>Aceptar</strong> o <strong>Rechazar</strong>.</p></li><li data-type=\"taskItem\" data-checked=\"false\"><p>Haz doble clic en la línea vacía de abajo y pide <em>“un resumen de esta página”</em>.</p></li></ul>",
    "<p></p>",
    "<h2>Qué puedes pedir</h2>",
    "<table><tbody><tr><th style=\"background-color: #eaf0ff\"><p>Quieres…</p></th><th style=\"background-color: #eaf0ff\"><p>Haz esto</p></th></tr><tr><td><p><strong>Cambiar una parte</strong></p></td><td><p>Selecciónala y pulsa Editar o ⌘J</p></td></tr><tr><td><p><strong>Cambiar todo el documento</strong></p></td><td><p>⌘J sin seleccionar nada</p></td></tr><tr><td><p><strong>Escribir algo nuevo</strong></p></td><td><p>Doble clic en una línea vacía</p></td></tr><tr><td><p><strong>Un diagrama o un gráfico</strong></p></td><td><p>Selecciona el texto y pulsa Generar</p></td></tr><tr><td><p><strong>Cerrar muchos cambios de golpe</strong></p></td><td><p>Menú IA › Aceptar todas o Rechazar todas</p></td></tr></tbody></table>",
    "<p><span style=\"color: #6e6e6e\">Los cambios quedan pendientes hasta que decides, aunque cierres. Archivo › Descargar lo guarda como PDF, página web o texto. Tus documentos viven en este navegador.</span></p>",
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
