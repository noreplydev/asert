import { type Editor, useEditorState } from "@tiptap/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ColorMenu } from "./ColorPicker";
import { FontPicker } from "./FontPicker";
import { FontSizeControl } from "./FontSizeControl";
import { WeightSelect } from "./WeightSelect";
import { LINE_HEIGHTS } from "../lib/lineHeight";
import {
  Baseline,
  CodeXml,
  Bold,
  ChevronDown,
  Highlighter,
  Italic,
  LineHeight,
  Link,
  List,
  ListOrdered,
  Ellipsis,
  ListChecks,
  SeparatorHorizontal,
  Table,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  TextQuote,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";

const HIGHLIGHT = "#fff475";

const TEXT_COLORS = [
  null, "#0a0a0a", "#4a4a4a", "#6e6e6e", "#a6a6a6", "#c8261a", "#e8710a", "#b8860b",
  "#188038", "#0b8a8a", "#0d5bff", "#3b3bb3", "#7a45f0", "#c2185b", "#8f4f00", "#0b6b31",
];
const HIGHLIGHT_COLORS = [null, HIGHLIGHT, "#ffe6bf", "#ffd6d6", "#f5d0fe", "#eaf0ff", "#c9f0d6", "#e9e9e9"];

/** Defaults in pt; must match the .doc-content sizes in styles.css. */
const BLOCK_PT = { p: 11, h1: 20, h2: 16, h3: 14 } as const;
/** `.doc-content` and `.doc-content h1–h3` line-height in styles.css. */
const blockLineHeight = (block: string) => (block === "p" ? 1.7 : 1.15);

/** Pasted content may carry px or other units; the control speaks pt like Docs. */
function toPt(size: string | undefined): number | null {
  const m = size?.match(/^([\d.]+)(pt|px)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Math.round((m[2] === "px" ? n * 0.75 : n) * 10) / 10;
}

/** Also drawn, inert, by the landing's picture of the editor. `toolbar` stays for the print sheet. */
export const TB = {
  bar: "toolbar relative z-2 flex shrink-0 justify-center border-b border-line bg-bg px-5 py-2",
  tools: "flex flex-wrap items-center justify-center gap-0.5",
  // Soft squares, not pills: a tool palette, matching the sheet's square corners. Width and state are per use.
  btn: "relative grid h-[30px] place-items-center rounded-[7px] border-none transition-colors duration-120 disabled:text-[#c4c4c4]",
  idle: "bg-transparent text-[#4a4a4a] not-disabled:hover:bg-hover not-disabled:hover:text-ink",
  on: "bg-blue-soft text-blue",
  sep: "mx-2 h-[18px] w-px bg-line-strong",
  select:
    "h-[30px] min-w-24 cursor-pointer appearance-none rounded-[7px] border-none bg-transparent bg-(image:--chevron-down) bg-size-[11px] bg-position-[right_10px_center] bg-no-repeat py-0 pr-7 pl-3 font-mono text-[10.5px] leading-[30px] tracking-[0.14em] text-[#3d3d3d] uppercase [field-sizing:content] not-disabled:hover:bg-hover focus-visible:shadow-[0_0_0_2px_var(--blue-soft)] focus-visible:outline-none",
};

const OPEN = "bg-hover text-ink";
/** `.doc-content h1–h3` in styles.css. */
const HEADING_WEIGHT = 500;
// The ink bar under the icon shows the colour in use.
const COLOR = "cursor-pointer [&_svg]:-mt-1";
const SWATCH = "absolute right-2 bottom-[5px] left-2 h-[3px]";

function Btn({
  icon: Icon,
  label,
  active,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`${TB.btn} w-[30px] ${active ? TB.on : TB.idle}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <Icon size={16} strokeWidth={1.75} />
    </button>
  );
}

const Sep = ({ className = "" }: { className?: string }) => <span className={`${TB.sep} ${className}`} />;

function LineSpacing({ value, disabled, onChange }: { value: number; disabled?: boolean; onChange: (v: number) => void }) {
  // The block's own spacing stays listed even off the presets, so the field never shows another.
  const options = LINE_HEIGHTS.includes(value) ? LINE_HEIGHTS : [...LINE_HEIGHTS, value].sort((a, b) => a - b);
  return (
    <span className="relative inline-flex items-center">
      <LineHeight size={15} strokeWidth={1.75} className="pointer-events-none absolute left-2 text-[#4a4a4a]" />
      <select
        className={`${TB.select} min-w-0 pl-8`}
        title="Line spacing"
        aria-label="Line spacing"
        value={value}
        disabled={disabled}
        onMouseDown={(e) => e.stopPropagation()}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    </span>
  );
}

interface MoreItem {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  run: () => void;
}

/** Less-used block tools, out of the bar until asked for. */
function More({ items, disabled }: { items: (MoreItem | "sep")[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const anyActive = items.some((i) => i !== "sep" && i.active);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className={`${TB.btn} w-[30px] ${open ? OPEN : TB.idle} ${anyActive ? "after:absolute after:top-[5px] after:right-[5px] after:size-[5px] after:rounded-full after:bg-blue" : ""}`}
        title="More"
        aria-label="More tools"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        <Ellipsis size={16} strokeWidth={1.75} />
      </button>
      {open && (
        <div
          className="absolute top-[calc(100%+8px)] -right-1.5 z-10 min-w-[210px] origin-top-right animate-[bubble-in_140ms_ease-out] rounded-[14px] border border-line-strong bg-bg p-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.14)]"
          role="menu" onMouseDown={(e) => e.preventDefault()}>
          {items.map((item, i) =>
            item === "sep" ? (
              <div key={i} className="mx-2 my-1.5 h-px bg-line" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitemcheckbox"
                aria-checked={!!item.active}
                className={`flex h-8 w-full items-center gap-2.5 rounded-lg border-none px-2.5 text-left text-[13.5px] tracking-[-0.005em] whitespace-nowrap ${item.active ? "bg-blue-soft text-blue" : "bg-transparent text-ink hover:bg-hover [&_svg]:text-[#4a4a4a]"}`}
                onClick={() => {
                  item.run();
                  setOpen(false);
                }}
              >
                <item.icon size={16} strokeWidth={1.75} />
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** The editor's one bar: `start` (the app menus), the formatting tools, then `end` (document-wide actions). `tools: false` hides only the tools. */
export function Toolbar({
  editor,
  disabled,
  start,
  end,
  tools = true,
}: {
  editor: Editor | null;
  disabled?: boolean;
  start?: ReactNode;
  end?: ReactNode;
  tools?: boolean;
}) {
  /** Last colour picked: the highlighter button reuses it, as a pen keeps its ink. */
  const [ink, setInk] = useState(HIGHLIGHT);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e && {
        block: e.isActive("heading", { level: 1 })
          ? "h1"
          : e.isActive("heading", { level: 2 })
            ? "h2"
            : e.isActive("heading", { level: 3 })
              ? "h3"
              : "p",
        font: (e.getAttributes("textStyle").fontFamily as string | undefined) ?? "",
        weight: (e.getAttributes("textStyle").fontWeight as number | undefined) ?? null,
        size: toPt(e.getAttributes("textStyle").fontSize as string | undefined),
        // A divider's spacing is its gap (lineHeight.ts), its default a paragraph's.
        divider: e.isActive("horizontalRule"),
        lineHeight:
          ((e.getAttributes("paragraph").lineHeight ?? e.getAttributes("heading").lineHeight ?? e.getAttributes("horizontalRule").lineHeight) as number | null) ??
          null,
        color: e.getAttributes("textStyle").color as string | undefined,
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        underline: e.isActive("underline"),
        strike: e.isActive("strike"),
        highlight: e.isActive("highlight"),
        highlightColor: e.getAttributes("highlight").color as string | undefined,
        link: e.isActive("link"),
        align: (["left", "center", "right", "justify"] as const).find((a) => e.isActive({ textAlign: a })) ?? "left",
        bullet: e.isActive("bulletList"),
        ordered: e.isActive("orderedList"),
        task: e.isActive("taskList"),
        quote: e.isActive("blockquote"),
        code: e.isActive("codeBlock"),
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
      },
  });

  const off = disabled || !editor || !s;
  const run = () => editor!.chain().focus();

  const setLink = () => {
    if (s?.link) return run().extendMarkRange("link").unsetLink().run();
    const url = prompt("Link URL");
    if (url) run().extendMarkRange("link").setLink({ href: url }).run();
  };

  return (
    // Above the sheet and its side column, which the menus open over.
    // Equal side columns centre the tools on the whole bar, not on what the menus leave; when space runs short the
    // menus keep their width and the tools slide right, then wrap.
    <div className="toolbar @container relative z-50 grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-line bg-bg px-3 py-1.5">
      <div className="flex items-center justify-self-start">{start}</div>
      <div className={`${TB.tools} min-w-0 ${off ? "opacity-45" : ""} ${tools ? "" : "invisible"}`}>
        <Btn icon={Undo2} label="Undo (⌘Z)" disabled={off || !s?.canUndo} onClick={() => run().undo().run()} />
        <Btn icon={Redo2} label="Redo (⌘⇧Z)" disabled={off || !s?.canRedo} onClick={() => run().redo().run()} />
        {/* The first tool to go in a narrow bar: the font is set least often. */}
        <Sep className="@max-[820px]:hidden" />
        <FontPicker
          className="@max-[820px]:hidden"
          buttonClassName={TB.select}
          value={s?.font ?? ""}
          disabled={off}
          onChange={(font) => (font ? run().setFontFamily(font).run() : run().unsetFontFamily().run())}
        />
        <WeightSelect
          className={`${TB.select} @max-[820px]:hidden`}
          font={s?.font ?? ""}
          value={s?.weight ?? (s?.bold ? 700 : s?.block === "p" ? 400 : HEADING_WEIGHT)}
          disabled={off}
          onChange={(w) => {
            // A paragraph's Regular and a heading's Medium are their own weight: no style needed.
            if (w === (s?.block === "p" ? 400 : HEADING_WEIGHT)) run().unsetBold().unsetFontWeight().run();
            else run().setFontWeight(w).run();
          }}
        />
        <Sep />
        <FontSizeControl
          value={s?.size ?? BLOCK_PT[(s?.block ?? "p") as keyof typeof BLOCK_PT]}
          disabled={off}
          onChange={(pt) => run().setFontSize(`${pt}pt`).run()}
        />
        <LineSpacing
          value={s?.lineHeight ?? blockLineHeight(s?.divider ? "p" : (s?.block ?? "p"))}
          disabled={off}
          onChange={(v) =>
            v === blockLineHeight(s?.divider ? "p" : (s?.block ?? "p")) ? run().unsetBlockLineHeight().run() : run().setBlockLineHeight(v).run()
          }
        />
        <Sep />
        <Btn icon={Bold} label="Bold (⌘B)" active={s?.bold} disabled={off} onClick={() => run().toggleBold().run()} />
        <Btn icon={Italic} label="Italic (⌘I)" active={s?.italic} disabled={off} onClick={() => run().toggleItalic().run()} />
        <Btn
          icon={Underline}
          label="Underline (⌘U)"
          active={s?.underline}
          disabled={off}
          onClick={() => run().toggleUnderline().run()}
        />
        <Btn
          icon={Strikethrough}
          label="Strikethrough"
          active={s?.strike}
          disabled={off}
          onClick={() => run().toggleStrike().run()}
        />
        <ColorMenu
          value={s?.color ?? null}
          presets={TEXT_COLORS}
          noneLabel="Automatic"
          onChange={(c) => (c ? run().setColor(c).run() : run().unsetColor().run())}
        >
          {({ ref, open, toggle }) => (
            <button
              ref={ref}
              type="button"
              className={`${TB.btn} ${COLOR} w-[30px] ${open ? OPEN : TB.idle}`}
              title="Text color"
              aria-label="Text color"
              aria-expanded={open}
              disabled={off}
              onMouseDown={(e) => e.preventDefault()}
              onClick={toggle}
            >
              <Baseline size={16} strokeWidth={1.75} />
              <span className={SWATCH} style={{ background: s?.color ?? "var(--ink)" }} />
            </button>
          )}
        </ColorMenu>
        <span className="inline-flex">
          <button
            type="button"
            className={`${TB.btn} ${COLOR} w-[30px] rounded-r-none ${s?.highlight ? TB.on : TB.idle}`}
            title="Highlight"
            aria-label="Highlight"
            aria-pressed={s?.highlight}
            disabled={off}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (s?.highlight ? run().unsetHighlight().run() : run().setHighlight({ color: ink }).run())}
          >
            <Highlighter size={16} strokeWidth={1.75} />
            <span className={SWATCH} style={{ background: s?.highlightColor ?? ink }} />
          </button>
          <ColorMenu
            value={s?.highlight ? (s.highlightColor ?? ink) : null}
            presets={HIGHLIGHT_COLORS}
            noneLabel="No highlight"
            onChange={(c) => {
              if (!c) return run().unsetHighlight().run();
              setInk(c);
              run().setHighlight({ color: c }).run();
            }}
          >
            {({ ref, open, toggle }) => (
              <button
                ref={ref}
                type="button"
                className={`${TB.btn} w-4 cursor-pointer rounded-l-none ${open ? OPEN : TB.idle}`}
                title="Highlight color"
                aria-label="Highlight color"
                aria-expanded={open}
                disabled={off}
                onMouseDown={(e) => e.preventDefault()}
                onClick={toggle}
              >
                <ChevronDown size={12} strokeWidth={2} />
              </button>
            )}
          </ColorMenu>
        </span>
        <Btn icon={Link} label="Link (⌘K)" active={s?.link} disabled={off} onClick={setLink} />
        <Sep />
        <Btn
          icon={RemoveFormatting}
          label="Clear formatting"
          disabled={off}
          onClick={() => run().unsetAllMarks().clearNodes().run()}
        />
        <More
          disabled={off}
          items={[
            { icon: TextAlignStart, label: "Align left", active: s?.align === "left", run: () => run().setTextAlign("left").run() },
            { icon: TextAlignCenter, label: "Align center", active: s?.align === "center", run: () => run().setTextAlign("center").run() },
            { icon: TextAlignEnd, label: "Align right", active: s?.align === "right", run: () => run().setTextAlign("right").run() },
            { icon: TextAlignJustify, label: "Justify", active: s?.align === "justify", run: () => run().setTextAlign("justify").run() },
            "sep",
            { icon: List, label: "Bulleted list", active: s?.bullet, run: () => run().toggleBulletList().run() },
            { icon: ListOrdered, label: "Numbered list", active: s?.ordered, run: () => run().toggleOrderedList().run() },
            { icon: ListChecks, label: "Task list", active: s?.task, run: () => run().toggleTaskList().run() },
            "sep",
            { icon: TextQuote, label: "Quote", active: s?.quote, run: () => run().toggleBlockquote().run() },
            { icon: CodeXml, label: "Code block", active: s?.code, run: () => run().toggleCodeBlock().run() },
            { icon: SeparatorHorizontal, label: "Horizontal line", run: () => run().setHorizontalRule().run() },
            { icon: Table, label: "Table", run: () => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
          ]}
        />
      </div>
      <div className="flex items-center justify-self-end">{end}</div>
    </div>
  );
}
