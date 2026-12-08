import { Menu as MenuIcon } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

export type MenuItem =
  | "sep"
  | {
      label: string;
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
      onSelect?: () => void;
      /** Submenu, opened on hover. */
      items?: MenuItem[];
      /** Shown greyed when a submenu has nothing to list. */
      empty?: string;
    };

export interface Menu {
  label: string;
  items: MenuItem[];
}

const KEY = "font-mono text-[10.5px] tracking-[0.04em] text-faint";
const PANEL =
  "absolute z-50 min-w-[232px] rounded-xl border border-line-strong bg-bg p-[5px] font-sans tracking-[normal] text-ink normal-case shadow-[0_14px_40px_rgba(0,0,0,0.14)]";
const TRIGGER = "h-7 rounded-[7px] border-none px-2.5 text-[13px] tracking-[-0.005em] transition-colors duration-120";

function Items({ items, empty, close }: { items: MenuItem[]; empty?: string; close: () => void }) {
  const [sub, setSub] = useState<number | null>(null);

  if (!items.length) return <div className="px-3 py-2 text-[13px] text-faint">{empty ?? "Nothing here"}</div>;
  // The tick column only where something in this list can be ticked.
  const ticks = items.some((i) => i !== "sep" && i.checked !== undefined);

  return (
    <>
      {items.map((item, i) => {
        if (item === "sep") return <div key={i} className="mx-2 my-1.5 h-px bg-line" />;
        const hasSub = item.items !== undefined;
        return (
          <div key={i} className="relative" onMouseEnter={() => setSub(hasSub ? i : null)}>
            <button
              className={`flex h-8 w-full items-center gap-2 rounded-lg border-none py-0 pr-2.5 text-left text-[13.5px] tracking-[-0.005em] text-ink disabled:text-faint ${ticks ? "pl-1.5" : "pl-2.5"} ${hasSub && sub === i ? "bg-hover" : "bg-transparent enabled:hover:bg-hover"}`}
              disabled={item.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (hasSub) return setSub(i);
                item.onSelect?.();
                close();
              }}
            >
              {ticks && <span className="w-4 text-center text-[12px] text-blue">{item.checked ? "✓" : ""}</span>}
              <span className="flex-1 whitespace-nowrap">{item.label}</span>
              {item.shortcut && <span className={KEY}>{item.shortcut}</span>}
              {hasSub && <span className={KEY}>›</span>}
            </button>
            {hasSub && sub === i && (
              <div className={`${PANEL} -top-[7px] left-[calc(100%+4px)]`}>
                <Items items={item.items!} empty={item.empty} close={close} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

/** Closes the open menu on a click outside `ref` or on Escape. */
function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
}

/**
 * App menus, OS-style: click to open, then hover moves between menus until closed. In a bar too narrow for them
 * (the nearest container query, the editor's bar) they fold into one button with each menu as a submenu.
 */
export function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);
  useDismiss(open !== null, ref, () => setOpen(null));

  return (
    <>
      <div className="hidden @max-[1300px]:block">
        <MenuButton
          className={`${TRIGGER} grid w-8 place-items-center bg-transparent px-0 text-text hover:bg-hover hover:text-ink aria-expanded:bg-hover aria-expanded:text-ink`}
          label={<MenuIcon size={16} strokeWidth={1.75} aria-hidden="true" />}
          title="Menu"
          align="start"
          items={menus.map((m) => ({ label: m.label, items: m.items }))}
        />
      </div>
      <nav className="flex items-center gap-px @max-[1300px]:hidden" ref={ref} aria-label="Menus">
      {menus.map((menu, i) => (
        <div key={menu.label} className="relative">
          <button
            className={`${TRIGGER} ${open === i ? "bg-hover text-ink" : "bg-transparent text-text hover:bg-hover hover:text-ink"}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => open !== null && setOpen(i)}
            aria-expanded={open === i}
          >
            {menu.label}
          </button>
          {open === i && (
            <div className={`${PANEL} top-[calc(100%+6px)] left-0`}>
              <Items key={i} items={menu.items} close={() => setOpen(null)} />
            </div>
          )}
        </div>
      ))}
      </nav>
    </>
  );
}

/** One menu behind its own button, its panel under the button's `align` edge (its end by default). */
export function MenuButton({
  className,
  label,
  items,
  title,
  align = "end",
}: {
  className: string;
  label: ReactNode;
  items: MenuItem[];
  title?: string;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, ref, () => setOpen(false));

  return (
    <div className="relative" ref={ref}>
      <button
        className={className}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={title}
        title={title}
      >
        {label}
      </button>
      {open && (
        <div className={`${PANEL} top-[calc(100%+6px)] ${align === "end" ? "right-0" : "left-0"}`}>
          <Items items={items} close={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
