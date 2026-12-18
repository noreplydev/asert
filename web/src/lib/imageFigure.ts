import { Extension } from "@tiptap/core";
import { NodeSelection, Plugin } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { type Crop, NO_CROP } from "./htmlFigure";
import { SHEET, columnAt, pageMargins } from "./pagination";

/**
 * Pasted images live in the document as figures carrying a data URL: the document is a single
 * localStorage entry, so there is nowhere else to keep the bytes, and every image is re-encoded
 * small enough to fit there.
 */

/** Dispatched on the editor DOM when a pasted image can't be used; `detail` is the message. */
export const IMAGE_ERROR_EVENT = "notes-image-error";

/** Longest data URL kept: localStorage holds ~5 MB for every document together. */
const MAX_SRC = 1_500_000;
/** Longest edge tried first, then smaller until the image fits MAX_SRC. */
const EDGES = [2400, 1800, 1200, 800];
/** Below this an already-compressed file is kept byte for byte. */
const KEEP_BYTES = 400_000;

const SRC = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/;

/** Only base64 raster data URLs reach an <img>: the value comes from stored, possibly pasted, HTML. */
export const imageSrc = (v: string | null | undefined): string | null => (v && v.length <= MAX_SRC && SRC.test(v) ? v : null);

export function imageRatio(v: string | null | undefined): number | null {
  const n = parseFloat(v ?? "");
  return n > 0.01 && n < 100 ? Math.round(n * 10000) / 10000 : null;
}

export const imageExtension = (src: string) => ({ jpeg: "jpg", png: "png", gif: "gif", webp: "webp" })[src.slice(11, src.indexOf(";"))] ?? "png";

const byElement = new WeakMap<Element, { src: string; crop: Crop; stage: HTMLElement; img: HTMLImageElement; ratio: number | null }>();

function fit(host: Element) {
  const m = byElement.get(host);
  if (!m) return;
  const { t, r, b, l } = m.crop;
  const fw = 1 - l - r;
  const fh = 1 - t - b;
  const ratio = m.ratio ?? (m.img.naturalHeight ? m.img.naturalWidth / m.img.naturalHeight : null);
  if (ratio) m.stage.style.aspectRatio = String((ratio * fw) / fh);
  Object.assign(m.img.style, { width: `${100 / fw}%`, height: `${100 / fh}%`, left: `${(-100 * l) / fw}%`, top: `${(-100 * t) / fh}%` });
}

/** Shows an image in `host` (the styled art box), cropped by sliding it inside a clipping stage. */
export function mountImage(host: HTMLElement, src: string, ratio: number | null, crop: Crop = NO_CROP): void {
  const stage = document.createElement("div");
  stage.className = "fig-img-stage";
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.draggable = false;
  stage.appendChild(img);
  host.replaceChildren(stage);
  byElement.set(host, { src, crop, stage, img, ratio });
  fit(host);
  // Only documents from before ratios were stored need the decoded size.
  if (!ratio) img.addEventListener("load", () => fit(host), { once: true });
}

export function setImageCrop(host: Element, crop: Crop): void {
  const m = byElement.get(host);
  if (!m) return;
  m.crop = crop;
  fit(host);
}

async function load(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

/** The image as shown, crop applied, at its own resolution. */
export async function croppedImage(src: string, crop: Crop | null | undefined): Promise<CanvasImageSource & { width: number; height: number }> {
  const img = await load(src);
  if (!crop) return img;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * (1 - crop.l - crop.r)));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * (1 - crop.t - crop.b)));
  canvas.getContext("2d")!.drawImage(img, -crop.l * img.naturalWidth, -crop.t * img.naturalHeight);
  return canvas;
}

/** A still for print, where the crop has to be baked in. */
export async function croppedSrc(src: string, crop: Crop | null | undefined): Promise<string> {
  const still = await croppedImage(src, crop);
  return still instanceof HTMLCanvasElement ? still.toDataURL(src.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png", 0.92) : src;
}

/** The crop of a mounted image, for export, which draws from the source and not the screen. */
export const mountedImage = (host: Element) => {
  const m = byElement.get(host);
  return m ? { src: m.src, crop: m.crop } : null;
};

function readFile(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function hasAlpha(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

/** WebP where the browser encodes it (sharp text at a fraction of PNG), else JPEG, or PNG to keep transparency. */
function encode(source: ImageBitmap, edge: number): string {
  const scale = Math.min(1, edge / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const webp = canvas.toDataURL("image/webp", 0.9);
  if (webp.startsWith("data:image/webp")) return webp;
  return hasAlpha(ctx, canvas.width, canvas.height) ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.9);
}

/** An image file as a data URL small enough to live in the document. */
export async function prepareImage(file: File): Promise<{ src: string; width: number; height: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Couldn't read the image.");
  }
  try {
    const { width, height } = bitmap;
    // GIFs too: re-encoding would freeze an animation.
    if (file.size <= KEEP_BYTES && /^image\/(jpeg|gif|webp)$/.test(file.type) && Math.max(width, height) <= EDGES[0]) {
      const src = imageSrc(await readFile(file));
      if (src) return { src, width, height };
    }
    for (const edge of EDGES) {
      const src = imageSrc(encode(bitmap, edge));
      if (src) return { src, width, height };
    }
    throw new Error("The image is too large to save in the document.");
  } finally {
    bitmap.close();
  }
}

/** Text in the clipboard wins: Office and others put a picture of copied text next to the text itself. */
function clipboardImage(data: DataTransfer | null): File | null {
  if (!data || data.getData("text/plain").trim()) return null;
  for (const item of Array.from(data.items)) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}

/**
 * Figures only ever sit at the top level (one canonical line each, hidden from Claude by line),
 * so the image takes the place of an empty line, or goes before or after the block the cursor is in.
 */
function insertImage(view: EditorView, src: string, ratio: number, naturalWidth: number) {
  const { state } = view;
  const type = state.schema.nodes.figure;
  const dom = view.dom as HTMLElement;
  const column = columnAt(view, state.selection.from);
  const margins = pageMargins(dom);
  // Screenshots come at device pixels; show them at the size they had on screen, never taller than a sheet.
  const shown = Math.min(naturalWidth / (window.devicePixelRatio || 1), (SHEET - margins.top - margins.bottom) * ratio);
  const share = column > 0 ? (shown / column) * 100 : 100;
  // Within a hair of the column is the column: no stray 99.7% width.
  const width = share >= 99 ? null : Math.max(5, Math.round(share * 10) / 10);
  const node = type.create({ src, ratio, width });

  const { selection } = state;
  const tr = state.tr;
  let pos: number;
  if (selection.$from.depth === 0) {
    pos = selection.to;
    tr.insert(pos, node);
  } else {
    const $from = selection.$from;
    const block = $from.node(1);
    const start = $from.before(1);
    if (block.isTextblock && !block.content.size) {
      pos = start;
      tr.replaceWith(start, $from.after(1), node);
    } else {
      pos = $from.depth === 1 && $from.parentOffset === 0 && selection.empty ? start : $from.after(1);
      tr.insert(pos, node);
    }
  }
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)).scrollIntoView());
  view.focus();
}

/** ⌘V / Ctrl+V of an image (a screenshot, "Copiar imagen") adds it as a figure. */
export const PasteImage = Extension.create({
  name: "pasteImage",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handlePaste(view, event) {
            if (!view.editable) return false;
            const file = clipboardImage(event.clipboardData);
            if (!file) return false;
            const fail = (message: string) => view.dom.dispatchEvent(new CustomEvent(IMAGE_ERROR_EVENT, { detail: message }));
            prepareImage(file)
              .then(({ src, width, height }) => {
                if (!view.isDestroyed) insertImage(view, src, width / height, width);
              })
              .catch((err) => fail(err instanceof Error ? err.message : String(err)));
            return true;
          },
        },
      }),
    ];
  },
});
