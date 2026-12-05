import { useEffect, useRef, useState } from "react";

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
  "absolute min-w-[232px] rounded-xl border border-line-strong bg-bg p-[5px] font-sans tracking-[normal] text-ink normal-case shadow-[0_14px_40px_rgba(0,0,0,0.14)]";

function Items({ items, empty, close }: { items: MenuItem[]; empty?: string; close: () => void }) {
  const [sub, setSub] = useState<number | null>(null);

  if (!items.length) return <div className="px-3 py-2 text-[13px] text-faint">{empty ?? "Nada aquí"}</div>;

  return (
    <>
      {items.map((item, i) => {
        if (item === "sep") return <div key={i} className="mx-2 my-1.5 h-px bg-line" />;
        const hasSub = item.items !== undefined;
        return (
          <div key={i} className="relative" onMouseEnter={() => setSub(hasSub ? i : null)}>
            <button
              className={`flex h-8 w-full items-center gap-2 rounded-lg border-none py-0 pr-2.5 pl-1.5 text-left text-[13.5px] tracking-[-0.005em] text-ink disabled:text-faint ${hasSub && sub === i ? "bg-hover" : "bg-transparent enabled:hover:bg-hover"}`}
              disabled={item.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (hasSub) return setSub(i);
                item.onSelect?.();
                close();
              }}
            >
              <span className="w-4 text-center text-[12px] text-blue">{item.checked ? "✓" : ""}</span>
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

/** App menus, OS-style: click to open, then hover moves between menus until closed. */
export function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open === null) return;
    const outside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <nav className="flex items-center gap-px" ref={ref}>
      {menus.map((menu, i) => (
        <div key={menu.label} className="relative">
          {/* Inherits the blue strip's mono caps. */}
          <button
            className={`h-6 rounded-md border-none px-2 [font:inherit] tracking-[inherit] [text-transform:inherit] transition-colors duration-120 ${open === i ? "bg-[rgba(255,255,255,0.12)] text-white" : "bg-transparent text-[rgba(255,255,255,0.78)] hover:bg-[rgba(255,255,255,0.12)] hover:text-white"}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => open !== null && setOpen(i)}
          >
            {menu.label}
          </button>
          {open === i && (
            <div className={`${PANEL} top-[calc(100%+7px)] left-0`}>
              <Items key={i} items={menu.items} close={() => setOpen(null)} />
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}
