import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

export type ContextItem =
  | "sep"
  | {
      label: string;
      icon?: ReactNode;
      /** Right-aligned, in the menu bar's shortcut voice. */
      hint?: string;
      danger?: boolean;
      /** The one action the menu exists to sell, in the brand blue. */
      accent?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    };

interface Props {
  x: number;
  y: number;
  /** What was right-clicked, named above the actions. */
  title?: string;
  /** Opens upward with `y` as its bottom edge, for a trigger at the foot of the window. */
  above?: boolean;
  /** Sentence-case rows for account-level actions; the default is the suggestion bar's mono caps. */
  plain?: boolean;
  minWidth?: number;
  items: ContextItem[];
  /** `restore`: the menu was dismissed from the keyboard, so focus goes back where it came from. */
  onClose: (restore: boolean) => void;
}

const EDGE = 8;

/** The menu bar's panel, opened at the pointer. */
export function ContextMenu({ x, y, title, above, plain, minWidth, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x, y });

  // Measured before paint so a menu opened near the bottom or right edge never flashes off-screen.
  useLayoutEffect(() => {
    const el = ref.current!;
    // offset* ignore the entrance scale, which would shrink a bounding rect mid-animation.
    const top = above ? Math.max(EDGE, y - el.offsetHeight) : Math.min(y, innerHeight - el.offsetHeight - EDGE);
    setAt({ x: Math.min(x, innerWidth - el.offsetWidth - EDGE), y: top });
    el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [x, y, above]);

  useEffect(() => {
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose(false);
    };
    const away = () => onClose(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
      window.removeEventListener("blur", away);
    };
  }, [onClose]);

  function onKey(e: KeyboardEvent) {
    const buttons = [...ref.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") buttons[(i + 1) % buttons.length]?.focus();
    else if (e.key === "ArrowUp") buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
    else if (e.key === "Escape" || e.key === "Tab") onClose(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <div
      ref={ref}
      className={`menu-panel context-menu ${above ? "above" : ""} ${plain ? "plain" : ""}`}
      role="menu"
      style={{ left: at.x, top: at.y, minWidth }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      {title && <div className="context-title">{title}</div>}
      {items.map((item, i) =>
        item === "sep" ? (
          <div key={i} className="menu-sep" role="separator" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`menu-item ${item.danger ? "danger" : ""} ${item.accent ? "accent" : ""}`}
            disabled={item.disabled}
            onClick={() => {
              onClose(false);
              item.onSelect();
            }}
          >
            {item.icon && <span className="context-icon">{item.icon}</span>}
            <span className="menu-label">{item.label}</span>
            {item.hint && <span className="menu-key">{item.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
}
