import { useEffect, useState } from "react";

const MIN = 1;
const MAX = 400;

interface Props {
  /** Current size in pt. */
  value: number;
  disabled?: boolean;
  onChange: (pt: number) => void;
}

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
    <div className="fs">
      <button
        type="button"
        className="fs-step"
        title="Reducir tamaño de fuente"
        disabled={disabled || value <= MIN}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => step(-1)}
      >
        −
      </button>
      <input
        className="fs-input"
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
        className="fs-step"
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
