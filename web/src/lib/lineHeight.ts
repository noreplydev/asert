import { Extension } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    blockLineHeight: {
      setBlockLineHeight: (value: number) => ReturnType;
      unsetBlockLineHeight: () => ReturnType;
    };
  }
}

export const LINE_HEIGHTS = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.7, 2, 2.5];
const TYPES = ["paragraph", "heading", "horizontalRule"];

const parseLineHeight = (css: string): number | null => {
  const n = /^\d*\.?\d+$/.test(css.trim()) ? Number(css) : NaN;
  return n >= 0.5 && n <= 4 ? n : null;
};

/**
 * Line spacing per block, as a unitless `line-height`, so it scales with the block's own font size. A divider has no
 * lines: `--lh` scales the space around it instead (styles.css), 1.7 being its usual gap.
 */
export const BlockLineHeight = Extension.create({
  name: "blockLineHeight",
  addGlobalAttributes() {
    return [
      {
        types: TYPES,
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (el) => parseLineHeight(el.style.lineHeight),
            renderHTML: (attrs) => (attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}; --lh: ${attrs.lineHeight}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    const set =
      (lineHeight: number | null) =>
      ({ commands }: { commands: { updateAttributes: (type: string, attrs: Record<string, unknown>) => boolean } }) =>
        TYPES.map((type) => commands.updateAttributes(type, { lineHeight })).some(Boolean);
    return {
      setBlockLineHeight: (value) => set(value),
      unsetBlockLineHeight: () => set(null),
    };
  },
});
