import { Extension } from "@tiptap/core";

/**
 * Page padding: ordinary empty lines, to click into and type on. Below a page's content (`true`) they fill out the sheet
 * and whatever follows starts on the next one (pagination.ts); above it (`"top"`) they only push the content down, which
 * is how a page is centred: lines moved from below to above. Marked rather than plain so the review can tell them from
 * the empty lines the AI sometimes adds for nothing, which it drops (diff.ts). Lines split off one stay padding, so
 * writing there never moves what comes after.
 */
export const PageFill = Extension.create({
  name: "pageFill",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph"],
        attributes: {
          pageFill: {
            default: false,
            keepOnSplit: true,
            parseHTML: (el) => (el.getAttribute("data-page-fill") === "top" ? "top" : el.hasAttribute("data-page-fill")),
            renderHTML: (attrs) => (attrs.pageFill ? { "data-page-fill": attrs.pageFill === "top" ? "top" : "" } : {}),
          },
        },
      },
    ];
  },
});
