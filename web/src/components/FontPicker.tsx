import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BUILT_IN, type GoogleFont, familyValue, firstFamily, googleFonts, previewFont, previewReady } from "../lib/fonts";

const PAGE = 80;

interface Item {
  label: string;
  value: string;
  google?: GoogleFont;
}

/** Every Google font by name, each row set in its own face; the list is static, the faces arrive as rows scroll into view. */
export function FontPicker({
  value,
  disabled,
  className,
  buttonClassName,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  className?: string;
  buttonClassName: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fonts, setFonts] = useState<GoogleFont[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [active, setActive] = useState(0);
  const [, faceArrived] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const seen = useRef<IntersectionObserver | null>(null);

  const current = BUILT_IN.find((f) => f.value === value)?.label ?? firstFamily(value);
  // By family: the AI writes its own quoting and fallback.
  const family = firstFamily(value).toLowerCase();
  const isCurrent = (item: Item) => firstFamily(item.value).toLowerCase() === family;
  const jumped = useRef(false);
  const [target, setTarget] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    jumped.current = false;
    googleFonts().then((map) => setFonts([...map.values()]));
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const google = (e.target as HTMLElement & { google?: GoogleFont }).google;
          if (google) previewFont(google).then(() => faceArrived((n) => n + 1));
          io.unobserve(e.target);
        }
      },
      { root: list.current, rootMargin: "120px 0px" },
    );
    seen.current = io;
    return () => {
      document.removeEventListener("mousedown", away);
      io.disconnect();
    };
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (name: string) => !q || name.toLowerCase().includes(q);
    const google = (fonts ?? [])
      .filter((f) => match(f.family))
      // Popularity order, but a name that starts with the query beats one that only contains it.
      .sort((a, b) => (q ? +!a.family.toLowerCase().startsWith(q) - +!b.family.toLowerCase().startsWith(q) : 0))
      .map((f) => ({ label: f.family, value: familyValue(f), google: f }));
    return [...BUILT_IN.filter((f) => match(f.label)), ...google];
  }, [fonts, query]);

  useEffect(() => {
    setActive(0);
    setLimit(PAGE);
    list.current?.scrollTo({ top: 0 });
  }, [query]);

  // Opens on the font in use, wherever it sits in the list.
  useEffect(() => {
    if (!open || !fonts || query || jumped.current) return;
    jumped.current = true;
    const at = items.findIndex(isCurrent);
    if (at < 0) return;
    setLimit(Math.max(PAGE, at + PAGE));
    setActive(at);
    setTarget(at);
  }, [open, fonts, items]);

  // Before paint, so the list never shows its top first.
  useLayoutEffect(() => {
    const el = list.current;
    const row = el?.querySelector<HTMLElement>(`[data-index="${target}"]`);
    if (!el || !row) return;
    el.scrollTop = row.offsetTop - el.offsetTop - (el.clientHeight - row.offsetHeight) / 2;
    setTarget(null);
  }, [target, limit]);

  const pick = (item: Item | undefined) => {
    if (!item) return;
    onChange(item.value);
    setOpen(false);
  };

  const move = (to: number) => {
    const next = Math.max(0, Math.min(items.length - 1, to));
    if (next >= limit) setLimit(next + PAGE);
    setActive(next);
    requestAnimationFrame(() => list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" }));
  };

  return (
    <div className={`relative ${className ?? ""}`} ref={ref}>
      <button
        type="button"
        className={`${buttonClassName} max-w-44 truncate text-left`}
        title="Font"
        aria-label="Font"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setQuery("");
          setOpen((o) => !o);
        }}
      >
        {current}
      </button>
      {open && (
        <div className="absolute top-[calc(100%+8px)] -left-1.5 z-10 flex w-[290px] origin-top-left animate-[bubble-in_140ms_ease-out] flex-col rounded-[14px] border border-line-strong bg-bg p-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.14)]">
          <input
            autoFocus
            className="mb-1.5 h-8 rounded-lg border border-line bg-transparent px-2.5 text-[13.5px] text-ink outline-none placeholder:text-muted focus:border-line-strong"
            placeholder="Search fonts"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") move(active + 1);
              else if (e.key === "ArrowUp") move(active - 1);
              else if (e.key === "Enter") pick(items[active]);
              else if (e.key === "Escape") setOpen(false);
              else return;
              e.preventDefault();
            }}
          />
          <div
            ref={list}
            role="listbox"
            className="max-h-[340px] overflow-y-auto"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.scrollTop + el.clientHeight > el.scrollHeight - 200 && limit < items.length) setLimit((l) => l + PAGE);
            }}
          >
            {items.slice(0, limit).map((item, i) => (
              <button
                key={item.label}
                ref={(el) => {
                  if (!el || !item.google) return;
                  (el as HTMLElement & { google?: GoogleFont }).google = item.google;
                  seen.current?.observe(el);
                }}
                type="button"
                role="option"
                aria-selected={isCurrent(item)}
                data-index={i}
                className={`flex h-8 w-full items-center gap-2 rounded-lg border-none px-2.5 text-left text-[15px] whitespace-nowrap ${i === active ? "bg-hover" : "bg-transparent"} ${isCurrent(item) ? "text-blue" : "text-ink"}`}
                style={{ fontFamily: item.google ? `"${item.google.family}", "Geist"` : item.value || "Geist" }}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => i !== active && setActive(i)}
                onClick={() => pick(item)}
              >
                {/* Hidden until its own face is in: drawn first in the fallback, the name would jump as it swaps. */}
                <span
                  className="min-w-0 flex-1 truncate transition-opacity duration-150"
                  style={{ opacity: !item.google || previewReady.has(item.google.family) ? 1 : 0 }}
                >
                  {item.label}
                </span>
                {isCurrent(item) && <Check size={14} strokeWidth={2} className="shrink-0" />}
              </button>
            ))}
            {fonts && !items.length && <div className="px-2.5 py-2 text-[13px] text-muted">No matches</div>}
          </div>
        </div>
      )}
    </div>
  );
}
