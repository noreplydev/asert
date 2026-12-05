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

// The default voice is the suggestion bar's: same ink surface, pill rows, mono caps and line icons.
const MONO = "font-mono tracking-[0.14em] uppercase";
const SANS = "font-sans tracking-[-0.01em] normal-case";
const HOVER = {
  normal: "enabled:hover:bg-[#262626] enabled:hover:text-white focus-visible:bg-[#262626] focus-visible:text-white",
  danger: "enabled:hover:bg-[#2a1614] enabled:hover:text-[#ff8f84] focus-visible:bg-[#2a1614] focus-visible:text-[#ff8f84]",
  accent:
    "enabled:hover:bg-[rgba(0,86,255,0.18)] enabled:hover:text-[#8db3ff] focus-visible:bg-[rgba(0,86,255,0.18)] focus-visible:text-[#8db3ff]",
};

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
      className={`fixed z-100 max-w-[280px] min-w-[210px] border-none bg-ink text-[#cfcfcf] shadow-[0_6px_18px_rgba(0,0,0,0.14)] motion-safe:animate-[bubble-in_160ms_ease-out] ${above ? "origin-bottom-left" : "origin-top-left"} ${plain ? "rounded-[14px] p-1.5" : "rounded-2xl p-1"}`}
      role="menu"
      style={{ left: at.x, top: at.y, minWidth }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      {title && (
        <div
          className={`truncate leading-none ${plain ? `${SANS} px-2.5 pt-2 pb-1.5 text-[12.5px] text-[#8a8a8a]` : `${MONO} px-[11px] pt-2.5 pb-2 text-[9.5px] text-[#7a7a7a]`}`}
        >
          {title}
        </div>
      )}
      {items.map((item, i) =>
        item === "sep" ? (
          <div key={i} className="mx-[11px] my-1 h-px bg-[#3a3a3a]" role="separator" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`flex w-full items-center border-none bg-transparent text-left leading-none transition-colors duration-120 focus-visible:outline-none disabled:text-[#555] disabled:opacity-40 ${plain ? `${SANS} h-[34px] gap-2.5 rounded-[9px] px-2.5 text-[14px]` : `${MONO} h-[30px] gap-[9px] rounded-full px-[11px] text-[9.5px]`} ${item.accent ? "text-[#5c95ff]" : plain ? "text-[#e3e3e3]" : "text-[#cfcfcf]"} ${HOVER[item.danger ? "danger" : item.accent ? "accent" : "normal"]}`}
            disabled={item.disabled}
            onClick={() => {
              onClose(false);
              item.onSelect();
            }}
          >
            {item.icon && <span className="grid shrink-0 place-items-center">{item.icon}</span>}
            <span className="flex-1 whitespace-nowrap">{item.label}</span>
            {item.hint && <span className={`${MONO} text-[9.5px] leading-none text-[#7a7a7a]`}>{item.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
}
