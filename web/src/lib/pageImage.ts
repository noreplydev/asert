import { imageRatio, imageSrc } from "./imageFigure";

/** A sheet's background image and how it's placed on it. */
export interface PageImage {
  src: string;
  /** Width over height, kept so the image can be placed before it decodes. */
  ratio: number;
  /** `fill` covers the sheet, cutting what's left over; `fit` shows the whole image. */
  fit: "fill" | "fit";
  /** % of the size `fit` gives it. */
  zoom: number;
  /** Where the spare (or cut) space goes, %, as in CSS background-position. */
  x: number;
  y: number;
  opacity: number;
}

export const MAX_ZOOM = 400;
/** Filling never uncovers the sheet. */
export const minZoom = (fit: PageImage["fit"]) => (fit === "fill" ? 100 : 10);

export const newPageImage = (src: string, ratio: number): PageImage => ({ src, ratio, fit: "fill", zoom: 100, x: 50, y: 50, opacity: 100 });

const tenth = (n: number) => Math.round(n * 10) / 10;

/** `data-page-image`: "fit zoom x y opacity ratio src", one attribute so the image and its placement travel and undo as one. */
export const formatPageImage = (i: PageImage) => [i.fit, i.zoom, tenth(i.x), tenth(i.y), i.opacity, i.ratio, i.src].join(" ");

export function parsePageImage(value: string | null | undefined): PageImage | null {
  const parts = (value ?? "").split(" ");
  if (parts.length !== 7) return null;
  const [fit, ...rest] = parts;
  const src = imageSrc(rest[5]);
  const ratio = imageRatio(rest[4]);
  const [zoom, x, y, opacity] = rest.slice(0, 4).map(Number);
  if ((fit !== "fill" && fit !== "fit") || !src || !ratio || ![zoom, x, y, opacity].every(Number.isFinite)) return null;
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  return { src, ratio, fit, zoom: clamp(zoom, minZoom(fit), MAX_ZOOM), x: clamp(x, 0, 100), y: clamp(y, 0, 100), opacity: clamp(opacity, 0, 100) };
}

/** Where the image lands on a `w` × `h` sheet, in the sheet's own units: the editor, its thumbnail and the PDF all place it by this. */
export function placeImage({ ratio, fit, zoom, x, y }: PageImage, w: number, h: number) {
  const byWidth = fit === "fill" ? ratio < w / h : ratio > w / h;
  const width = ((byWidth ? w : h * ratio) * zoom) / 100;
  const height = width / ratio;
  return { left: ((w - width) * x) / 100, top: ((h - height) * y) / 100, width, height };
}

const ATTR = /^(\s*<[a-z][a-z0-9]*\b[^>]*?\sdata-page-image=")([^"]*)"/;

/** Lines with each page image's bytes swapped for its index, as the AI gets them; `restore` puts back the ones it kept. */
export function hidePageImages(lines: string[]): { lines: string[]; restore: (text: string) => string } {
  const images: string[] = [];
  return {
    lines: lines.map((line) => line.replace(ATTR, (_, open: string, value: string) => `${open}${images.push(value) - 1}"`)),
    restore: (text) =>
      text
        .split("\n")
        // A locked line is already whole again: its value is no index, and stays.
        .map((line) => line.replace(ATTR, (_, open: string, value: string) => `${open}${/^\d+$/.test(value) ? (images[+value] ?? "") : value}"`))
        .join("\n"),
  };
}
