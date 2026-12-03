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
    <label className="fp-field">
      {deferred ? (
        <span className="fp-field-label static">{label}</span>
      ) : (
        <span className="fp-field-label" onPointerDown={scrub} title="Arrastra para ajustar">
          {label}
        </span>
      )}
      <span className="fp-input">
        <input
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
        <span className="fp-unit">{unit}</span>
      </span>
    </label>
  );
}

export function Wide({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fp-wide">
      <span className="fp-field-label static">{label}</span>
      {children}
    </div>
  );
}

export function Swatches({ colors, value, onChange }: { colors: (string | null)[]; value: string | null; onChange: (c: string | null) => void }) {
  const custom = value !== null && !colors.includes(value);
  return (
    <div className="fp-swatches">
      {colors.map((c) => (
        <button
          key={c ?? "none"}
          type="button"
          className={`fp-swatch ${c === null ? "none" : ""} ${value === c ? "on" : ""}`}
          style={c ? { background: c } : undefined}
          title={c ?? "Sin fondo"}
          aria-label={c ?? "Sin fondo"}
          onClick={() => onChange(c)}
        />
      ))}
      <ColorMenu value={value} onChange={(c) => onChange(c)}>
        {({ ref, open, toggle }) => (
          <button
            ref={ref}
            type="button"
            className={`fp-swatch custom ${custom || open ? "on" : ""}`}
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
      className={`fig-panel ${locked ? "locked" : ""}`}
      aria-label={attrs.src ? "Propiedades de la imagen" : "Propiedades del dibujo"}
      // Keep the editor's focus (and node selection) unless a field is being typed into.
      onMouseDown={(e) => e.target instanceof HTMLInputElement || e.preventDefault()}
    >
      <header className="fp-head">
        <span>{attrs.src ? "Imagen" : "Dibujo"}</span>
        <button type="button" className="fp-reset" disabled={!styled || !!locked} onClick={() => onChange({ ...STYLE_DEFAULTS })} title="Quitar borde, fondo y efectos">
          <RotateCcw size={12} strokeWidth={1.75} />
        </button>
      </header>

      {locked && (
        <p className="fp-lock" role="status">
          {locked === "request" ? "Redibujando: los estilos se editan al terminar." : "Acepta o rechaza el nuevo dibujo para editar sus estilos."}
        </p>
      )}
      <fieldset className="fp-fields" disabled={!!locked}>
        <div className="fp-section">
          <NumberField label="Ancho" value={width} min={15} max={100} unit="%" onChange={(w) => onChange({ width: inFlow && w >= 100 ? null : w })} />
          <NumberField label="Opacidad" value={n("opacity")} min={10} max={100} unit="%" onChange={(v) => onChange({ opacity: v })} />
        </div>

        <div className="fp-section">
          <NumberField label="Borde" value={n("borderWidth")} min={0} max={24} unit="px" onChange={(v) => onChange({ borderWidth: v })} />
          <NumberField label="Redondeo" value={n("radius")} min={0} max={120} unit="px" onChange={(v) => onChange({ radius: v })} />
          {n("borderWidth") > 0 && (
            <Wide label="Color del borde">
              <Swatches colors={BORDER_COLORS} value={attrs.borderColor as string} onChange={(c) => onChange({ borderColor: c ?? STYLE_DEFAULTS.borderColor })} />
            </Wide>
          )}
        </div>

        <div className="fp-section">
          <NumberField label="Relleno" value={n("padding")} min={0} max={120} unit="px" onChange={(v) => onChange({ padding: v })} />
          <Wide label="Fondo">
            <Swatches colors={BACKGROUNDS} value={attrs.background as string | null} onChange={(c) => onChange({ background: c })} />
          </Wide>
          <Wide label="Sombra">
            <div className="fp-segmented">
              {SHADOW_OPTIONS.map((o) => (
                <button key={o.value} type="button" className={attrs.shadow === o.value ? "on" : ""} onClick={() => onChange({ shadow: o.value })}>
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
