interface Props {
  /** Width and height in px. */
  size?: number;
  lines?: number;
  /** One full turn, in ms. */
  period?: number;
  label?: string;
  className?: string;
}

/** Spokes around a centre, each fainter than the one ahead; the whole wheel ticks one spoke at a time. Takes the text colour. */
export function Throbber({ size = 16, lines = 12, period = 720, label = "Loading", className = "" }: Props) {
  return (
    <svg
      role="status"
      aria-label={label}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      className={`shrink-0 animate-spin ${className}`}
      // Stepped, so each spoke lands where the previous one stood and the gradient reads as moving, not the wheel.
      style={{ animationDuration: `${period}ms`, animationTimingFunction: `steps(${lines})` }}
    >
      {Array.from({ length: lines }, (_, i) => (
        <line
          key={i}
          x1="12"
          y1="1.25"
          x2="12"
          y2="8"
          transform={`rotate(${(360 / lines) * i} 12 12)`}
          opacity={0.25 + (0.75 * (i + 1)) / lines}
        />
      ))}
    </svg>
  );
}
