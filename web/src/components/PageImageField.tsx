import type { EditorView } from "@tiptap/pm/view";
import { ImagePlus, RefreshCw, X } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { prepareImage } from "../lib/imageFigure";
import { MAX_ZOOM, type PageImage, formatPageImage, minZoom, newPageImage, parsePageImage, placeImage } from "../lib/pageImage";
import { previewSheetImage, setSheetImage } from "../lib/pagination";
import { FP, NumberField, Wide } from "./FigurePanel";
import { Throbber } from "./Throbber";

/** The sheet in small, px, at A4's ratio. */
const THUMB = { width: 88, height: 124.5 };
/** Quiet time after a change before it's written, so scrubbing a field is one undo step. */
const SETTLE = 300;
const NUDGE: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const ICON_BUTTON = "grid size-7 place-items-center rounded-[7px] border border-line bg-bg text-muted hover:bg-hover hover:text-ink";

interface Props {
  view: EditorView;
  sheet: number;
  /** pageImage.ts's format. */
  value: string | null;
  bg: string | null;
}

/** A page's background image: picked from a file, then placed by dragging it on a small copy of the page. */
export function PageImageField({ view, sheet, value, bg }: Props) {
  const file = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Shown on the page but not yet in the document. */
  const [draft, setDraft] = useState<PageImage | null>(null);
  const pending = useRef<PageImage | null>(null);
  const timer = useRef(0);
  const image = draft ?? parsePageImage(value);

  const flush = () => {
    clearTimeout(timer.current);
    const next = pending.current;
    pending.current = null;
    if (next && !view.isDestroyed) setSheetImage(view, sheet, formatPageImage(next));
  };
  const discard = () => {
    clearTimeout(timer.current);
    pending.current = null;
  };
  // Held until the next layout reports it back: `value` is still the old one right after the write.
  useEffect(() => {
    if (!pending.current) setDraft(null);
  }, [value]);
  const adjust = (patch: Partial<PageImage>) => {
    const from = pending.current ?? image;
    if (!from) return;
    const next = { ...from, ...patch };
    next.zoom = Math.max(minZoom(next.fit), next.zoom);
    pending.current = next;
    setDraft(next);
    previewSheetImage(view, sheet, formatPageImage(next));
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, SETTLE);
  };
  // Closing the panel mid-change keeps the change.
  const close = useRef(flush);
  close.current = flush;
  useEffect(() => () => close.current(), []);

  async function pick(picked: File | undefined) {
    if (!picked) return;
    setError(null);
    setLoading(true);
    try {
      const { src, width, height } = await prepareImage(picked);
      discard();
      if (!view.isDestroyed) setSheetImage(view, sheet, formatPageImage(newPageImage(src, width / height)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function drag(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !image) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.focus();
    el.setPointerCapture(e.pointerId);
    const { clientX, clientY } = e;
    const box = placeImage(image, THUMB.width, THUMB.height);
    // The side the image fits exactly has nowhere to go.
    const moved = (start: number, by: number, spare: number) => (Math.abs(spare) < 0.5 ? start : Math.min(100, Math.max(0, start + (by / spare) * 100)));
    const move = (ev: globalThis.PointerEvent) =>
      adjust({
        x: moved(image.x, ev.clientX - clientX, THUMB.width - box.width),
        y: moved(image.y, ev.clientY - clientY, THUMB.height - box.height),
      });
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  function nudge(e: KeyboardEvent) {
    const by = NUDGE[e.key];
    if (!by || !image) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const box = placeImage(image, THUMB.width, THUMB.height);
    // Past the sheet's edges the position runs the other way: the arrow always moves the image its own way.
    const to = (start: number, dir: number, spare: number) => Math.min(100, Math.max(0, start + dir * step * (spare < 0 ? -1 : 1)));
    adjust({ x: to(image.x, by[0], THUMB.width - box.width), y: to(image.y, by[1], THUMB.height - box.height) });
  }

  const input = (
    <input
      ref={file}
      type="file"
      accept="image/*"
      hidden
      onChange={(e) => {
        void pick(e.target.files?.[0]);
        // Picking the same file again is still a change.
        e.target.value = "";
      }}
    />
  );
  const problem = error && (
    <p className="m-0 text-[12px] leading-[1.4] text-[#d93025]" role="alert">
      {error}
    </p>
  );

  if (!image) {
    return (
      <Wide label="Image">
        <button
          type="button"
          className="flex h-7 w-full items-center justify-center gap-1.5 rounded-[7px] border border-line bg-bg text-[12px] text-ink not-disabled:hover:bg-hover disabled:text-muted"
          disabled={loading}
          onClick={() => file.current?.click()}
        >
          {loading ? <Throbber size={13} label="Adding the image" /> : <ImagePlus size={13} strokeWidth={1.75} />}
          {loading ? "Adding" : "Add image"}
        </button>
        {input}
        {problem}
      </Wide>
    );
  }

  const { left, top, width, height } = placeImage(image, THUMB.width, THUMB.height);
  return (
    <Wide label="Image">
      <div className="flex gap-3">
        <div
          className="relative shrink-0 cursor-grab touch-none overflow-hidden rounded-[5px] border border-line-strong bg-white outline-none focus-visible:shadow-[0_0_0_3px_var(--blue-soft)] active:cursor-grabbing"
          style={{ ...THUMB, boxSizing: "content-box", background: bg ?? undefined }}
          role="group"
          tabIndex={0}
          aria-label="Image position: drag, or use the arrow keys"
          title="Drag to move the image"
          onPointerDown={drag}
          onKeyDown={nudge}
        >
          <img className="pointer-events-none absolute max-w-none" src={image.src} alt="" draggable={false} style={{ left, top, width, height, opacity: image.opacity / 100 }} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <NumberField label="Zoom" value={image.zoom} min={minZoom(image.fit)} max={MAX_ZOOM} unit="%" onChange={(zoom) => adjust({ zoom })} />
          <NumberField label="Opacity" value={image.opacity} min={0} max={100} unit="%" onChange={(opacity) => adjust({ opacity })} />
          <div className="flex gap-1.5">
            <button type="button" className={ICON_BUTTON} title="Replace image" aria-label="Replace image" disabled={loading} onClick={() => file.current?.click()}>
              {loading ? <Throbber size={13} label="Adding the image" /> : <RefreshCw size={13} strokeWidth={1.75} />}
            </button>
            <button
              type="button"
              className={ICON_BUTTON}
              title="Remove image"
              aria-label="Remove image"
              onClick={() => {
                discard();
                setSheetImage(view, sheet, null);
              }}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>
      <div className={`${FP.segmented} mt-1`}>
        {(["fill", "fit"] as const).map((fit) => (
          <button key={fit} type="button" className={FP.option(image.fit === fit)} aria-pressed={image.fit === fit} onClick={() => adjust({ fit, zoom: 100, x: 50, y: 50 })}>
            {fit === "fill" ? "Fill" : "Fit"}
          </button>
        ))}
      </div>
      {input}
      {problem}
    </Wide>
  );
}
