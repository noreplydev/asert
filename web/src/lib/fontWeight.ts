import { type Editor, Extension } from "@tiptap/core";
import Bold from "@tiptap/extension-bold";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fontWeight: {
      setFontWeight: (weight: number) => ReturnType;
      unsetFontWeight: () => ReturnType;
    };
  }
}

export const WEIGHTS = [
  { value: 100, label: "Thin" },
  { value: 200, label: "Extra Light" },
  { value: 300, label: "Light" },
  { value: 400, label: "Regular" },
  { value: 500, label: "Medium" },
  { value: 600, label: "Semibold" },
  { value: 700, label: "Bold" },
  { value: 800, label: "Extra Bold" },
  { value: 900, label: "Black" },
];

const parseWeight = (css: string): number | null => {
  const n = css === "bold" ? 700 : css === "normal" ? 400 : parseInt(css, 10);
  return n >= 100 && n <= 900 && n % 100 === 0 ? n : null;
};

/** Any of the nine weights on a run of text, as `font-weight` on its text style span. */
export const FontWeight = Extension.create({
  name: "fontWeight",
  addGlobalAttributes() {
    return [
      {
        types: ["textStyle"],
        attributes: {
          fontWeight: {
            default: null,
            parseHTML: (el) => parseWeight(el.style.fontWeight),
            renderHTML: (attrs) => (attrs.fontWeight ? { style: `font-weight: ${attrs.fontWeight}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setFontWeight:
        (weight) =>
        ({ chain }) =>
          chain().unsetMark("bold").setMark("textStyle", { fontWeight: weight }).run(),
      unsetFontWeight:
        () =>
        ({ chain }) =>
          chain().setMark("textStyle", { fontWeight: null }).removeEmptyTextStyle().run(),
    };
  },
});

/**
 * Bold from <strong> and <b> only. Stock Bold also reads any span's font-weight of 500 or more as bold, so a
 * Medium or Black run would reload as bold on top of its weight, and a Regular one would lose the bold around it.
 */
export const TagBold = Bold.extend({
  parseHTML() {
    return [{ tag: "strong" }, { tag: "b", getAttrs: (node) => (node as HTMLElement).style.fontWeight !== "normal" && null }];
  },
  addCommands() {
    // Bold over a weight would draw whichever of the two the marks happen to nest inside.
    const plain = ({ chain }: { chain: () => ReturnType<Editor["chain"]> }) => chain().setMark("textStyle", { fontWeight: null }).removeEmptyTextStyle();
    return {
      setBold: () => (props) => plain(props).setMark(this.name).run(),
      toggleBold: () => (props) => plain(props).toggleMark(this.name).run(),
      unsetBold: () => ({ commands }) => commands.unsetMark(this.name),
    };
  },
});
