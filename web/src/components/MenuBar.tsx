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

function Items({ items, empty, close }: { items: MenuItem[]; empty?: string; close: () => void }) {
  const [sub, setSub] = useState<number | null>(null);

  if (!items.length) return <div className="menu-empty">{empty ?? "Nada aquí"}</div>;

  return (
    <>
      {items.map((item, i) => {
        if (item === "sep") return <div key={i} className="menu-sep" />;
        const hasSub = item.items !== undefined;
        return (
          <div key={i} className="menu-row" onMouseEnter={() => setSub(hasSub ? i : null)}>
            <button
              className="menu-item"
              disabled={item.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (hasSub) return setSub(i);
                item.onSelect?.();
                close();
              }}
            >
              <span className="menu-check">{item.checked ? "✓" : ""}</span>
              <span className="menu-label">{item.label}</span>
              {item.shortcut && <span className="menu-key">{item.shortcut}</span>}
              {hasSub && <span className="menu-key">›</span>}
            </button>
            {hasSub && sub === i && (
              <div className="menu-panel sub">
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
    <nav className="menubar" ref={ref}>
      {menus.map((menu, i) => (
        <div key={menu.label} className="menu">
          <button
            className={`menu-top ${open === i ? "open" : ""}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => open !== null && setOpen(i)}
          >
            {menu.label}
          </button>
          {open === i && (
            <div className="menu-panel">
              <Items key={i} items={menu.items} close={() => setOpen(null)} />
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}
