import geistMedium from "../assets/fonts/Geist-Medium.ttf?url";
import geistRegular from "../assets/fonts/Geist-Regular.ttf?url";
import geistSemiBold from "../assets/fonts/Geist-SemiBold.ttf?url";
import monoRegular from "../assets/fonts/GeistMono-Regular.ttf?url";

/**
 * Generated drawings as HTML: Claude picks the technique (HTML/CSS, inline SVG, a scripted canvas).
 * Scripts mean the markup never touches the app's DOM. It runs in an iframe sandboxed without
 * allow-same-origin (an opaque origin: no app DOM, cookies or storage) under a CSP with no network,
 * laid out at a fixed design width and scaled to the figure, like an SVG viewBox.
 */

/** Width the drawing is designed at; the frame scales it to whatever width the figure has. */
export const DESIGN_WIDTH = 640;
/** Largest drawing kept in a document. */
export const MAX_HTML = 300_000;

let faces: Promise<string> | undefined;

/** Geist as data-URL faces: the sandbox can't fetch the app's fonts, and its snapshots need them inline. */
function fontFaces(): Promise<string> {
  const list: [string, string, number][] = [
    [geistRegular, "Geist", 400],
    [geistMedium, "Geist", 500],
    [geistSemiBold, "Geist", 600],
    [monoRegular, "Geist Mono", 400],
  ];
  faces ??= Promise.all(
    list.map(async ([url, family, weight]) => {
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/ttf;base64,${btoa(bin)}) format("truetype")}`;
    }),
  ).then((rules) => rules.join(""));
  return faces;
}

/**
 * Runs inside the sandbox before the drawing: reports its height, and answers snapshot requests by
 * rendering its own DOM (canvases swapped for their pixels) through an SVG foreignObject.
 */
const BOOT = `(() => {
  const post = (m) => parent.postMessage(Object.assign({ __figure: true }, m), "*");
  const size = () => post({ type: "size", height: Math.ceil(document.documentElement.getBoundingClientRect().height) });
  new ResizeObserver(size).observe(document.documentElement);
  addEventListener("load", () => document.fonts.ready.then(() => { size(); post({ type: "ready" }); }));
  addEventListener("message", async (e) => {
    const m = e.data;
    if (!m || m.__figure !== true || m.type !== "snapshot") return;
    try {
      await document.fonts.ready;
      const w = ${DESIGN_WIDTH};
      const h = Math.ceil(document.documentElement.getBoundingClientRect().height);
      const clone = document.documentElement.cloneNode(true);
      const live = document.querySelectorAll("canvas");
      clone.querySelectorAll("canvas").forEach((c, i) => {
        const img = document.createElement("img");
        img.src = live[i].toDataURL();
        img.setAttribute("style", (c.getAttribute("style") || "") + ";width:" + live[i].clientWidth + "px;height:" + live[i].clientHeight + "px");
        img.className = c.className;
        c.replaceWith(img);
      });
      clone.querySelectorAll("script").forEach((s) => s.remove());
      const xml = new XMLSerializer().serializeToString(clone);
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject width="100%" height="100%">' + xml + "</foreignObject></svg>";
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * m.scale);
      canvas.height = Math.round(h * m.scale);
      const ctx = canvas.getContext("2d");
      ctx.scale(m.scale, m.scale);
      ctx.drawImage(img, 0, 0, w, h);
      post({ type: "snapshot", id: m.id, url: canvas.toDataURL("image/png"), width: w, height: h });
    } catch (err) {
      post({ type: "snapshot", id: m.id, error: String(err) });
    }
  });
})();`;

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";

async function srcdoc(html: string): Promise<string> {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>${await fontFaces()}
html,body{margin:0;padding:0;background:transparent}
body{width:${DESIGN_WIDTH}px;font-family:Geist,Helvetica,Arial,sans-serif;color:#0a0a0a;-webkit-font-smoothing:antialiased}</style>
<script>${BOOT}</script></head><body>${html}</body></html>`;
}

/** Share of the drawing trimmed from each edge (0..1). */
export interface Crop {
  t: number;
  r: number;
  b: number;
  l: number;
}

export const NO_CROP: Crop = { t: 0, r: 0, b: 0, l: 0 };

interface Frame {
  iframe: HTMLIFrameElement;
  crop: Crop;
  fit: () => void;
  /** Resolves once the drawing has loaded and laid out. */
  ready: Promise<void>;
  height: number;
  onSize?: (height: number) => void;
  pending: Map<number, (r: { url?: string; error?: string }) => void>;
}

const frames = new Map<Window, Frame>();
let listening = false;
let nextSnapshot = 1;

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("message", (e) => {
    const frame = e.source && frames.get(e.source as Window);
    const m = e.data as { __figure?: boolean; type?: string; height?: number; id?: number; url?: string; error?: string };
    if (!frame || m?.__figure !== true) return;
    if (m.type === "size" && typeof m.height === "number") {
      // The drawing reports its own height; it's untrusted, so keep it sane.
      frame.height = Math.min(Math.max(Math.round(m.height), 1), 4000);
      frame.onSize?.(frame.height);
    } else if (m.type === "snapshot" && typeof m.id === "number") {
      frame.pending.get(m.id)?.({ url: typeof m.url === "string" && m.url.startsWith("data:image/png") ? m.url : undefined, error: m.error });
      frame.pending.delete(m.id);
    }
  });
}

const byElement = new WeakMap<Element, Frame>();

/**
 * Mounts a drawing into `host` (the styled art box). The frame is laid out at the design width and
 * scaled to the host's content width; the host's height follows.
 */
export function mountHtml(host: HTMLElement, html: string, crop: Crop = NO_CROP): void {
  listen();
  const stage = document.createElement("div");
  stage.className = "fig-html-stage";
  const iframe = document.createElement("iframe");
  iframe.className = "fig-html-frame";
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("referrerpolicy", "no-referrer");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.width = String(DESIGN_WIDTH);
  stage.appendChild(iframe);
  host.replaceChildren(stage);

  let resolveReady!: () => void;
  const frame: Frame = {
    iframe,
    crop,
    fit: () => {},
    ready: new Promise((r) => (resolveReady = r)),
    height: 0,
    pending: new Map(),
  };
  byElement.set(host, frame);

  // The cropped region is scaled to the box's width, unless that would make it taller than the box
  // may be (a sheet's text area): then to that height, centred, so a drawing never stretches the page.
  const fit = () => {
    const css = getComputedStyle(host);
    const n = (v: string) => parseFloat(v) || 0;
    const { t, r, b, l } = frame.crop;
    const fw = 1 - l - r;
    const fh = 1 - t - b;
    const inner = host.clientWidth - n(css.paddingLeft) - n(css.paddingRight);
    const maxOuter = n(css.maxHeight);
    const maxInner = maxOuter ? maxOuter - n(css.paddingTop) - n(css.paddingBottom) - n(css.borderTopWidth) - n(css.borderBottomWidth) : Infinity;
    let scale = inner > 0 ? inner / (DESIGN_WIDTH * fw) : 1;
    if (frame.height * fh * scale > maxInner && frame.height > 0) scale = maxInner / (frame.height * fh);
    iframe.style.height = `${frame.height}px`;
    iframe.style.transform = `translate(${-l * DESIGN_WIDTH * scale}px, ${-t * frame.height * scale}px) scale(${scale})`;
    stage.style.height = `${frame.height * fh * scale}px`;
    stage.style.width = `${DESIGN_WIDTH * fw * scale}px`;
  };
  frame.fit = fit;
  frame.onSize = () => {
    fit();
    resolveReady();
  };
  new ResizeObserver(fit).observe(host);

  iframe.addEventListener("load", () => {
    if (iframe.contentWindow) frames.set(iframe.contentWindow, frame);
  });
  void srcdoc(html).then((doc) => {
    iframe.srcdoc = doc;
    // contentWindow exists as soon as the iframe is in a document; register before its first message.
    if (iframe.contentWindow) frames.set(iframe.contentWindow, frame);
  });
}

/** Re-crops a mounted drawing in place, without reloading its frame. */
export function setHtmlCrop(host: Element, crop: Crop): void {
  const frame = byElement.get(host);
  if (!frame) return;
  frame.crop = crop;
  frame.fit();
}

/** Waits until the drawing in `host` has laid out (or gives up after `ms`). */
export function htmlReady(host: Element, ms = 4000): Promise<void> {
  const frame = byElement.get(host);
  if (!frame) return Promise.resolve();
  return Promise.race([frame.ready, new Promise<void>((r) => setTimeout(r, ms))]);
}

/**
 * A PNG of the drawing as shown (cropped), `pxWidth` pixels wide. The sandbox renders the whole
 * drawing; the crop is cut here, from an image that is ours, so the canvas stays readable.
 */
export async function snapshotHtml(host: Element, pxWidth: number): Promise<{ url: string; width: number; height: number }> {
  const frame = byElement.get(host);
  if (!frame?.iframe.contentWindow) throw new Error("El dibujo aún no se ha cargado.");
  await htmlReady(host);
  const { t, r, b, l } = frame.crop;
  const fw = 1 - l - r;
  const fh = 1 - t - b;
  const scale = pxWidth / (DESIGN_WIDTH * fw);
  const id = nextSnapshot++;
  const result = await new Promise<{ url?: string; error?: string }>((resolve) => {
    frame.pending.set(id, resolve);
    frame.iframe.contentWindow!.postMessage({ __figure: true, type: "snapshot", id, scale }, "*");
    setTimeout(() => resolve({ error: "timeout" }), 8000);
  });
  if (!result.url) throw new Error(`No se pudo capturar un dibujo (${result.error ?? "sin respuesta"}).`);
  if (!l && !r && !t && !b) return { url: result.url, width: DESIGN_WIDTH, height: frame.height };
  const full = new Image();
  full.src = result.url;
  await full.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(full.width * fw);
  canvas.height = Math.round(full.height * fh);
  canvas.getContext("2d")!.drawImage(full, -l * full.width, -t * full.height);
  return { url: canvas.toDataURL("image/png"), width: DESIGN_WIDTH * fw, height: frame.height * fh };
}

/** The first HTML document or fragment in a model reply, without fences or preamble. */
export function extractHtml(text: string): string | null {
  const unfenced = text.replace(/^[\s\S]*?```(?:html)?\s*\n/i, "").replace(/\n?```[\s\S]*$/, "");
  const start = unfenced.search(/<(!doctype|html|head|body|div|section|main|figure|svg|canvas|style|script|table|article)\b/i);
  if (start < 0) return null;
  let html = unfenced.slice(start).trim();
  // Keep only the body's contents: the sandbox supplies the document around it.
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  if (body) html = `${head ? (head[1].match(/<style[\s\S]*?<\/style>/gi) ?? []).join("") : ""}${body[1]}`;
  html = html.replace(/<\/?(html|head|body)\b[^>]*>|<!doctype[^>]*>/gi, "").trim();
  return html && html.length <= MAX_HTML ? html : null;
}
