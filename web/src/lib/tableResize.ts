import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
import { TableMap } from "@tiptap/pm/tables";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { pageSides } from "./pagination";

/** How close to a cell's edge, px, the pointer grabs the line there. */
const GRAB = 4;
const MIN_COL = 24;

/** Column shares of the table's width, %, as `<col style="width: N%">` in its `<colgroup>`; null when they're even. */
export function parseCols(table: HTMLElement): number[] | null {
  const cols = Array.from(table.querySelectorAll(":scope > colgroup > col"), (c) => (c as HTMLElement).style.width);
  const shares = cols.map((w) => (w.endsWith("%") ? parseFloat(w) : NaN));
  return shares.length && shares.every((n) => n > 0) ? shares : null;
}

export const columnCount = (table: PMNode) => {
  let n = 0;
  table.firstChild?.forEach((cell) => (n += (cell.attrs.colspan as number) || 1));
  return n;
};

/** A table narrower than its column, as `data-width` (% of the column); null fills it. */
export const tableWidth = {
  default: null,
  parseHTML: (el: HTMLElement) => {
    const n = parseFloat(el.getAttribute("data-width") ?? "");
    return n > 0 && n < 100 ? n : null;
  },
  renderHTML: (attrs: Record<string, unknown>) =>
    attrs.width ? { "data-width": String(attrs.width), style: `--table-k: ${(attrs.width as number) / 100}` } : {},
};

type Line =
  | { kind: "col"; table: number; index: number }
  | { kind: "row"; table: number; row: number }
  /** The table's right edge: its own width. */
  | { kind: "width"; table: number };

/**
 * What a drag shows before release, as decorations: the DOM is the document's, and ProseMirror would read a hand-made
 * change to it back in as an edit.
 */
type Preview = { table: number; cols: number[] } | { row: number; height: number } | { table: number; width: number };
const key = new PluginKey<Preview | null>("tableResize");
const preview = (view: EditorView, p: Preview | null) => view.dispatch(view.state.tr.setMeta(key, p));

function previewDecorations(state: EditorState): DecorationSet {
  const p = key.getState(state);
  if (!p) return DecorationSet.empty;
  const doc = state.doc;
  if ("row" in p) {
    const row = doc.nodeAt(p.row);
    return row ? DecorationSet.create(doc, [Decoration.node(p.row, p.row + row.nodeSize, { style: `height: ${p.height}px` })]) : DecorationSet.empty;
  }
  const table = doc.nodeAt(p.table);
  const first = table?.firstChild;
  if (!table || !first) return DecorationSet.empty;
  if ("width" in p) return DecorationSet.create(doc, [Decoration.node(p.table, p.table + table.nodeSize, { style: `--table-k: ${p.width / 100}` })]);
  // Fixed layout sizes columns from the first row once the <colgroup> is out of the way (`.table-sizing` hides it).
  const decos = [Decoration.node(p.table, p.table + table.nodeSize, { class: "table-sizing" })];
  let col = 0;
  let pos = p.table + 2;
  first.forEach((cell) => {
    const span = (cell.attrs.colspan as number) || 1;
    const share = p.cols.slice(col, col + span).reduce((s, w) => s + w, 0);
    decos.push(Decoration.node(pos, pos + cell.nodeSize, { style: `width: ${share}%` }));
    col += span;
    pos += cell.nodeSize;
  });
  return DecorationSet.create(doc, decos);
}

/** The column or row line under the pointer, if it's on one inside a table's body. */
function lineAt(view: EditorView, e: MouseEvent): Line | null {
  const cell = (e.target as HTMLElement).closest?.("td, th");
  if (!(cell instanceof HTMLElement) || !view.dom.contains(cell) || cell.closest(".page-gap-row")) return null;
  const r = cell.getBoundingClientRect();
  let inside: number;
  try {
    inside = view.posAtDOM(cell, 0);
  } catch {
    return null;
  }
  const $pos = view.state.doc.resolve(inside);
  let depth = $pos.depth;
  while (depth > 0 && $pos.node(depth).type.spec.tableRole !== "table") depth--;
  if (!depth) return null;
  const table = $pos.node(depth);
  const start = $pos.start(depth);
  const cellDepth = depth + 2;
  if ($pos.depth < cellDepth) return null;
  const rect = TableMap.get(table).findCell($pos.before(cellDepth) - start);
  const tablePos = $pos.before(depth);
  const width = columnCount(table);
  // The right edge sizes the whole table; the left one stays on the column's edge.
  if (Math.abs(e.clientX - r.right) <= GRAB) return rect.right < width ? { kind: "col", table: tablePos, index: rect.right - 1 } : { kind: "width", table: tablePos };
  if (Math.abs(e.clientX - r.left) <= GRAB && rect.left > 0) return { kind: "col", table: tablePos, index: rect.left - 1 };
  if (Math.abs(e.clientY - r.bottom) <= GRAB) return { kind: "row", table: tablePos, row: rect.bottom - 1 };
  if (Math.abs(e.clientY - r.top) <= GRAB && rect.top > 0) return { kind: "row", table: tablePos, row: rect.top - 1 };
  return null;
}

/** Each column's width, px, from the cells spanning only it; columns with none share what's left evenly. */
function columnWidths(view: EditorView, tablePos: number, table: PMNode, el: HTMLTableElement): number[] {
  const map = TableMap.get(table);
  const widths: (number | null)[] = Array.from({ length: map.width }, () => null);
  for (let i = 0; i < map.map.length; i++) {
    const col = i % map.width;
    if (widths[col] !== null) continue;
    const cell = table.nodeAt(map.map[i]);
    if ((cell?.attrs.colspan ?? 1) !== 1) continue;
    const dom = view.nodeDOM(tablePos + 1 + map.map[i]);
    if (dom instanceof HTMLElement) widths[col] = dom.getBoundingClientRect().width;
  }
  const known = widths.reduce<number>((s, w) => s + (w ?? 0), 0);
  const missing = widths.filter((w) => w === null).length;
  const rest = missing ? Math.max(0, el.getBoundingClientRect().width - known) / missing : 0;
  return widths.map((w) => w ?? rest);
}

function rowEl(view: EditorView, tablePos: number, table: PMNode, row: number): { pos: number; el: HTMLElement } | null {
  let pos = tablePos + 1;
  for (let r = 0; r < row; r++) pos += table.child(r).nodeSize;
  const el = view.nodeDOM(pos);
  return el instanceof HTMLElement ? { pos, el } : null;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The height a row's tallest cell needs, whatever height the row is set to. */
function contentHeight(row: HTMLElement): number {
  let max = 0;
  for (const cell of Array.from(row.children) as HTMLElement[]) {
    const first = cell.firstElementChild;
    const last = cell.lastElementChild;
    if (!first || !last) continue;
    const css = getComputedStyle(cell);
    const edge = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].reduce((s, p) => s + (parseFloat(css[p as keyof CSSStyleDeclaration] as string) || 0), 0);
    max = Math.max(max, last.getBoundingClientRect().bottom - first.getBoundingClientRect().top + edge);
  }
  return max;
}

function drag(view: EditorView, line: Line, e: MouseEvent) {
  const table = view.state.doc.nodeAt(line.table);
  const el = view.nodeDOM(line.table);
  if (!table || !(el instanceof HTMLTableElement)) return;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moved = false;
  let commit: () => void;
  let move: (ev: MouseEvent) => void;

  if (line.kind === "col") {
    const widths = columnWidths(view, line.table, table, el);
    const total = widths.reduce((s, w) => s + w, 0);
    const a = widths[line.index];
    const rest = widths.slice(line.index + 1);
    let shares = widths.map((w) => (w / total) * 100);
    move = (ev) => {
      // The columns after the line take the change in equal parts, so the table stays as wide and even columns stay even.
      const d = Math.min(Math.max(ev.clientX - x0, MIN_COL - a), (Math.min(...rest) - MIN_COL) * rest.length);
      const next = widths.slice();
      next[line.index] = a + d;
      rest.forEach((w, k) => (next[line.index + 1 + k] = w - d / rest.length));
      shares = next.map((w) => (w / total) * 100);
      preview(view, { table: line.table, cols: shares });
    };
    commit = () => view.dispatch(view.state.tr.setNodeAttribute(line.table, "cols", shares.map(round)).setMeta(key, null));
  } else if (line.kind === "width") {
    const dom = view.dom as HTMLElement;
    const side = pageSides(el);
    const column = dom.clientWidth - (side ? side.left + side.right : 0);
    const w0 = el.getBoundingClientRect().width;
    const min = (columnCount(table) * MIN_COL * 100) / column;
    let width = (w0 / column) * 100;
    move = (ev) => {
      width = Math.min(100, Math.max(min, ((w0 + ev.clientX - x0) / column) * 100));
      preview(view, { table: line.table, width });
    };
    commit = () => view.dispatch(view.state.tr.setNodeAttribute(line.table, "width", width >= 99.5 ? null : round(width)).setMeta(key, null));
  } else {
    const row = rowEl(view, line.table, table, line.row);
    if (!row) return;
    const h0 = row.el.getBoundingClientRect().height;
    let h = h0;
    // A row never gets shorter than its content: dragged above it, the height stops mattering and isn't kept.
    const natural = contentHeight(row.el);
    move = (ev) => {
      h = Math.max(natural, h0 + ev.clientY - y0);
      preview(view, { row: row.pos, height: h });
    };
    commit = () => {
      const height = h <= natural + 0.5 ? null : Math.round(h);
      if (height === (table.child(line.row).attrs.height ?? null)) return preview(view, null);
      view.dispatch(view.state.tr.setNodeAttribute(row.pos, "height", height).setMeta(key, null));
    };
  }

  view.dom.classList.add("table-resizing");
  const track = (ev: MouseEvent) => {
    moved = true;
    move(ev);
  };
  const up = () => {
    document.removeEventListener("mousemove", track);
    document.removeEventListener("mouseup", up);
    view.dom.classList.remove("table-resizing");
    if (moved) commit();
    else preview(view, null);
  };
  document.addEventListener("mousemove", track);
  document.addEventListener("mouseup", up);
}

/** Resets a line on double-click: columns back to even, a row back to its content's height, the table to its column's width. */
function reset(view: EditorView, line: Line) {
  const table = view.state.doc.nodeAt(line.table);
  if (!table) return;
  if (line.kind === "col") return void view.dispatch(view.state.tr.setNodeAttribute(line.table, "cols", null));
  if (line.kind === "width") return void view.dispatch(view.state.tr.setNodeAttribute(line.table, "width", null));
  const row = rowEl(view, line.table, table, line.row);
  if (row) view.dispatch(view.state.tr.setNodeAttribute(row.pos, "height", null));
}

/**
 * Drags the lines between a table's columns and below its rows, and its right edge. Column widths are shares of the
 * table and its width a share of the column, so both hold on any sheet; rows store a height their content can exceed.
 */
export const TableResize = Extension.create({
  name: "tableResize",
  // Ahead of drag-select (dragSelect.ts), which would take a press on a cell's edge as the start of a text selection.
  priority: 1000,
  addProseMirrorPlugins() {
    let hover: Line | null = null;
    const cursor = (view: EditorView, line: Line | null) => {
      hover = line;
      view.dom.classList.toggle("table-col-line", line?.kind === "col" || line?.kind === "width");
      view.dom.classList.toggle("table-row-line", line?.kind === "row");
    };
    return [
      new Plugin({
        key,
        state: {
          init: (): Preview | null => null,
          apply: (tr, value: Preview | null) => {
            const next = tr.getMeta(key) as Preview | null | undefined;
            return next !== undefined ? next : value;
          },
        },
        props: {
          decorations: previewDecorations,
          handleDOMEvents: {
            mousemove: (view, e) => {
              if (view.editable && !view.dom.classList.contains("table-resizing")) cursor(view, lineAt(view, e));
              return false;
            },
            mouseleave: (view) => (cursor(view, null), false),
            mousedown: (view, e) => {
              if (!view.editable || e.button !== 0 || !hover) return false;
              const line = lineAt(view, e);
              if (!line) return false;
              e.preventDefault();
              if (e.detail === 2) reset(view, line);
              else drag(view, line, e);
              return true;
            },
          },
        },
        // Columns added or removed leave the widths for another table: back to even.
        appendTransaction(trs, _old, state) {
          if (!trs.some((tr) => tr.docChanged)) return null;
          const tr = state.tr;
          state.doc.forEach((node, pos) => {
            const cols = node.attrs.cols as number[] | null | undefined;
            if (cols && cols.length !== columnCount(node)) tr.setNodeAttribute(pos, "cols", null);
          });
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
