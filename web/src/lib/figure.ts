import { Node } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { Decoration } from "@tiptap/pm/view";
import { acceptSuggestions, rejectSuggestions } from "./suggestions";

/** The first complete <svg>…</svg> in a model reply, ignoring any prose or fences around it. */
export function extractSvg(text: string): string | null {
  const start = text.search(/<svg[\s>]/i);
  const end = text.toLowerCase().lastIndexOf("</svg>");
  return start >= 0 && end > start ? text.slice(start, end + 6) : null;
}

export { cleanSvg, isFigureLine } from "./figureLine";
import { cleanSvg, cropSvg, formatCrop, parseCrop, parseFigureLine, renderArt } from "./figureLine";
import { type Crop, DESIGN_WIDTH, MAX_HTML, NO_CROP, setHtmlCrop } from "./htmlFigure";
import { imageExtension, imageRatio, imageSrc, setImageCrop } from "./imageFigure";
import { clipToSheet, pageSides, placeOnSheet, sheetOf } from "./pagination";

export type FigureAlign = "left" | "center" | "right";

/** Narrowest a figure can be, as a share of the text column: the precision widths are kept in, so it never vanishes. */
const MIN_WIDTH = 0.1;
/** Widest a free figure can be, ten sheets: past it on purpose, short of a slip of the pointer making it unusable. One in flow stops at its sheet's column. */
const MAX_WIDTH = 1000;
const within = (v: number, a: number, b: number) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));

/** Pointer travel before a press on a free figure becomes a move. */
const DRAG_SLOP = 3;

const icon = (paths: string) =>
  `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
/** Dispatched on the editor DOM by a figure's "Editar"; `detail` is the figure's position. */
export const FIGURE_EDIT_EVENT = "notes-figure-edit";

const ICONS = {
  edit: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/></svg>',
  left: icon('<path d="M21 5H3"/><path d="M15 12H3"/><path d="M17 19H3"/>'),
  center: icon('<path d="M21 5H3"/><path d="M17 12H7"/><path d="M19 19H5"/>'),
  right: icon('<path d="M21 5H3"/><path d="M21 12H9"/><path d="M21 19H7"/>'),
  inline: icon('<path d="M3 4h18"/><rect x="6" y="8" width="12" height="8" rx="1"/><path d="M3 20h18"/>'),
  wrap: icon('<path d="M3 3h18"/><rect x="3" y="7" width="8" height="8" rx="1"/><path d="M15 7h6"/><path d="M15 11h6"/><path d="M15 15h6"/><path d="M3 19h18"/>'),
  crop: icon('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>'),
  free: icon('<path d="M12 2v20"/><path d="m15 19-3 3-3-3"/><path d="m19 9 3 3-3 3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m9 5 3-3 3 3"/>'),
  download: icon('<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>'),
  back: icon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  check: icon('<path d="M20 6 9 17l-5-5"/>'),
  trash: icon('<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>'),
};

const px = (n: number) => `${Math.round(n)}px`;

export type FigureShadow = "none" | "soft" | "strong";

/** Box styling the inspector edits; px for sizes, % for opacity, null background is transparent. */
export interface FigureStyle {
  borderWidth: number;
  borderColor: string;
  radius: number;
  padding: number;
  background: string | null;
  shadow: FigureShadow;
  opacity: number;
}

export const STYLE_DEFAULTS: FigureStyle = {
  borderWidth: 0,
  borderColor: "#0a0a0a",
  radius: 0,
  padding: 0,
  background: null,
  shadow: "none",
  opacity: 100,
};

/** CSS for each shadow, and the same shadow for canvas (the PDF rasterizes the decorated drawing). */
export const SHADOWS: Record<Exclude<FigureShadow, "none">, { css: string; blur: number; y: number; alpha: number }> = {
  soft: { css: "0 2px 6px rgba(0,0,0,0.05), 0 12px 32px rgba(0,0,0,0.08)", blur: 32, y: 12, alpha: 0.1 },
  strong: { css: "0 6px 16px rgba(0,0,0,0.1), 0 24px 56px rgba(0,0,0,0.18)", blur: 56, y: 24, alpha: 0.2 },
};

/** Only plain hex colours reach the stylesheet: the values come from stored, possibly pasted, HTML. */
const hex = (v: string | null | undefined) => (v && /^#[0-9a-f]{3,8}$/i.test(v) ? v : null);
const clampInt = (min: number, max: number) => (v: string | null) => {
  const n = Math.round(parseFloat(v ?? ""));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};
const BORDER = clampInt(0, 24);
const RADIUS = clampInt(0, 120);
const PADDING = clampInt(0, 120);
const OPACITY = clampInt(10, 100);

/** Layout as the figure carries it in the document, so print and export place it the same way. */
function applyLayout(fig: HTMLElement, attrs: Record<string, unknown>) {
  const width = attrs.width as number | null;
  const align = attrs.align as FigureAlign;
  const free = attrs.free as boolean;
  const wrap = attrs.wrap as boolean;
  const toggle = (name: string, value: string | null) => (value === null ? fig.removeAttribute(name) : fig.setAttribute(name, value));
  const prop = (name: string, value: string | null) => (value === null ? fig.style.removeProperty(name) : fig.style.setProperty(name, value));

  toggle("data-width", width ? String(width) : null);
  prop("--fig-w", width ? `${width}%` : null);
  prop("--fig-k", width ? String(width / 100) : null);
  toggle("data-align", !free && align !== "center" ? align : null);
  toggle("data-free", free ? "" : null);
  toggle("data-on-sheet", free && attrs.onSheet ? "" : null);
  toggle("data-crop", attrs.crop ? formatCrop(attrs.crop as Crop) : null);
  toggle("data-flip", attrs.flip ? "" : null);
  toggle("data-wrap", wrap ? "" : null);
  // Pinned to its sheet, its offset from the anchor is only known once laid out: placeOnSheet writes it.
  const pinned = free && attrs.top != null;
  toggle("data-x", free ? String(attrs.x) : null);
  toggle("data-y", free && !pinned ? String(attrs.y) : null);
  toggle("data-top", pinned ? String(attrs.top) : null);
  prop("--fig-x", free ? px(attrs.x as number) : null);
  if (!pinned) prop("--fig-y", free ? px(attrs.y as number) : null);

  // Box styling: each value is written only when it differs from the default, so plain figures stay plain.
  const d = STYLE_DEFAULTS;
  const bw = attrs.borderWidth as number;
  const bc = attrs.borderColor as string;
  const radius = attrs.radius as number;
  const pad = attrs.padding as number;
  const bg = attrs.background as string | null;
  const shadow = attrs.shadow as FigureShadow;
  const opacity = attrs.opacity as number;
  toggle("data-border", bw !== d.borderWidth ? String(bw) : null);
  prop("--fig-bw", bw !== d.borderWidth ? px(bw) : null);
  toggle("data-border-color", bw && bc !== d.borderColor ? bc : null);
  prop("--fig-bc", bw && bc !== d.borderColor ? bc : null);
  toggle("data-radius", radius !== d.radius ? String(radius) : null);
  prop("--fig-r", radius !== d.radius ? px(radius) : null);
  toggle("data-padding", pad !== d.padding ? String(pad) : null);
  prop("--fig-pad", pad !== d.padding ? px(pad) : null);
  toggle("data-bg", bg);
  prop("--fig-bg", bg);
  toggle("data-shadow", shadow !== "none" ? shadow : null);
  prop("--fig-shadow", shadow !== "none" ? SHADOWS[shadow].css : null);
  toggle("data-opacity", opacity !== d.opacity ? String(opacity) : null);
  prop("--fig-op", opacity !== d.opacity ? String(opacity / 100) : null);

  if (!fig.getAttribute("style")) fig.removeAttribute("style");
}

const number = (attr: string) => (el: HTMLElement) => Math.round(parseFloat(el.getAttribute(attr) ?? "") || 0);

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "figure"
  );
}

/**
 * A generated drawing: one atomic block holding a sanitized inline SVG. Three layouts, as in Docs:
 * in line, on its own line; wrapped, floated to one side with the text flowing around it; free,
 * a zero-height anchor with the drawing over the text at an offset from it. All three travel
 * with the text around their block.
 */
export const Figure = Node.create({
  name: "figure",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      /** Older drawings: a sanitized inline SVG. */
      svg: { default: "", rendered: false },
      /** Current drawings: an HTML fragment, only ever run inside the sandboxed frame. */
      html: {
        default: null,
        rendered: false,
        parseHTML: (el) => {
          const v = el.getAttribute("data-html");
          return v && v.length <= MAX_HTML ? v : null;
        },
      },
      /** Pasted images: a base64 raster data URL, and its width / height so layout needs no decode. */
      src: { default: null, rendered: false, parseHTML: (el) => imageSrc(el.getAttribute("data-src")) },
      ratio: { default: null, rendered: false, parseHTML: (el) => imageRatio(el.getAttribute("data-ratio")) },
      /** What the user asked for, kept so the figure can be described or regenerated. */
      prompt: { default: "", rendered: false, parseHTML: (el) => el.getAttribute("data-prompt") ?? "" },
      /** Share of the text column, in %, past 100 to run beyond it; null fills it. */
      width: {
        default: null,
        rendered: false,
        parseHTML: (el) => {
          const n = parseFloat(el.getAttribute("data-width") ?? "");
          // In tenths: cropping narrows a figure by fractions, and its scale must hold.
          return n >= MIN_WIDTH && n <= MAX_WIDTH && n !== 100 ? Math.round(n * 10) / 10 : null;
        },
      },
      align: {
        default: "center",
        rendered: false,
        parseHTML: (el) => {
          const a = el.getAttribute("data-align");
          return a === "left" || a === "right" ? a : "center";
        },
      },
      free: { default: false, rendered: false, parseHTML: (el) => el.hasAttribute("data-free") },
      /** Mirrored left to right: a figure resized past its opposite edge turns over. */
      flip: { default: false, rendered: false, parseHTML: (el) => el.hasAttribute("data-flip") },
      /** Edges trimmed off the drawing, in its own unmirrored frame; the drawing keeps its scale, so the figure shrinks. */
      crop: { default: null, rendered: false, parseHTML: (el) => parseCrop(el.getAttribute("data-crop")) },
      /** Floats beside the text (left or right, from `align`) so the following text wraps around it. */
      wrap: { default: false, rendered: false, parseHTML: (el) => el.hasAttribute("data-wrap") && !el.hasAttribute("data-free") },
      /** Offset from the anchor, in CSS px: x from the text column's left edge, y from the anchor line. */
      x: { default: 0, rendered: false, parseHTML: number("data-x") },
      /** Free figures: `x` and the width count from the sheet's edge and width, as on paper, so margins never move or resize them. Older ones count from the text column until laid out once. */
      onSheet: { default: false, rendered: false, parseHTML: (el) => el.hasAttribute("data-on-sheet") },
      y: { default: 0, rendered: false, parseHTML: number("data-y") },
      /** Free figures: offset from the top of the sheet their anchor is on, so text added before them doesn't move them. Null on older ones, placed by `y` until laid out once. */
      top: {
        default: null,
        rendered: false,
        parseHTML: (el) => {
          const v = parseFloat(el.getAttribute("data-top") ?? "");
          return Number.isFinite(v) ? v : null;
        },
      },
      borderWidth: { default: STYLE_DEFAULTS.borderWidth, rendered: false, parseHTML: (el) => BORDER(el.getAttribute("data-border")) ?? 0 },
      borderColor: {
        default: STYLE_DEFAULTS.borderColor,
        rendered: false,
        parseHTML: (el) => hex(el.getAttribute("data-border-color")) ?? STYLE_DEFAULTS.borderColor,
      },
      radius: { default: STYLE_DEFAULTS.radius, rendered: false, parseHTML: (el) => RADIUS(el.getAttribute("data-radius")) ?? 0 },
      padding: { default: STYLE_DEFAULTS.padding, rendered: false, parseHTML: (el) => PADDING(el.getAttribute("data-padding")) ?? 0 },
      background: { default: null, rendered: false, parseHTML: (el) => hex(el.getAttribute("data-bg")) },
      shadow: {
        default: "none",
        rendered: false,
        parseHTML: (el) => {
          const v = el.getAttribute("data-shadow");
          return v === "soft" || v === "strong" ? v : "none";
        },
      },
      opacity: { default: STYLE_DEFAULTS.opacity, rendered: false, parseHTML: (el) => OPACITY(el.getAttribute("data-opacity")) ?? 100 },
    };
  },

  parseHTML() {
    return [
      {
        tag: "figure[data-figure]",
        getAttrs: (el) => {
          const html = (el as HTMLElement).getAttribute("data-html");
          if (html) return html.length <= MAX_HTML ? {} : false;
          const src = (el as HTMLElement).getAttribute("data-src");
          if (src) return imageSrc(src) ? {} : false;
          const svg = cleanSvg((el as HTMLElement).querySelector("svg")?.outerHTML ?? "");
          return svg ? { svg } : false;
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const fig = document.createElement("figure");
    fig.setAttribute("data-figure", "");
    // The page's settings and lock (pageSettings.ts) ride on any block, a figure included.
    for (const [k, v] of Object.entries(HTMLAttributes)) if (k.startsWith("data-page-")) fig.setAttribute(k, String(v));
    if (node.attrs.prompt) fig.setAttribute("data-prompt", node.attrs.prompt);
    applyLayout(fig, node.attrs);
    // HTML stays an inert attribute in the document; only the sandboxed frame ever runs it.
    if (node.attrs.html) fig.setAttribute("data-html", node.attrs.html);
    else if (node.attrs.src) {
      fig.setAttribute("data-src", node.attrs.src);
      if (node.attrs.ratio) fig.setAttribute("data-ratio", String(node.attrs.ratio));
    }
    // SVG was sanitized when parsed; every way into the document goes through parseHTML.
    else {
      fig.innerHTML = node.attrs.svg;
      // Printed and stored already cropped; the original viewBox rides along in data-viewbox.
      if (node.attrs.crop && fig.firstElementChild) cropSvg(fig.firstElementChild, node.attrs.crop);
    }
    return fig;
  },

  addNodeView() {
    return ({ node: initial, view, getPos, decorations: initialDecorations }) => {
      let node = initial;
      const fig = document.createElement("figure");
      fig.setAttribute("data-figure", "");
      fig.contentEditable = "false";
      // The box is what moves and resizes; editor chrome lives in it, outside the serialized form.
      const box = document.createElement("div");
      box.className = "fig-box";
      fig.appendChild(box);
      const setArt = (attrs: Record<string, unknown>) => {
        box.querySelector(":scope > .fig-art")?.remove();
        const art = renderArt({
          svg: attrs.svg as string,
          html: attrs.html as string | null,
          src: attrs.src as string | null,
          ratio: attrs.ratio as number | null,
          crop: attrs.crop as Crop | null,
        });
        if (art) box.prepend(art);
      };
      /** Re-crops the shown drawing in place: an SVG's viewBox, or the HTML frame's framing. */
      const showCrop = (crop: Crop | null) => {
        const art = box.querySelector(":scope > .fig-art");
        if (!art) return;
        if (art.classList.contains("fig-html")) setHtmlCrop(art, crop ?? NO_CROP);
        else if (art.classList.contains("fig-img")) setImageCrop(art, crop ?? NO_CROP);
        else cropSvg(art, crop);
      };
      setArt(node.attrs);

      const set = (attrs: Record<string, unknown>) => {
        const pos = getPos();
        if (typeof pos !== "number") return;
        const { selection } = view.state;
        const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
        // A leaf's markup change is a replace, which drops a node selection into the nearby text.
        if (selection instanceof NodeSelection && selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, pos));
        view.dispatch(tr);
      };
      const select = () => {
        const pos = getPos();
        if (typeof pos !== "number") return;
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
        view.focus();
      };
      /**
       * What a figure's offset and width count from, and the room either side a free one may reach into: the text
       * column, or for a free figure the whole sheet.
       */
      const column = (sheet = !!(node.attrs.free && node.attrs.onSheet)) => {
        const dom = view.dom as HTMLElement;
        const page = dom.closest<HTMLElement>(".page");
        if (sheet && page) return { left: page.getBoundingClientRect().left, width: page.offsetWidth, marginLeft: 0, marginRight: 0 };
        // In sheets the editor spans the sheet and its config's margins bound the column; without, the page's padding.
        const side = pageSides(fig);
        const style = page ? getComputedStyle(page) : null;
        const l = side?.left ?? 0;
        const r = side?.right ?? 0;
        return {
          left: dom.getBoundingClientRect().left + l,
          width: dom.clientWidth - l - r,
          marginLeft: side ? l : parseFloat(style?.paddingLeft ?? "") || 0,
          marginRight: side ? r : parseFloat(style?.paddingRight ?? "") || 0,
        };
      };
      /** A width in % of the text column as % of the sheet, or back. */
      const toSheet = (width: number | null) => Math.round(((width ?? 100) * column(false).width) / column(true).width * 10) / 10;
      const toColumn = (width: number | null) => Math.round(((width ?? 100) * column(true).width) / column(false).width * 10) / 10;
      const columnWidth = () => (node.attrs.free && node.attrs.onSheet ? toColumn(node.attrs.width as number | null) : (node.attrs.width as number | null));

      const handles = (["left", "right"] as const).map((side) => {
        const h = document.createElement("div");
        h.className = `fig-handle ${side}`;
        h.addEventListener("pointerdown", (e) => resize(e, side));
        return h;
      });

      const bar = document.createElement("div");
      bar.className = "fig-bar";
      const button = (html: string, title: string, run: () => void) => {
        const b = document.createElement("button");
        b.type = "button";
        b.title = title;
        b.setAttribute("aria-label", title);
        b.innerHTML = html;
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("click", run);
        bar.appendChild(b);
        return b;
      };
      const sep = () => bar.appendChild(Object.assign(document.createElement("span"), { className: "fig-sep" }));

      // Same AI edit as for text: the app owns the prompt, the figure only says which one.
      const edit = button(`${ICONS.edit}<span>Edit</span>`, "Edit the figure with AI (⌘J)", () => {
        const pos = getPos();
        if (typeof pos === "number") view.dom.dispatchEvent(new CustomEvent(FIGURE_EDIT_EVENT, { detail: pos }));
      });
      edit.classList.add("fig-edit");
      const editSep = sep();
      const aligns = (["left", "center", "right"] as const).map((a) =>
        button(ICONS[a], { left: "Align left", center: "Center", right: "Align right" }[a], () => {
          if (node.attrs.wrap && a === "center") return;
          if (!node.attrs.free) return set({ align: a });
          // Free: snap to that edge of the text column, keeping the height it floats at.
          const col = column(false);
          const from = col.left - column().left;
          const w = box.getBoundingClientRect().width;
          set({ x: Math.round(from + { left: 0, center: (col.width - w) / 2, right: col.width - w }[a]) });
        }),
      );
      sep();
      const modes = {
        inline: button(ICONS.inline, "In line with text", () =>
          set({ free: false, wrap: false, x: 0, y: 0, top: null, onSheet: false, width: columnWidth() }),
        ),
        wrap: button(ICONS.wrap, "Wrap text", () => {
          if (node.attrs.wrap) return;
          // A float as wide as the column leaves no room to wrap into.
          const width = Math.min(columnWidth() ?? 100, 50);
          set({ free: false, wrap: true, x: 0, y: 0, top: null, onSheet: false, width, align: node.attrs.align === "right" ? "right" : "left" });
        }),
        free: button(ICONS.free, "In front of text (free position)", () => {
          if (node.attrs.free) return;
          // Start free exactly where it sits now, so switching doesn't move or resize anything.
          const x = box.getBoundingClientRect().left - column(true).left;
          const at = sheetOf(box);
          const width = toSheet(node.attrs.width as number | null);
          set({ free: true, onSheet: true, wrap: false, x: Math.round(x), y: 0, top: at ? Math.round(at.top - at.sheet) : 0, width });
        }),
      };
      sep();
      const cropButton = button(ICONS.crop, "Crop", () => setCropping(!fig.classList.contains("cropping")));
      function setCropping(on: boolean) {
        fig.classList.toggle("cropping", on);
        cropButton.classList.toggle("on", on);
      }
      const download = button(ICONS.download, "Download SVG", () => {
        const html = node.attrs.html as string | null;
        const src = node.attrs.src as string | null;
        if (src) {
          const a = document.createElement("a");
          a.href = src;
          a.download = `image.${imageExtension(src)}`;
          return a.click();
        }
        const file = html
          ? new Blob([`<!doctype html>\n<meta charset="utf-8">\n<body style="margin:0;width:${DESIGN_WIDTH}px">\n${html}\n</body>\n`], { type: "text/html" })
          : new Blob([node.attrs.svg], { type: "image/svg+xml" });
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${slug(node.attrs.prompt)}.${html ? "html" : "svg"}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      });
      const remove = button(ICONS.trash, "Delete figure", () => {
        const pos = getPos();
        if (typeof pos === "number") view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
        view.focus();
      });

      /**
       * Size and position mid-drag, not yet in the document. Repaints during the drag (pagination
       * moving the figure to the next sheet, for one) lay it out from these, not from the stored attrs.
       */
      let live: Record<string, unknown> = {};
      const layoutNow = () => {
        applyLayout(fig, { ...node.attrs, ...live });
        placeOnSheet(fig);
        // Pagination cuts it too, but only once it relays out, which a free figure being dragged never asks for.
        const art = box.querySelector<HTMLElement>(":scope > .fig-art");
        if (art) clipToSheet(art);
      };

      const sync = () => {
        layoutNow();
        // A photo isn't something Claude redraws.
        const image = !!node.attrs.src;
        edit.style.display = image ? "none" : "";
        editSep.style.display = image ? "none" : "";
        for (const [b, title] of [
          [download, image ? "Download image" : "Download SVG"],
          [remove, image ? "Delete image" : "Delete figure"],
        ] as const) {
          b.title = title;
          b.setAttribute("aria-label", title);
        }
        aligns.forEach((b, i) => b.classList.toggle("on", !node.attrs.free && ["left", "center", "right"][i] === node.attrs.align));
        aligns[1].disabled = node.attrs.wrap;
        const mode = node.attrs.free ? "free" : node.attrs.wrap ? "wrap" : "inline";
        for (const [name, b] of Object.entries(modes)) b.classList.toggle("on", name === mode);
      };

      /** Clamps a free figure to the sheet: the column plus its margins, and the document's height. */
      const bounds = (w: number, h: number) => {
        const col = column();
        const anchor = fig.getBoundingClientRect().top;
        const doc = (view.dom as HTMLElement).getBoundingClientRect();
        return {
          // Larger than the sheet, the range flips: it may slide only as far as it still covers it.
          x: (x: number) => within(x, -col.marginLeft, col.width - w + col.marginRight),
          y: (y: number) => within(y, doc.top - anchor, doc.bottom - anchor - h),
        };
      };

      /**
       * Top-level position to move a dragged figure to: before the first other block whose middle is
       * below the figure's new top edge, or the end of the document.
       */
      const dropTarget = (top: number, self: number): number => {
        let target = view.state.doc.content.size;
        let found = false;
        view.state.doc.forEach((_child, offset) => {
          if (found || offset === self) return;
          const dom = view.nodeDOM(offset);
          if (!(dom instanceof HTMLElement)) return;
          const r = dom.getBoundingClientRect();
          if (r.top + r.height / 2 > top) {
            target = offset;
            found = true;
          }
        });
        return target;
      };

      /** Moves the figure to another spot in the text; the node keeps its attrs except those given. */
      const moveTo = (target: number, attrs: Record<string, unknown>) => {
        const pos = getPos();
        if (typeof pos !== "number") return;
        const moved = node.type.create({ ...node.attrs, ...attrs });
        const tr = view.state.tr.delete(pos, pos + node.nodeSize);
        const at = tr.mapping.map(target);
        tr.insert(at, moved);
        tr.setSelection(NodeSelection.create(tr.doc, at));
        view.dispatch(tr);
        view.focus();
      };

      // Presses on the drawing are ours: select it, and if the pointer travels, move it. Free figures
      // follow the pointer to any offset; the others land between blocks where they're dropped.
      box.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest(".fig-bar, .fig-handle, .fig-crop-handle, .fig-review-bar")) return;
        e.preventDefault();
        select();
        // Moving it would drop the redraw Claude is working on or that awaits review; cropping has its own handles.
        if (fig.classList.contains("redrawing") || fig.classList.contains("reviewing") || fig.classList.contains("cropping")) return;
        box.setPointerCapture(e.pointerId);
        const free = node.attrs.free as boolean;
        const r = box.getBoundingClientRect();
        const clamp = bounds(r.width, r.height);
        // Dragged as an offset from the anchor, which is what the bounds speak; a pinned one stores it from its sheet.
        const y0Offset = parseFloat(fig.style.getPropertyValue("--fig-y")) || (node.attrs.y as number);
        const top0 = node.attrs.top as number | null;
        const placed = () => {
          const y = Math.round(clamp.y(y0Offset + dy));
          return { x: Math.round(clamp.x((node.attrs.x as number) + dx)), ...(top0 == null ? { y } : { top: Math.round(top0 + y - y0Offset) }) };
        };
        const x0 = e.clientX;
        const y0 = e.clientY;
        let dx = 0;
        let dy = 0;
        let moving = false;

        const move = (ev: PointerEvent) => {
          dx = ev.clientX - x0;
          dy = ev.clientY - y0;
          if (!moving && Math.hypot(dx, dy) < DRAG_SLOP) return;
          moving = true;
          fig.classList.add("moving");
          if (free) {
            live = placed();
            layoutNow();
          } else {
            box.style.transform = `translate(${dx}px, ${dy}px)`;
          }
        };
        const end = () => {
          box.removeEventListener("pointermove", move);
          box.removeEventListener("pointerup", end);
          box.removeEventListener("pointercancel", end);
          fig.classList.remove("moving");
          box.style.transform = "";
          live = {};
          if (!moving) return;
          if (free) return set(placed());
          const pos = getPos();
          if (typeof pos !== "number") return;
          // Wrapped figures float to whichever half of the column they were dropped on.
          const col = column();
          const side = r.left + dx + r.width / 2 < col.left + col.width / 2 ? "left" : "right";
          moveTo(dropTarget(r.top + dy, pos), node.attrs.wrap ? { align: side } : {});
        };
        box.addEventListener("pointermove", move);
        box.addEventListener("pointerup", end);
        box.addEventListener("pointercancel", end);
      });

      /**
       * Drags one edge. In flow, a centred figure grows on both sides, so the pointer moves half the
       * change; free, the opposite edge stays put and the left handle moves the figure's x with it.
       * Dragged past the opposite edge (the centre, in flow), the figure turns over and grows the other way.
       */
      function resize(e: PointerEvent, side: "left" | "right") {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const handle = e.currentTarget as HTMLElement;
        handle.setPointerCapture(e.pointerId);
        const col = column();
        const start = box.getBoundingClientRect().width;
        const x0 = e.clientX;
        const free = node.attrs.free as boolean;
        const flip0 = node.attrs.flip as boolean;
        const startX = node.attrs.x as number;
        const factor = !free && node.attrs.align === "center" ? 2 : 1;
        const dir = side === "right" ? 1 : -1;
        // Free: the edge that stays, in column px.
        const fixed = side === "right" ? startX : startX + start;
        let width = (start / col.width) * 100;
        let x = startX;
        let flip = flip0;
        fig.classList.add("resizing");

        const move = (ev: PointerEvent) => {
          const signed = start + dir * (ev.clientX - x0) * factor;
          flip = signed < 0 ? !flip0 : flip0;
          width = Math.round(Math.min(free ? MAX_WIDTH : 100, Math.max(MIN_WIDTH, (Math.abs(signed) / col.width) * 100)) * 10) / 10;
          const px = (width / 100) * col.width;
          // Grows away from the fixed edge on whichever side of it the pointer is.
          if (free) x = (side === "right") === signed >= 0 ? fixed : fixed - px;
          live = { width, x: Math.round(x), flip };
          layoutNow();
          // An empty transaction: pagination re-lays the sheets as the drawing grows, before release.
          if (!free) view.dispatch(view.state.tr.setMeta("addToHistory", false));
        };
        const end = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", end);
          handle.removeEventListener("pointercancel", end);
          fig.classList.remove("resizing");
          live = {};
          // A free figure keeps an explicit width; one in flow let go at the column's width goes back to "fill the column".
          set({ width: !free && Math.abs(width - 100) < 0.5 ? null : width, x: Math.round(x), flip });
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", end);
        handle.addEventListener("pointercancel", end);
      }

      /**
       * Drags one edge inward to trim it (outward to give it back). The drawing keeps its scale:
       * trimming a side narrows the figure, and a free figure's left edge stays where it was dragged to.
       */
      function cropDrag(e: PointerEvent, edge: "t" | "r" | "b" | "l") {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const handle = e.currentTarget as HTMLElement;
        handle.setPointerCapture(e.pointerId);
        const art = box.querySelector(":scope > .fig-art");
        if (!art) return;
        const ar = art.getBoundingClientRect();
        const c0 = (node.attrs.crop as Crop | null) ?? NO_CROP;
        const fw0 = 1 - c0.l - c0.r;
        const fh0 = 1 - c0.t - c0.b;
        const fullW = ar.width / fw0;
        const fullH = ar.height / fh0;
        const width0 = (node.attrs.width as number | null) ?? 100;
        const x0 = node.attrs.x as number;
        const free = node.attrs.free as boolean;
        const inFlow = !free && !node.attrs.wrap;
        const px0 = e.clientX;
        const py0 = e.clientY;
        const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max);
        let crop: Crop = c0;
        let width = width0;
        let x = x0;
        fig.classList.add("resizing");

        // Mirrored, the edge on screen is the drawing's other side, and moves the other way.
        const flipped = node.attrs.flip as boolean;
        const side = flipped && (edge === "l" || edge === "r") ? (edge === "l" ? "r" : "l") : edge;

        const move = (ev: PointerEvent) => {
          const dx = (ev.clientX - px0) * (flipped ? -1 : 1);
          const dy = ev.clientY - py0;
          crop = { ...c0 };
          if (side === "l") crop.l = clamp(c0.l + dx / fullW, 0.9 - c0.r);
          if (side === "r") crop.r = clamp(c0.r - dx / fullW, 0.9 - c0.l);
          if (side === "t") crop.t = clamp(c0.t + dy / fullH, 0.9 - c0.b);
          if (side === "b") crop.b = clamp(c0.b - dy / fullH, 0.9 - c0.t);
          width = Math.min(free ? MAX_WIDTH : 100, Math.max(MIN_WIDTH, (width0 * (1 - crop.l - crop.r)) / fw0));
          if (free && edge === "l") x = x0 + (crop[side] - c0[side]) * fullW;
          const kept = crop.t + crop.r + crop.b + crop.l > 0 ? crop : null;
          live = { crop: kept, width: Math.round(width * 10) / 10, x: Math.round(x) };
          layoutNow();
          showCrop(kept);
          if (!free) view.dispatch(view.state.tr.setMeta("addToHistory", false));
        };
        const end = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", end);
          handle.removeEventListener("pointercancel", end);
          fig.classList.remove("resizing");
          live = {};
          const kept = crop.t + crop.r + crop.b + crop.l > 0 ? crop : null;
          set({ crop: kept, width: inFlow && width >= 99.5 ? null : Math.round(width * 10) / 10, x: Math.round(x) });
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", end);
        handle.addEventListener("pointercancel", end);
      }
      const cropHandles = (["t", "r", "b", "l"] as const).map((edge) => {
        const h = document.createElement("div");
        h.className = `fig-crop-handle ${edge}`;
        h.addEventListener("pointerdown", (e) => cropDrag(e, edge));
        return h;
      });

      box.append(...handles, ...cropHandles, bar);
      sync();

      /** While Claude redraws: the frame keeps its size and an animation plays inside it. */
      let redraw: HTMLElement | null = null;
      const showRedraw = (label: string | null) => {
        fig.classList.toggle("redrawing", !!label);
        if (!label) {
          redraw?.remove();
          redraw = null;
          return;
        }
        if (redraw) return;
        redraw = document.createElement("div");
        redraw.className = "fig-redraw";
        const caption = document.createElement("span");
        caption.className = "fig-redraw-label";
        caption.textContent = label;
        caption.insertAdjacentHTML("beforeend", '<span class="sg-caret">█</span>');
        redraw.appendChild(caption);
        box.appendChild(redraw);
      };

      /**
       * A redraw is reviewed in place: the frame shows the new drawing, a toggle flips back to the one it
       * replaced (`line`), and accept/reject act on the suggestion.
       */
      let review: { id: string; line: string } | null = null;
      let reviewNodes: Element[] = [];
      const showReview = (next: { id: string; line: string } | null) => {
        if (next?.id === review?.id && next?.line === review?.line) return;
        reviewNodes.forEach((el) => el.remove());
        reviewNodes = [];
        box.classList.remove("show-old");
        review = next;
        const parsed = next ? parseFigureLine(next.line) : null;
        const previous = parsed ? renderArt(parsed.art) : null;
        fig.classList.toggle("reviewing", !!previous);
        if (!next || !previous) return;

        previous.classList.replace("fig-art", "fig-prev");
        box.prepend(previous);

        const rbar = document.createElement("div");
        rbar.className = "fig-review-bar";
        const rbutton = (html: string, cls: string, title: string, run: () => void) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = cls;
          b.title = title;
          b.innerHTML = html;
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", run);
          rbar.appendChild(b);
          return b;
        };
        const toggle = document.createElement("div");
        toggle.className = "fig-toggle";
        rbar.appendChild(toggle);
        const side = (label: string, old: boolean) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = label;
          b.classList.toggle("on", !old);
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", () => {
            box.classList.toggle("show-old", old);
            toggle.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
          });
          toggle.appendChild(b);
        };
        side("Previous", true);
        side("New", false);
        rbar.appendChild(Object.assign(document.createElement("span"), { className: "fig-sep" }));
        rbutton(`${ICONS.back}<span>Reject</span>`, "fig-reject", "Put the previous figure back", () => rejectSuggestions(view, [next.id]));
        rbutton(`${ICONS.check}<span>Accept</span>`, "fig-accept", "Keep the new figure", () => acceptSuggestions(view, [next.id]));
        box.appendChild(rbar);
        reviewNodes = [previous, rbar];
      };

      const readDecorations = (decos: readonly Decoration[]) => {
        let redrawLabel: string | null = null;
        let proposal: { id: string; line: string } | null = null;
        for (const d of decos) {
          const spec = d.spec as { figureRedraw?: string; figureReview?: { id: string; line: string } };
          if (spec.figureRedraw) redrawLabel = spec.figureRedraw;
          if (spec.figureReview) proposal = spec.figureReview;
        }
        showRedraw(redrawLabel);
        showReview(proposal);
      };
      readDecorations(initialDecorations);

      // Older free figures count from their anchor and the text column: moved once on to their sheet, where they sit now.
      let pinning = false;
      const older = () => node.attrs.free && (node.attrs.top == null || !node.attrs.onSheet);
      const pin = () => {
        if (pinning || !older()) return;
        pinning = true;
        requestAnimationFrame(() => {
          pinning = false;
          const pos = getPos();
          const at = sheetOf(fig);
          if (typeof pos !== "number" || !at || !older()) return;
          const attrs = { ...node.attrs };
          if (attrs.top == null) Object.assign(attrs, { y: 0, top: Math.round(at.top + (attrs.y as number) - at.sheet) });
          if (!attrs.onSheet) {
            const col = column(false);
            const x = (attrs.x as number) + col.left - column(true).left;
            Object.assign(attrs, { onSheet: true, x: Math.round(x), width: toSheet(attrs.width as number | null) });
          }
          view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, attrs).setMeta("addToHistory", false));
        });
      };
      pin();

      return {
        dom: fig,
        update(next, decorations) {
          if (next.type !== node.type) return false;
          if (next.attrs.svg !== node.attrs.svg || next.attrs.html !== node.attrs.html || next.attrs.src !== node.attrs.src) setArt(next.attrs);
          else if (formatCrop(next.attrs.crop ?? NO_CROP) !== formatCrop(node.attrs.crop ?? NO_CROP)) showCrop(next.attrs.crop);
          node = next;
          sync();
          readDecorations(decorations);
          pin();
          return true;
        },
        selectNode: () => fig.classList.add("ProseMirror-selectednode"),
        deselectNode: () => {
          fig.classList.remove("ProseMirror-selectednode");
          setCropping(false);
        },
        // The bar and handles are UI, and presses on the drawing are handled above (select, then move).
        stopEvent: (event) => !!(event.target as HTMLElement).closest?.(".fig-box"),
        ignoreMutation: () => true,
      };
    };
  },
});
