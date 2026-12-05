import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Hover intent: long enough that crossing the pill on the way elsewhere doesn't unfold it. */
const ENTER_MS = 120;
/** A scroll this soon after the last one belongs to the same glide (a smooth scrollIntoView). */
const GLIDE_MS = 150;

function scrollParent(el: HTMLElement | null): HTMLElement | Document {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return document;
}

/** Wraps an action that scrolls the page itself, so that scroll doesn't count as the reader moving on. */
export type Steer = (go: () => void) => () => void;

interface Props {
  className?: string;
  /** The head's own look in each state; it is the one control present in both. */
  headClassName: (open: boolean) => string;
  label: string;
  /** Unfolds the pill whenever it goes up: something new worth showing arrived. */
  count: number;
  /** Content of the one control present in both states; folded, it is all the pill shows. */
  head: (open: boolean) => ReactNode;
  headLabel: (open: boolean) => string;
  /** What only the unfolded pill shows, after the head. */
  children: (steer: Steer) => ReactNode;
}

/**
 * An ink pill that folds down to its head and grows back to full width: unfolded when it
 * appears, when `count` rises, on hover and on keyboard focus; folded once the page scrolls.
 */
export function Pill({ className = "", headClassName, label, count, head, headLabel, children }: Props) {
  // It mounts unfolded: appearing is news in itself.
  const [unfolded, setUnfolded] = useState(true);
  const [focus, setFocus] = useState(false);
  const seen = useRef(count);
  const hoverTimer = useRef<number | undefined>(undefined);
  /** Until when scrolling is the pill's own doing. */
  const steeringUntil = useRef(0);
  const shell = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  // `width: auto` doesn't transition (Safari has no interpolate-size): the shell tracks its content in px.
  useLayoutEffect(() => {
    const box = shell.current;
    const content = inner.current;
    if (!box || !content) return;
    const fit = () => {
      box.style.width = `${content.offsetWidth}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(content);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (count > seen.current) setUnfolded(true);
    seen.current = count;
  }, [count]);

  useEffect(() => {
    if (!unfolded) return;
    const area = scrollParent(shell.current);
    const onScroll = () => {
      const now = performance.now();
      if (now < steeringUntil.current) steeringUntil.current = now + GLIDE_MS;
      else setUnfolded(false);
    };
    area.addEventListener("scroll", onScroll, { passive: true });
    return () => area.removeEventListener("scroll", onScroll);
  }, [unfolded]);

  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  // Room for the smooth scroll to start; each frame of it then extends the window.
  const steer: Steer = (go) => () => {
    steeringUntil.current = performance.now() + 2 * GLIDE_MS;
    go();
  };

  const open = unfolded || focus;

  return (
    <div
      ref={shell}
      className={`relative flex-none overflow-hidden rounded-full bg-ink shadow-[0_6px_18px_rgba(0,0,0,0.14)] motion-safe:animate-[bubble-in_160ms_ease-out] motion-safe:transition-[width] motion-safe:duration-260 motion-safe:ease-[cubic-bezier(0.2,0.7,0.2,1)] ${className}`}
      role="group"
      aria-label={label}
      onMouseEnter={() => {
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => setUnfolded(true), ENTER_MS);
      }}
      onMouseLeave={() => window.clearTimeout(hoverTimer.current)}
      // Keyboard focus only: a clicked button keeps focus in Chrome and would pin the pill open.
      onFocus={(e) => setFocus(e.target.matches(":focus-visible"))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
      }}
    >
      {/* Sized by its content alone: the shell's width is read from it. The fade on what the growing
          shell reveals keeps it from reading as cut off mid-grow. */}
      <div
        className={`flex w-max items-center gap-0.5 p-[3px] whitespace-nowrap ${open ? "motion-safe:*:not-first:animate-[pill-reveal_220ms_ease-out_both]" : ""}`}
        ref={inner}
      >
        {/* One node in both states, so keyboard focus survives the unfold. */}
        <button className={headClassName(open)} aria-expanded={open} aria-label={headLabel(open)}>
          {head(open)}
        </button>
        {open && children(steer)}
      </div>
    </div>
  );
}
