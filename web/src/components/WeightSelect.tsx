import { useEffect, useState } from "react";
import { firstFamily, googleFonts } from "../lib/fonts";
import { WEIGHTS } from "../lib/fontWeight";

const ALL = 0x1ff;
/** System fonts carry Regular and Bold; any other weight would be the browser's guess. */
const SYSTEM = 1 << 3 | 1 << 6;

/** The weights the selected font has, by its Google Fonts entry; Geist, the default, has them all. */
export function WeightSelect({
  font,
  value,
  disabled,
  className,
  onChange,
}: {
  font: string;
  value: number;
  disabled?: boolean;
  className: string;
  onChange: (weight: number) => void;
}) {
  const [mask, setMask] = useState(ALL);
  useEffect(() => {
    const family = firstFamily(font).toLowerCase();
    if (!family || family === "geist") return setMask(ALL);
    let live = true;
    googleFonts().then((fonts) => live && setMask(fonts.get(family)?.upright ?? SYSTEM));
    return () => {
      live = false;
    };
  }, [font]);

  // The text's own weight stays listed even where the font lacks it, so the field never shows another.
  const options = WEIGHTS.filter((w, n) => mask & (1 << n) || w.value === value);
  return (
    <select
      className={className}
      title="Font weight"
      aria-label="Font weight"
      value={value}
      disabled={disabled}
      onMouseDown={(e) => e.stopPropagation()}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {options.map((w) => (
        <option key={w.value} value={w.value}>
          {w.label}
        </option>
      ))}
    </select>
  );
}
