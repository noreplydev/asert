import { getSchema } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import TextAlign from "@tiptap/extension-text-align";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { Placeholder, Selection } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import { DragSelect } from "./dragSelect";
import { Figure } from "./figure";
import { Pagination } from "./pagination";
import { AiSuggestions } from "./suggestions";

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
  Figure,
  Placeholder.configure({ placeholder: "Empieza a escribir…" }),
  // Keeps the selection painted while focus is in the AI bar, so the user sees what Claude will edit.
  Selection.configure({ className: "ai-target" }),
  AiSuggestions,
  Pagination,
  DragSelect,
];

export const schema = getSchema(extensions);
