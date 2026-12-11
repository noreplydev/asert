import { Extension } from "@tiptap/core";
import { formatMargins, parseMargins } from "./margins";

let probe: CanvasRenderingContext2D | null = null;

/** Any CSS colour as #rrggbb (what the PDF paints), or null: a canvas normalises what it is given. */
function toHex(value: string | null): string | null {
  if (!value) return null;
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) return null;
  // An invalid colour leaves fillStyle as it was: two different starting points tell it apart.
  const read = (start: string) => {
    probe!.fillStyle = start;
    probe!.fillStyle = value.trim();
    return probe!.fillStyle;
  };
  const hex = read("#000000");
  return hex === read("#ffffff") && /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
}

/**
 * A sheet's background and margins, carried by a block that starts on it (pagination.ts applies them) rather than
 * by page number: they stay with the page's content when text above pushes it on to another sheet.
 */
export const PageSettings = Extension.create({
  name: "pageSettings",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading", "bulletList", "orderedList", "taskList", "blockquote", "codeBlock", "horizontalRule", "table", "figure"],
        attributes: {
          pageBg: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el) => toHex(el.getAttribute("data-page-bg")),
            renderHTML: (attrs) => (attrs.pageBg ? { "data-page-bg": attrs.pageBg } : {}),
          },
          pageMargins: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el) => {
              const m = parseMargins(el.getAttribute("data-page-margins"));
              return m && formatMargins(m);
            },
            renderHTML: (attrs) => (attrs.pageMargins ? { "data-page-margins": attrs.pageMargins } : {}),
          },
        },
      },
    ];
  },
});
