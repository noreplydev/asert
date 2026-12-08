import { Extension } from "@tiptap/core";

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
 * A sheet's background, carried by a block that starts on it (pagination.ts paints it) rather than by page number:
 * the colour stays with the page's content when text above pushes it on to another sheet.
 */
export const PageBackground = Extension.create({
  name: "pageBackground",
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
        },
      },
    ];
  },
});
