import DOMPurify from "dompurify";
import { type Crop, mountHtml } from "./htmlFigure";
import { imageRatio, imageSrc, mountImage } from "./imageFigure";

/** A canonical line holding a generated drawing. Own module: suggestions and the figure node both need it. */
export const isFigureLine = (html: string) => html.startsWith("<figure data-figure");

/**
 * Model-written SVG, made safe to inline: no scripts, handlers or external fetches, and no
 * <style>, which inside inline SVG would restyle the whole page. Null when nothing drawable is left.
 */
export function cleanSvg(raw: string): string | null {
  const clean = DOMPurify.sanitize(raw, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["style", "image", "foreignObject", "a", "script"],
    FORBID_ATTR: ["href", "xlink:href"],
  });
  // Detached and already sanitized: nothing here runs or loads.
  const holder = document.createElement("div");
  holder.innerHTML = clean;
  const svg = holder.querySelector(":scope > svg");
  if (!svg) return null;

  // Scale to the column: the viewBox keeps the proportions, the CSS sets the width.
  const w = parseFloat(svg.getAttribute("width") ?? "");
  const h = parseFloat(svg.getAttribute("height") ?? "");
  if (!svg.getAttribute("viewBox") && w > 0 && h > 0) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  if (!svg.getAttribute("viewBox")) return null;
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.removeAttribute("style");
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");

  // Canonical HTML is one block per line.
  return svg.outerHTML.replace(/\s*\n\s*/g, " ");
}

/** What a figure draws: an inline SVG (older drawings), sandboxed HTML, or a pasted image. */
export interface Art {
  svg: string;
  html: string | null;
  src?: string | null;
  ratio?: number | null;
  crop?: Crop | null;
}

/** `data-crop`: "top right bottom left", each a % of the drawing trimmed from that edge. */
export function parseCrop(value: string | null | undefined): Crop | null {
  const n = (value ?? "").trim().split(/\s+/).map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v) || v < 0 || v > 90)) return null;
  const [t, r, b, l] = n.map((v) => v / 100);
  if (t + b > 0.9 || l + r > 0.9 || t + r + b + l === 0) return null;
  return { t, r, b, l };
}

export const formatCrop = (c: Crop) => [c.t, c.r, c.b, c.l].map((v) => Math.round(v * 1000) / 10).join(" ");

/** An SVG cropped by narrowing its viewBox to the kept region. */
export function cropSvg(el: Element, crop: Crop | null | undefined, original?: string | null) {
  const base = original ?? el.getAttribute("data-viewbox") ?? el.getAttribute("viewBox");
  if (!base) return;
  el.setAttribute("data-viewbox", base);
  const [x, y, w, h] = base.split(/[\s,]+/).map(Number);
  if (![x, y, w, h].every(Number.isFinite)) return;
  const c = crop ?? { t: 0, r: 0, b: 0, l: 0 };
  el.setAttribute("viewBox", `${x + c.l * w} ${y + c.t * h} ${w * (1 - c.l - c.r)} ${h * (1 - c.t - c.b)}`);
}

/** The element that shows a drawing; it carries the figure's box styling, as `.fig-art`. */
export function renderArt({ svg, html, src, ratio, crop }: Art): HTMLElement | SVGElement | null {
  if (src) {
    const host = document.createElement("div");
    host.className = "fig-art fig-img";
    mountImage(host, src, ratio ?? null, crop ?? undefined);
    return host;
  }
  if (html) {
    const host = document.createElement("div");
    host.className = "fig-art fig-html";
    mountHtml(host, html, crop ?? undefined);
    return host;
  }
  const holder = document.createElement("div");
  // Sanitized when parsed into the document; every way in goes through parseHTML.
  holder.innerHTML = svg;
  const el = holder.firstElementChild as SVGElement | null;
  el?.classList.add("fig-art");
  if (el && crop) cropSvg(el, crop);
  return el;
}

/** Reads a canonical figure line (inert parse) into its drawing and its layout/styling attributes. */
export function parseFigureLine(line: string): { art: Art; attrs: [string, string][] } | null {
  const doc = new DOMParser().parseFromString(line, "text/html");
  const fig = doc.body.querySelector("figure[data-figure]");
  if (!fig) return null;
  const html = fig.getAttribute("data-html");
  const src = html ? null : imageSrc(fig.getAttribute("data-src"));
  const ratio = imageRatio(fig.getAttribute("data-ratio"));
  const svg = html || src ? "" : (cleanSvg(fig.querySelector("svg")?.outerHTML ?? "") ?? "");
  if (!html && !src && !svg) return null;
  const crop = parseCrop(fig.getAttribute("data-crop"));
  const attrs = Array.from(fig.attributes)
    .filter((a) => (a.name.startsWith("data-") || a.name === "style") && a.name !== "data-html" && a.name !== "data-src")
    .map((a) => [a.name, a.value] as [string, string]);
  return { art: { svg, html, src, ratio, crop }, attrs };
}

/** A proposed figure as a live element (for suggestion widgets), its drawing mounted. */
export function figureElement(line: string): HTMLElement | null {
  const parsed = parseFigureLine(line);
  if (!parsed) return null;
  const fig = document.createElement("figure");
  for (const [name, value] of parsed.attrs) fig.setAttribute(name, value);
  const art = renderArt(parsed.art);
  if (art) fig.appendChild(art);
  return fig;
}

function rewriteFigure(line: string, edit: (fig: Element) => void): string {
  const doc = new DOMParser().parseFromString(line, "text/html");
  const fig = doc.body.querySelector("figure[data-figure]");
  if (!fig) return line;
  edit(fig);
  return fig.outerHTML;
}

/** The same figure (layout, styling, prompt) drawing new HTML. */
export const withHtml = (line: string, html: string) =>
  rewriteFigure(line, (fig) => {
    fig.replaceChildren();
    fig.setAttribute("data-html", html);
    // A crop was cut for the old drawing; the new one starts whole.
    fig.removeAttribute("data-crop");
  });

/** The figure with its drawing as a still image, for print, where the sandboxed frame can't come along. */
export const withImage = (line: string, src: string) =>
  rewriteFigure(line, (fig) => {
    fig.removeAttribute("data-html");
    fig.removeAttribute("data-src");
    const img = fig.ownerDocument.createElement("img");
    img.className = "fig-art";
    img.src = src;
    img.alt = "";
    fig.replaceChildren(img);
  });
