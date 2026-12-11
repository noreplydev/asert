import { Extension, getSchema } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { Placeholder, Selection } from "@tiptap/extensions";
import { NodeSelection, Plugin, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { BlockGap } from "./blockGap";
import { DragSelect } from "./dragSelect";
import { GoogleFonts } from "./fonts";
import { FontWeight, TagBold } from "./fontWeight";
import { Figure } from "./figure";
import { PasteImage } from "./imageFigure";
import { Pagination } from "./pagination";
import { AiSuggestions } from "./suggestions";
import { BlockLineHeight } from "./lineHeight";
import { PageSettings } from "./pageSettings";
import { PageFill } from "./pageBreak";
import { TableResize, columnCount, parseCols, tableWidth } from "./tableResize";

/** The DOM serializes colours as rgb(); the panel's swatches compare hex. */
function toHex(value: string): string {
  const m = value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
  return m ? "#" + m.slice(1).map((n) => (+n).toString(16).padStart(2, "0")).join("") : value;
}

/** A node attribute stored as one inline style property; null leaves it out. */
function styleAttr(name: string, prop: string) {
  return {
    default: null,
    parseHTML: (el: HTMLElement) => toHex(el.style.getPropertyValue(prop).trim()) || null,
    renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { style: `${prop}: ${attrs[name]}` } : {}),
  };
}

/** A `data-<name>` attribute restricted to `values`; null (absent) is the default look, so anything else from the model is dropped. */
function dataAttr(name: string, values: string[]) {
  return {
    default: null,
    parseHTML: (el: HTMLElement) => {
      const v = el.getAttribute(`data-${name}`);
      return v && values.includes(v) ? v : null;
    },
    renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [`data-${name}`]: attrs[name] } : {}),
  };
}

/** The table the cursor is in, marked like a selected drawing: it's what the table panel and bar act on. */
function activeTable(state: EditorState): DecorationSet {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name !== "table") continue;
    const pos = $from.before(d);
    return DecorationSet.create(state.doc, [Decoration.node(pos, pos + $from.node(d).nodeSize, { class: "table-active" })]);
  }
  return DecorationSet.empty;
}

/** ProseMirror selects a leaf only when the click lands inside its box, and a divider's is 1px: the hit area drawn around it (styles.css) must select it too. */
const DividerClick = Extension.create({
  name: "dividerClick",
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleDOMEvents: {
          mousedown(view, e) {
            const hr = e.button === 0 && (e.target as HTMLElement).closest?.("hr");
            if (!hr || !view.dom.contains(hr)) return false;
            let at = -1;
            view.state.doc.descendants((_, pos) => {
              if (at < 0 && view.nodeDOM(pos) === hr) at = pos;
              return at < 0;
            });
            if (at < 0) return false;
            e.preventDefault();
            view.focus();
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)));
            return true;
          },
        },
      },
    }),
  ],
});

export const extensions = [
  StarterKit.configure({
    bold: false,
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true },
  }),
  DividerClick,
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  Highlight.configure({ multicolor: true }),
  TextStyle,
  Color,
  TagBold,
  FontFamily,
  FontWeight,
  GoogleFonts,
  FontSize,
  TaskList,
  TaskItem.configure({ nested: true }),
  // No node view or colgroup: the <table> itself is the top-level DOM block pagination and the PDF measure,
  // and its canonical line stays short enough to diff and send to Claude.
  Table.extend({
    addAttributes: () => ({
      // As custom properties: the borders are drawn by every cell, not by the <table>.
      background: styleAttr("background", "--table-bg"),
      borderColor: styleAttr("borderColor", "--table-border"),
      borderWidth: styleAttr("borderWidth", "--table-border-width"),
      outline: dataAttr("outline", ["none"]),
      lines: dataAttr("lines", ["horizontal", "vertical", "none"]),
      cols: { default: null, parseHTML: (el: HTMLElement) => parseCols(el), renderHTML: () => ({}) },
      width: tableWidth,
    }),
    // A <colgroup> only once columns are sized: fixed layout takes their shares from it.
    renderHTML: ({ node, HTMLAttributes }) => {
      const cols = node.attrs.cols as number[] | null;
      return cols && cols.length === columnCount(node)
        ? ["table", HTMLAttributes, ["colgroup", ...cols.map((w) => ["col", { style: `width: ${w}%` }])], ["tbody", 0]]
        : ["table", HTMLAttributes, ["tbody", 0]];
    },
    addProseMirrorPlugins() {
      return [...(this.parent?.() ?? []), new Plugin({ props: { decorations: activeTable } })];
    },
  }).configure({ View: null }),
  TableRow.extend({
    addAttributes: () => ({
      height: {
        default: null,
        parseHTML: (el: HTMLElement) => parseFloat(el.style.height) || null,
        renderHTML: (attrs: Record<string, unknown>) => (attrs.height ? { style: `height: ${attrs.height}px` } : {}),
      },
    }),
  }),
  TableResize,
  TableHeader.extend({ addAttributes() { return { ...this.parent?.(), background: styleAttr("background", "background-color") }; } }),
  TableCell.extend({ addAttributes() { return { ...this.parent?.(), background: styleAttr("background", "background-color") }; } }),
  Figure,
  PageFill,
  PageSettings,
  BlockLineHeight,
  PasteImage,
  Placeholder.configure({ placeholder: "Double-click to generate with AI…" }),
  // Keeps the selection painted while focus is in the AI bar, so the user sees what Claude will edit.
  Selection.configure({ className: "ai-target" }),
  AiSuggestions,
  Pagination,
  DragSelect,
  BlockGap,
];

export const schema = getSchema(extensions);
