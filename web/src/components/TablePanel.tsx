import type { Node as PMNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection, TableMap, addColumnAfter, addRowAfter, deleteColumn, deleteRow } from "@tiptap/pm/tables";
import { type Editor, useEditorState } from "@tiptap/react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Columns3,
  Grid3x3,
  type LucideIcon,
  Minus,
  RotateCcw,
  Rows3,
  Sparkle,
  Square,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Anchored } from "./Anchored";
import { FP, NumberField, Swatches, Wide } from "./FigurePanel";

/** Matches the stylesheet's default; stored as null so restyling the app restyles the table. */
const DEFAULT_BORDER = "#d6d6d6";
const BORDER_COLORS = [DEFAULT_BORDER, "#0a0a0a", "#a6a6a6", "#0d5bff"];
const TABLE_BACKGROUNDS = [null, "#ffffff", "#fafafa", "#eaf0ff"];
const CELL_BACKGROUNDS = [null, "#f3f3f3", "#eaf0ff", "#effcf3", "#fff2f0", "#fff475"];

function tableAround(editor: Editor): { node: PMNode; pos: number; cell: PMNode | null } | null {
  const { $from } = editor.state.selection;
  let cell: PMNode | null = null;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (!cell && (node.type.name === "tableCell" || node.type.name === "tableHeader")) cell = node;
    if (node.type.name === "table") return { node, pos: $from.before(d), cell };
  }
  return null;
}

/** Lines between cells; null is all of them. */
const LINES: { value: string | null; icon: LucideIcon; key: "linesAll" | "linesHorizontal" | "linesVertical" | "linesNone" }[] = [
  { value: null, icon: Grid3x3, key: "linesAll" },
  { value: "horizontal", icon: Rows3, key: "linesHorizontal" },
  { value: "vertical", icon: Columns3, key: "linesVertical" },
  { value: "none", icon: Square, key: "linesNone" },
];

const MAX_ROWS = 100;
const MAX_COLS = 20;

/**
 * Grows or trims the table at its bottom and right edges. The cursor stays in its cell (or the
 * nearest one left), since the panel only shows while it is inside the table.
 */
function resizeTable(editor: Editor, rows: number, cols: number) {
  const table = tableAround(editor);
  if (!table) return;
  const { node, pos } = table;
  if (rows === node.childCount && cols === TableMap.get(node).width) return;
  if (hasMerged(node)) return resizeMerged(editor, pos, rows, cols);

  const { $from } = editor.state.selection;
  let at = { row: 0, col: 0 };
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === "tableRow") at = { row: $from.index(d - 1), col: $from.index(d) };
  }

  const cell = editor.schema.nodes.tableCell;
  const lines: PMNode[] = [];
  for (let r = 0; r < rows; r++) {
    const source = node.child(Math.min(r, node.childCount - 1));
    const fresh = r >= node.childCount;
    const cells: PMNode[] = [];
    for (let c = 0; c < cols; c++) {
      // New rows are body rows even below a header; new columns follow their row (header or body).
      if (!fresh && c < source.childCount) cells.push(source.child(c));
      else cells.push((fresh ? cell : source.lastChild!.type).createAndFill()!);
    }
    lines.push(source.type.create(source.attrs, cells));
  }
  const next = node.type.create(node.attrs, lines);

  const row = Math.min(at.row, rows - 1);
  const col = Math.min(at.col, cols - 1);
  let inside = pos + 1;
  for (let r = 0; r < row; r++) inside += next.child(r).nodeSize;
  inside += 1;
  for (let c = 0; c < col; c++) inside += next.child(row).child(c).nodeSize;

  const tr = editor.state.tr.replaceWith(pos, pos + node.nodeSize, next);
  editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(inside + 1))));
}

const hasMerged = (table: PMNode) => {
  let merged = false;
  table.forEach((row) => row.forEach((cell) => (merged ||= cell.attrs.colspan > 1 || cell.attrs.rowspan > 1)));
  return merged;
};

/** Rebuilding cell by cell would break merged cells: the table's own row and column commands, at its last row and column, keep them. */
function resizeMerged(editor: Editor, pos: number, rows: number, cols: number) {
  const tr = editor.state.tr;
  let state = editor.state;
  for (let guard = 0; guard < MAX_ROWS + MAX_COLS; guard++) {
    const node = state.doc.nodeAt(pos)!;
    const map = TableMap.get(node);
    const step = node.childCount < rows ? addRowAfter : node.childCount > rows ? deleteRow : map.width < cols ? addColumnAfter : map.width > cols ? deleteColumn : null;
    if (!step) break;
    const byRow = step === addRowAfter || step === deleteRow;
    const cell = map.map[byRow ? (map.height - 1) * map.width : map.width - 1];
    state = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + 1 + cell + 1))));
    // One transaction, so one undo step.
    step(state, (t) => {
      t.steps.forEach((s) => tr.step(s));
      state = state.apply(t);
    });
  }
  editor.view.dispatch(tr.setSelection(editor.state.selection.map(tr.doc, tr.mapping)));
}

function tableElement(editor: Editor): Element | null {
  const { node } = editor.view.domAtPos(editor.state.selection.from);
  return (node instanceof Element ? node : node.parentElement)?.closest("table") ?? null;
}

export interface MenuItem {
  icon: LucideIcon;
  label: string;
  del?: boolean;
  disabled?: boolean;
  run: () => void;
}

const keep = (e: React.MouseEvent) => e.preventDefault();
const DEL = "not-disabled:hover:bg-[#3a1210] not-disabled:hover:text-[#ff8a80]";

/** A word in the bar that opens its actions spelled out: icons alone didn't say what they'd do. */
export function BarMenu({ label, items, open, onToggle }: { label: string; items: MenuItem[]; open: boolean; onToggle: () => void }) {
  return (
    <span className="relative">
      {/* Shape and colours otherwise come from the bar's own button rule (.fig-bar button). */}
      <button
        type="button"
        className={`flex w-auto items-center gap-1 py-0 pr-2 pl-[11px] font-mono text-[10px] tracking-[0.14em] uppercase ${open ? "bg-[#262626] text-white" : ""}`}
        aria-expanded={open}
        onMouseDown={keep}
        onClick={onToggle}
      >
        {label}
        <ChevronDown size={12} strokeWidth={2} />
      </button>
      {open && (
        <div
          className="absolute top-[calc(100%+8px)] left-0 flex min-w-[232px] origin-top-left animate-[bubble-in_120ms_ease-out] flex-col rounded-xl bg-ink p-1 shadow-[0_8px_24px_rgba(0,0,0,0.18)]"
          role="menu"
          onMouseDown={keep}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={`flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left font-sans text-[13px] text-[#e6e6e6] ${item.del ? DEL : "not-disabled:hover:bg-[#262626] not-disabled:hover:text-white"}`}
              disabled={item.disabled}
              onClick={item.run}
            >
              <item.icon size={14} strokeWidth={1.75} />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** The table's bar, above it as over a drawing: Claude edit, then structure. */
export function TableBubble({ editor, onAsk }: { editor: Editor; onAsk: () => void }) {
  const [menu, setMenu] = useState<"row" | "col" | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => ref.current?.contains(e.target as Node) || setMenu(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const t = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const table = e.isEditable ? tableAround(e) : null;
      const sel = e.state.selection;
      // A text selection inside a cell gets the selection bubble instead.
      if (!table || !(sel.empty || sel instanceof CellSelection)) return null;
      return { rows: table.node.childCount, cols: TableMap.get(table.node).width, merge: e.can().mergeCells(), split: e.can().splitCell() };
    },
  });
  if (!t) return null;

  const run = () => editor.chain().focus();
  const act = (fn: () => void) => () => {
    fn();
    setMenu(null);
  };

  const ask = () => {
    const table = tableAround(editor);
    if (!table) return;
    const { node, pos } = table;
    const first = pos + 2;
    const last = pos + node.nodeSize - 2 - node.lastChild!.lastChild!.nodeSize;
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, first, last)));
    onAsk();
  };

  return (
    // Spans the text column so the bar centres over the table, as a drawing's does over the drawing. No
    // transition: it would slide down from the page top on mount, hiding the bar's scale-in.
    <Anchored
      editor={editor}
      find={tableElement}
      className="table-anchor pointer-events-none right-(--m-right) left-(--m-left) flex justify-center"
    >
      <div className="fig-bar table-bar" ref={ref}>
        <button type="button" className="fig-edit" title="Edit the table with AI (⌘J)" onMouseDown={keep} onClick={ask}>
          <Sparkle size={13} fill="currentColor" strokeWidth={0} />
          <span>Edit</span>
        </button>
        <span className="fig-sep" />
        <BarMenu
          label="Row"
          open={menu === "row"}
          onToggle={() => setMenu(menu === "row" ? null : "row")}
          items={[
            { icon: ArrowUp, label: "Insert row above", run: act(() => run().addRowBefore().run()) },
            { icon: ArrowDown, label: "Insert row below", run: act(() => run().addRowAfter().run()) },
            { icon: Minus, label: "Delete row", del: true, disabled: t.rows < 2, run: act(() => run().deleteRow().run()) },
          ]}
        />
        <BarMenu
          label="Column"
          open={menu === "col"}
          onToggle={() => setMenu(menu === "col" ? null : "col")}
          items={[
            { icon: ArrowLeft, label: "Insert column left", run: act(() => run().addColumnBefore().run()) },
            { icon: ArrowRight, label: "Insert column right", run: act(() => run().addColumnAfter().run()) },
            { icon: Minus, label: "Delete column", del: true, disabled: t.cols < 2, run: act(() => run().deleteColumn().run()) },
          ]}
        />
        {(t.merge || t.split) && (
          <>
            <span className="fig-sep" />
            <button
              type="button"
              className="flex w-auto items-center gap-1.5 py-0 pr-2.5 pl-2 font-mono text-[10px] tracking-[0.14em] uppercase"
              title={t.merge ? "Merge the selected cells" : "Split the merged cell"}
              onMouseDown={keep}
              onClick={() => (t.merge ? run().mergeCells().run() : run().splitCell().run())}
            >
              {t.merge ? <TableCellsMerge size={13} strokeWidth={1.75} /> : <TableCellsSplit size={13} strokeWidth={1.75} />}
              {t.merge ? "Merge" : "Split"}
            </button>
          </>
        )}
        <span className="fig-sep" />
        <button type="button" className={DEL} title="Delete table" aria-label="Delete table" onMouseDown={keep} onClick={() => run().deleteTable().run()}>
          <Trash2 size={14} strokeWidth={1.75} />
        </button>
      </div>
    </Anchored>
  );
}

/** Label and segmented buttons on one line, so structure tools take a line each. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="col-span-full grid grid-cols-[74px_minmax(0,1fr)] items-center gap-2">
      <span className={`${FP.label} cursor-default`}>{label}</span>
      <div className={FP.segmented}>{children}</div>
    </div>
  );
}

/** The panel's words, kept apart so a page can show it in another language by replacing them wholesale. */
export const tablePanelText = {
  label: "Table properties",
  table: "Table",
  reset: "Clear the table's fill and borders",
  rows: "Rows",
  cols: "Columns",
  header: "Header",
  yes: "Yes",
  no: "No",
  border: "Border",
  borderColor: "Border color",
  outline: "Outline",
  lines: "Lines",
  linesAll: "All lines",
  linesHorizontal: "Horizontal lines only",
  linesVertical: "Vertical lines only",
  linesNone: "No inner lines",
  tableBackground: "Table fill",
  cellBackground: (cells: number) => (cells > 1 ? `Fill of ${cells} cells` : "Cell fill"),
};

/** Inspector for the table holding the cursor, in the right gutter like a drawing's. */
export function TablePanel({ editor }: { editor: Editor }) {
  const t = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const table = tableAround(e);
      if (!table) return null;
      const { node, cell } = table;
      const sel = e.state.selection;
      return {
        rows: node.childCount,
        cols: TableMap.get(node).width,
        header: node.firstChild?.firstChild?.type.name === "tableHeader",
        background: (node.attrs.background as string | null) ?? null,
        borderColor: (node.attrs.borderColor as string | null) ?? null,
        borderWidth: node.attrs.borderWidth == null ? 1 : parseFloat(node.attrs.borderWidth as string),
        outline: node.attrs.outline !== "none",
        lines: (node.attrs.lines as string | null) ?? null,
        cellBackground: (cell?.attrs.background as string | null) ?? null,
        cells: sel instanceof CellSelection ? sel.ranges.length : 1,
      };
    },
  });
  if (!t) return null;

  const run = () => editor.chain().focus();

  /** Table-wide attrs go straight on the node: no focus change, so a typed or scrubbed field keeps it. */
  const setTable = (patch: Record<string, unknown>) => {
    const table = tableAround(editor);
    if (!table) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(table.pos, undefined, { ...table.node.attrs, ...patch }));
  };

  const styled = t.background !== null || t.borderColor !== null || t.borderWidth !== 1 || !t.outline || t.lines !== null;

  return (
    <section
      className={FP.root}
      aria-label={tablePanelText.label}
      // Keep the editor's selection (the cells being styled) unless a field is being typed into.
      onMouseDown={(e) => e.target instanceof HTMLInputElement || e.preventDefault()}
    >
      <header className={FP.head}>
        <span>
          {tablePanelText.table} · {t.rows} × {t.cols}
        </span>
        <span className="flex gap-0.5">
          <button
            type="button"
            className={FP.reset}
            disabled={!styled}
            onClick={() => setTable({ background: null, borderColor: null, borderWidth: null, outline: null, lines: null })}
            title={tablePanelText.reset}
            aria-label={tablePanelText.reset}
          >
            <RotateCcw size={12} strokeWidth={1.75} />
          </button>
        </span>
      </header>

      <div className={FP.section}>
        <NumberField label={tablePanelText.rows} value={t.rows} min={1} max={MAX_ROWS} unit="" deferred onChange={(n) => resizeTable(editor, n, t.cols)} />
        <NumberField label={tablePanelText.cols} value={t.cols} min={1} max={MAX_COLS} unit="" deferred onChange={(n) => resizeTable(editor, t.rows, n)} />
        <Row label={tablePanelText.header}>
          <button type="button" className={FP.option(t.header)} onClick={() => t.header || run().toggleHeaderRow().run()}>
            {tablePanelText.yes}
          </button>
          <button type="button" className={FP.option(!t.header)} onClick={() => t.header && run().toggleHeaderRow().run()}>
            {tablePanelText.no}
          </button>
        </Row>
      </div>

      <div className={FP.section}>
        <NumberField label={tablePanelText.border} value={t.borderWidth} min={0} max={6} unit="px" onChange={(v) => setTable({ borderWidth: v === 1 ? null : `${v}px` })} />
        {t.borderWidth > 0 && (
          <>
            <Row label={tablePanelText.outline}>
              <button type="button" className={FP.option(t.outline)} onClick={() => setTable({ outline: null })}>
                {tablePanelText.yes}
              </button>
              <button type="button" className={FP.option(!t.outline)} onClick={() => setTable({ outline: "none" })}>
                {tablePanelText.no}
              </button>
            </Row>
            <Row label={tablePanelText.lines}>
              {LINES.map(({ value, icon: Icon, key }) => (
                <button
                  key={key}
                  type="button"
                  className={`${FP.option(t.lines === value)} grid place-items-center`}
                  onClick={() => setTable({ lines: value })}
                  title={tablePanelText[key]}
                  aria-label={tablePanelText[key]}
                  aria-pressed={t.lines === value}
                >
                  <Icon size={13} strokeWidth={1.75} />
                </button>
              ))}
            </Row>
            <Wide label={tablePanelText.borderColor}>
              <Swatches
                colors={BORDER_COLORS}
                value={t.borderColor ?? DEFAULT_BORDER}
                onChange={(c) => setTable({ borderColor: !c || c === DEFAULT_BORDER ? null : c })}
              />
            </Wide>
          </>
        )}
        <Wide label={tablePanelText.tableBackground}>
          <Swatches colors={TABLE_BACKGROUNDS} value={t.background} onChange={(c) => setTable({ background: c })} />
        </Wide>
      </div>

      <div className={FP.section}>
        <Wide label={tablePanelText.cellBackground(t.cells)}>
          <Swatches colors={CELL_BACKGROUNDS} value={t.cellBackground} onChange={(c) => editor.commands.setCellAttribute("background", c)} />
        </Wide>
      </div>
    </section>
  );
}
