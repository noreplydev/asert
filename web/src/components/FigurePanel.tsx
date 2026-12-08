import { RotateCcw } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useState } from "react";
import { type FigureShadow, STYLE_DEFAULTS } from "../lib/figure";
import { ColorMenu } from "./ColorPicker";

export type FigureAttrs = Record<string, unknown>;

interface Props {
  attrs: FigureAttrs;
  /** Claude is redrawing it, or its redraw awaits review: styling would discard that. */
  locked?: "request" | "review" | null;
  onChange: (patch: FigureAttrs) => void;
}

const BORDER_COLORS = ["#0a0a0a", "#a6a6a6", "#e9e9e9", "#0d5bff"];
const BACKGROUNDS = [null, "#ffffff", "#fafafa", "#eaf0ff"];
const SHADOW_OPTIONS: { value: FigureShadow; label: string }[] = [
  { value: "none", label: "No" },
  { value: "soft", label: "Suave" },
  { value: "strong", label: "Marcada" },
];
/** Pointer travel per unit when scrubbing a field's label. */
const SCRUB_PX = 2;

/** The inspector's pieces, shared with TablePanel. */
export const FP = {
  // Out past the gutter's padding, from just after the sheet's 1px outline to the canvas edge, unrolling
  // out of the sheet. Without a gutter it floats in the window's corner (left of the chat when that is open); the
  // landing's demo boxes it in.
  root: "@container/panel w-[calc(100%+var(--side-gap)-1px+var(--canvas-pad))] min-w-0 ml-[calc(1px-var(--side-gap))] border-y border-line bg-bg motion-safe:animate-[panel-unroll_360ms_cubic-bezier(0.2,0.7,0.2,1)_both] motion-safe:*:animate-[panel-content_240ms_ease-out_140ms_both] @max-[1240px]/doc:fixed @max-[1240px]/doc:right-4 @max-[1240px]/doc:bottom-4 @max-[1240px]/doc:z-25 @max-[1240px]/doc:m-0 @max-[1240px]/doc:w-[min(264px,calc(100vw-32px))] @max-[1240px]/doc:rounded-xl @max-[1240px]/doc:border @max-[1240px]/doc:shadow-[0_14px_40px_rgba(0,0,0,0.14)] @max-[1240px]/doc:motion-safe:animate-[bubble-in_160ms_ease-out] in-[.chat-open]:fixed in-[.chat-open]:right-[468px]! max-[900px]:in-[.chat-open]:right-[348px]! in-[.chat-open]:bottom-4 in-[.chat-open]:z-25 in-[.chat-open]:m-0 in-[.chat-open]:w-[min(264px,calc(100vw-32px))] in-[.chat-open]:rounded-xl in-[.chat-open]:border in-[.chat-open]:shadow-[0_14px_40px_rgba(0,0,0,0.14)] in-[.chat-open]:motion-safe:animate-[bubble-in_160ms_ease-out] in-[.ld-app]:ml-0 in-[.ld-app]:w-[min(248px,100%)] in-[.ld-app]:rounded-xl in-[.ld-app]:border",
  head: "flex h-9 items-center justify-between border-b border-line py-0 pr-3.5 pl-4 font-mono text-[10px] tracking-[0.14em] text-muted uppercase",
  reset:
    "grid size-6 place-items-center rounded-md border-none bg-transparent text-muted not-disabled:hover:bg-hover not-disabled:hover:text-ink disabled:text-line-strong",
  // Capped columns rather than a capped section, so the separators still run to the canvas edge.
  section:
    "grid grid-cols-[repeat(2,minmax(0,124px))] gap-x-2 gap-y-2.5 border-line px-4 py-3 [&+&]:border-t @max-[168px]/panel:grid-cols-[minmax(0,124px)]",
  label: "truncate font-mono text-[9px] tracking-[0.12em] text-faint uppercase select-none touch-none",
  segmented: "flex gap-0.5 rounded-lg border border-line bg-panel p-0.5",
  option: (on: boolean) =>
    `h-6 min-w-0 flex-[1_1_0] truncate rounded-md border-none px-px text-[11px] disabled:text-line-strong ${on ? "bg-bg text-ink shadow-[0_0_0_1px_var(--line),0_1px_2px_rgba(0,0,0,0.05)]" : "bg-transparent text-muted hover:text-ink"}`,
};
const STATIC = `${FP.label} cursor-default`;
// A red slash: no fill.
const NONE =
  "bg-[linear-gradient(to_top_right,transparent_calc(50%-0.75px),var(--del-rail)_calc(50%-0.75px),var(--del-rail)_calc(50%+0.75px),transparent_calc(50%+0.75px)),linear-gradient(var(--bg),var(--bg))]";
const SWATCH = (on: boolean) =>
  `relative size-[22px] cursor-pointer rounded-md border border-line-strong p-0 ${on ? "shadow-[0_0_0_2px_var(--bg),0_0_0_3.5px_var(--blue)]" : ""}`;

interface FieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (n: number) => void;
  /** Typing applies on Enter or blur only, and the label doesn't scrub: for values whose steps destroy content. */
  deferred?: boolean;
}

/**
 * A number with its unit, Figma-style: type it, step it with ↑↓ (⇧ for 10), or drag the label.
 * Typed values apply as soon as they're in range; anything else waits for Enter or blur, then clamps.
 */
export function NumberField({ label, value, min, max, unit, onChange, deferred }: FieldProps) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));
  const parse = (text: string) => Number(text.replace(",", ".").trim());

  const commit = () => {
    const n = parse(draft);
    if (draft.trim() && Number.isFinite(n)) onChange(clamp(n));
    setDraft(String(Number.isFinite(n) && draft.trim() ? clamp(n) : value));
  };

  const scrub = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const start = value;
    const move = (ev: PointerEvent) => onChange(clamp(start + (ev.clientX - x0) / SCRUB_PX));
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  return (
    <label className="flex min-w-0 flex-col gap-[5px]">
      {deferred ? (
        <span className={STATIC}>{label}</span>
      ) : (
        <span className={`${FP.label} cursor-ew-resize group-disabled/fields:cursor-default`} onPointerDown={scrub} title="Arrastra para ajustar">
          {label}
        </span>
      )}
      <span className="flex h-7 items-center rounded-[7px] border border-line bg-panel px-2 transition-[border-color,box-shadow,background-color] duration-120 focus-within:border-blue focus-within:bg-bg focus-within:shadow-[0_0_0_3px_var(--blue-soft)] hover:not-focus-within:border-line-strong">
        <input
          className="min-w-0 flex-1 border-none bg-transparent p-0 font-mono text-[12px] text-ink tabular-nums outline-none"
          inputMode="numeric"
          value={draft}
          aria-label={label}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = parse(e.target.value);
            if (!deferred && e.target.value.trim() && Number.isFinite(n) && n >= min && n <= max) onChange(Math.round(n));
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === "Escape") {
              setDraft(String(value));
              (e.target as HTMLInputElement).blur();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              onChange(clamp(value + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)));
            }
          }}
        />
        <span className="ml-1 shrink-0 font-mono text-[11px] text-faint">{unit}</span>
      </span>
    </label>
  );
}

export function Wide({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="col-span-full flex min-w-0 flex-col gap-[5px]">
      <span className={STATIC}>{label}</span>
      {children}
    </div>
  );
}

export function Swatches({
  colors,
  value,
  onChange,
  onPreview,
}: {
  colors: (string | null)[];
  value: string | null;
  onChange: (c: string | null) => void;
  /** Given, a dragged custom colour only shows here and reaches `onChange` once, on release. */
  onPreview?: (c: string) => void;
}) {
  const custom = value !== null && !colors.includes(value);
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.map((c) => (
        <button
          key={c ?? "none"}
          type="button"
          className={`${SWATCH(value === c)} ${c === null ? NONE : "bg-bg"}`}
          style={c ? { background: c } : undefined}
          title={c ?? "Sin fondo"}
          aria-label={c ?? "Sin fondo"}
          onClick={() => onChange(c)}
        />
      ))}
      <ColorMenu value={value} settle={!!onPreview} onChange={(c, done) => (done || !onPreview ? onChange(c) : c && onPreview(c))}>
        {({ ref, open, toggle }) => (
          <button
            ref={ref}
            type="button"
            className={`${SWATCH(custom || open)} bg-[conic-gradient(from_90deg,#ff4133,#f59100,#19c25c,#0d5bff,#7a45f0,#ff4133)]`}
            title="Otro color"
            aria-label="Otro color"
            aria-expanded={open}
            style={custom ? { background: value } : undefined}
            onClick={toggle}
          />
        )}
      </ColorMenu>
    </div>
  );
}

/** Inspector for the selected drawing, in the right gutter: box styling the bubble bar has no room for. */
export function FigurePanel({ attrs, locked, onChange }: Props) {
  const n = (key: string) => attrs[key] as number;
  const width = (attrs.width as number | null) ?? 100;
  const inFlow = !attrs.free && !attrs.wrap;
  const styled = (Object.keys(STYLE_DEFAULTS) as (keyof typeof STYLE_DEFAULTS)[]).some((k) => attrs[k] !== STYLE_DEFAULTS[k]);

  return (
    <section
      className={FP.root}
      aria-label={attrs.src ? "Propiedades de la imagen" : "Propiedades del dibujo"}
      // Keep the editor's focus (and node selection) unless a field is being typed into.
      onMouseDown={(e) => e.target instanceof HTMLInputElement || e.preventDefault()}
    >
      <header className={FP.head}>
        <span>{attrs.src ? "Imagen" : "Dibujo"}</span>
        <button type="button" className={FP.reset} disabled={!styled || !!locked} onClick={() => onChange({ ...STYLE_DEFAULTS })} title="Quitar borde, fondo y efectos">
          <RotateCcw size={12} strokeWidth={1.75} />
        </button>
      </header>

      {locked && (
        <p className="m-0 border-b border-line bg-blue-soft px-4 py-2.5 text-[12px] leading-[1.4] text-blue" role="status">
          {locked === "request" ? "Redibujando: los estilos se editan al terminar." : "Acepta o rechaza el nuevo dibujo para editar sus estilos."}
        </p>
      )}
      <fieldset className="group/fields m-0 min-w-0 border-none p-0 transition-opacity duration-150 disabled:opacity-40" disabled={!!locked}>
        <div className={FP.section}>
          <NumberField label="Ancho" value={width} min={15} max={100} unit="%" onChange={(w) => onChange({ width: inFlow && w >= 100 ? null : w })} />
          <NumberField label="Opacidad" value={n("opacity")} min={10} max={100} unit="%" onChange={(v) => onChange({ opacity: v })} />
        </div>

        <div className={FP.section}>
          <NumberField label="Borde" value={n("borderWidth")} min={0} max={24} unit="px" onChange={(v) => onChange({ borderWidth: v })} />
          <NumberField label="Redondeo" value={n("radius")} min={0} max={120} unit="px" onChange={(v) => onChange({ radius: v })} />
          {n("borderWidth") > 0 && (
            <Wide label="Color del borde">
              <Swatches colors={BORDER_COLORS} value={attrs.borderColor as string} onChange={(c) => onChange({ borderColor: c ?? STYLE_DEFAULTS.borderColor })} />
            </Wide>
          )}
        </div>

        <div className={FP.section}>
          <NumberField label="Relleno" value={n("padding")} min={0} max={120} unit="px" onChange={(v) => onChange({ padding: v })} />
          <Wide label="Fondo">
            <Swatches colors={BACKGROUNDS} value={attrs.background as string | null} onChange={(c) => onChange({ background: c })} />
          </Wide>
          <Wide label="Sombra">
            <div className={FP.segmented}>
              {SHADOW_OPTIONS.map((o) => (
                <button key={o.value} type="button" className={FP.option(attrs.shadow === o.value)} onClick={() => onChange({ shadow: o.value })}>
                  {o.label}
                </button>
              ))}
            </div>
          </Wide>
        </div>
      </fieldset>
    </section>
  );
}
