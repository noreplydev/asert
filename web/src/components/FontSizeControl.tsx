import { useEffect, useState } from "react";

const MIN = 1;
const MAX = 400;

interface Props {
  /** Current size in pt. */
  value: number;
  disabled?: boolean;
  onChange: (pt: number) => void;
}

/** Also drawn, inert, by the landing's picture of the editor. */
export const FS = {
  root: "flex items-center gap-0.5",
  step: "h-7 w-6 rounded-[7px] border-none bg-transparent text-[15px] leading-none text-[#3d3d3d] not-disabled:hover:bg-hover disabled:text-[#c4c4c4]",
  input:
    "h-[26px] w-[46px] rounded-[7px] border border-line-strong bg-bg p-0 text-center font-mono text-[11px] tracking-[0.04em] text-ink uppercase focus:border-blue focus:shadow-[0_0_0_3px_var(--blue-soft)] focus:outline-none disabled:bg-transparent disabled:text-faint",
};

const clamp = (n: number) => Math.min(MAX, Math.max(MIN, Math.round(n * 10) / 10));

export function FontSizeControl({ value, disabled, onChange }: Props) {
  const [draft, setDraft] = useState(String(value));

  // Re-sync when the cursor lands on text of another size.
  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const n = Number(draft.replace(",", "."));
    if (Number.isFinite(n) && n > 0) onChange(clamp(n));
    else setDraft(String(value));
  };

  const step = (delta: number) => onChange(clamp(Math.floor(value) + delta));

  return (
    <div className={FS.root}>
      <button
        type="button"
        className={FS.step}
        title="Reducir tamaño de fuente"
        disabled={disabled || value <= MIN}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => step(-1)}
      >
        −
      </button>
      <input
        className={FS.input}
        inputMode="decimal"
        aria-label="Tamaño de fuente (pt)"
        title="Tamaño de fuente (pt)"
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            setDraft(String(value));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            step(1);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            step(-1);
          }
        }}
      />
      <button
        type="button"
        className={FS.step}
        title="Aumentar tamaño de fuente"
        disabled={disabled || value >= MAX}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => step(1)}
      >
        +
      </button>
    </div>
  );
}
