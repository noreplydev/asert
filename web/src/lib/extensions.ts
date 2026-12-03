import { getSchema } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { Placeholder, Selection } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import { BlockGap } from "./blockGap";
import { DragSelect } from "./dragSelect";
import { Figure } from "./figure";
import { PasteImage } from "./imageFigure";
import { Pagination } from "./pagination";
import { AiSuggestions } from "./suggestions";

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

export const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true },
  }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  Highlight.configure({ multicolor: true }),
  TextStyle,
  Color,
  FontFamily,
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
    }),
    renderHTML: ({ HTMLAttributes }) => ["table", HTMLAttributes, ["tbody", 0]],
  }).configure({ View: null }),
  TableRow,
  TableHeader.extend({ addAttributes() { return { ...this.parent?.(), background: styleAttr("background", "background-color") }; } }),
  TableCell.extend({ addAttributes() { return { ...this.parent?.(), background: styleAttr("background", "background-color") }; } }),
  Figure,
  PasteImage,
  Placeholder.configure({ placeholder: "Doble clic para generar con IA…" }),
  // Keeps the selection painted while focus is in the AI bar, so the user sees what Claude will edit.
  Selection.configure({ className: "ai-target" }),
  AiSuggestions,
  Pagination,
  DragSelect,
  BlockGap,
];

export const schema = getSchema(extensions);
