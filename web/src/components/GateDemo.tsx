import { EditorContent, useEditor } from "@tiptap/react";
import { Menu, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { serializeDoc } from "../lib/blocks";
import { DEFAULT_MARGINS, type Margins } from "../lib/margins";
import { acceptSuggestions, beginRequest, endRequest, updateLive, updateProposal } from "../lib/suggestions";
import { DemoPrompt, type DemoPromptProps, demoExtensions } from "./LiveDemo";
import { Rulers } from "./Rulers";
import { Bubble, type Pop } from "./SelectionMenu";
import { TB, Toolbar } from "./Toolbar";

const PAPER = "#eeede8";
const RULE = "#dcdbd5";
const DONE = "#0a0a0a";
const PLANNED = "#dfded9";

const styled = (style: string) => (text: string) => `<span style="${style}">${text}</span>`;
const sans = styled("font-family: Manrope, sans-serif");
const small = styled("font-family: Manrope, sans-serif; font-size: 9pt");
const big = styled("font-family: Manrope, sans-serif; font-size: 24pt");
const mono = styled("font-family: 'JetBrains Mono', monospace; font-size: 8pt");
const label = styled("font-family: 'JetBrains Mono', monospace; font-size: 8pt; color: #7a7a76");

const BLANK = "<p></p>";
const PLAIN = 'data-lines="none" data-outline="none"';
const HEAD = `<table ${PLAIN}><tbody><tr><td><p>${mono("CREATORS")}</p></td><td><p style="text-align: right">${mono("02 / SUMMARY")}</p></td></tr></tbody></table>`;
const TITLE = `<h1 style="line-height: 1.5">${styled("font-family: Manrope, sans-serif; font-size: 36pt")("Summary.")}</h1>`;
const LONG = `<p>${sans("This was the first week of phase 01. The whole backend can now be started locally by running just one single command, the environment has been documented, and the addresses between the services are now set in the configuration and not in the code, so the same backend can be deployed to any environment.")}</p>`;
const SHORT = `<p>${sans("First week of phase 01. The backend starts with one command, the environment is documented, and the same build deploys anywhere.")}</p>`;

const WEEKS = 8;
/** First and last week of each phase. */
const PHASES = [
  [1, 2],
  [3, 4],
  [5, 7],
  [8, 8],
];
/** Keeps "Phase 01" on one line in a narrow sheet. */
const phase = (n: number) => `Phase\u00a00${n}`;
const weeks = (cell: (week: number) => string) => Array.from({ length: WEEKS }, (_, i) => cell(i + 1)).join("");
const TIMELINE = `<table data-lines="horizontal" data-outline="none" style="--table-border: ${RULE}"><colgroup><col style="width: 20%">${weeks(() => '<col style="width: 10%">')}</colgroup><tbody><tr><th style="background-color: ${PAPER}"><p></p></th>${weeks((w) => `<th style="background-color: ${PAPER}"><p style="text-align: center">${label(`W${w}`)}</p></th>`)}</tr>${PHASES.map(
  ([from, to], i) =>
    `<tr><td><p>${small(phase(i + 1))}</p></td>${weeks((w) => `<td${w < from || w > to ? "" : ` style="background-color: ${w === 1 ? DONE : PLANNED}"`}><p></p></td>`)}</tr>`,
).join("")}</tbody></table>`;

const NUMBERS = `<table ${PLAIN}><tbody><tr>${[
  ["WEEK", "W1", "7–11 Dec"],
  ["COMPLETED", "12.5%", "10 of 80 hours"],
  ["FINDINGS", "3", "1 high, 2 low"],
]
  .map(([name, value, note]) => `<td>${[label(name), big(value), small(note)].map((t) => `<p style="text-align: center">${t}</p>`).join("")}</td>`)
  .join("")}</tr></tbody></table>`;

type Ask = Pick<DemoPromptProps, "mode" | "scope" | "placeholder"> & {
  ask: string;
  /** The block it's asked on. */
  block: number;
  next: string;
};

/** Each is accepted before the next, so `block` counts what came before. */
const ASKS: Ask[] = [
  { mode: "edit", scope: "1 block", placeholder: "What should change in the selection?", ask: "Make this shorter", block: 2, next: SHORT },
  { mode: "write", scope: "New text", placeholder: "What should I write here?", ask: "Add a timeline of the four phases", block: 4, next: TIMELINE },
  { mode: "write", scope: "New text", placeholder: "What should I write here?", ask: "Add this week's numbers", block: 6, next: NUMBERS },
];

const MARGINS: Margins = { ...DEFAULT_MARGINS, top: 12, left: 16, right: 16 };

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Pointer {
  x: number;
  y: number;
  /** How long it takes to get there; 0 while dragging, which moves it frame by frame. */
  ms: number;
  down: boolean;
}

/** Scales every wait and pointer move together; lower is faster. */
const PACE = 0.62;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms * PACE));
const noop = () => {};
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The editor's own toolbar, rulers, sheet and suggestions, replaying three scripted requests for someone who lands on
 * the sign-in without knowing what asert is. Nothing is sent or saved. Plays once and rests on the finished document,
 * so nothing moves beside the form while it's filled in.
 */
export function GateDemo() {
  const page = useRef<HTMLDivElement>(null);
  const [margins, setMargins] = useState(MARGINS);
  const [prompt, setPrompt] = useState<DemoPromptProps | null>(null);
  /** One box per selected line, drawn: a real selection would take the caret from the email field. */
  const [selected, setSelected] = useState<Box[]>([]);
  const [pop, setPop] = useState<Pop | null>(null);
  const [pointer, setPointer] = useState<Pointer | null>(null);

  const editor = useEditor({
    extensions: demoExtensions,
    content: HEAD + TITLE + (still() ? SHORT + BLANK + TIMELINE + BLANK + NUMBERS : LONG + BLANK.repeat(4)),
    editable: false,
    editorProps: { attributes: { class: "doc-content", spellcheck: "false" } },
    // In the title: left at the start, the caret is in the header's table, which would show as selected.
    onCreate: ({ editor }) => void editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1),
  });

  useEffect(() => {
    if (!editor || still()) return;
    let cancelled = false;
    const live = () => !cancelled && !editor.isDestroyed;

    /** A viewport box, in the sheet's own coordinates. */
    const local = (r: DOMRect): Box => {
      const sheet = page.current!.getBoundingClientRect();
      return { left: r.left - sheet.left, top: r.top - sheet.top, width: r.width, height: r.height };
    };

    const moveTo = async (x: number, y: number, ms = 650) => {
      if (!live()) return;
      setPointer({ x, y, ms, down: false });
      await sleep(ms + 120);
    };
    const click = async (times = 1) => {
      for (let i = 0; i < times * 2; i++) {
        if (!live()) return;
        setPointer((p) => p && { ...p, ms: 0, down: i % 2 === 0 });
        await sleep(90);
      }
    };
    const clickOn = async (button: Element | null | undefined) => {
      if (!button) return;
      // Its card may still be scaling in, and would be measured short of where it lands.
      const growing = document.getAnimations().filter((a) => ((a.effect as KeyframeEffect).target as Element | null)?.contains(button));
      await Promise.allSettled(growing.map((a) => a.finished));
      if (!live()) return;
      const b = local(button.getBoundingClientRect());
      await moveTo(b.left + b.width / 2, b.top + b.height / 2);
      await click();
    };

    /** Drags over a whole paragraph, the selection following the pointer line by line. */
    const dragOver = async (paragraph: Element) => {
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const box = local(paragraph.getBoundingClientRect());
      const text = [...range.getClientRects()].map(local).filter((r) => r.width > 0);
      // The styled span and the text inside it each report every line.
      const lines = text.filter((r, i) => text.findIndex((o) => Math.abs(o.top - r.top) < 4) === i);
      if (!lines.length) return;
      const height = box.height / lines.length;
      const from = lines[0].left;
      const to = lines[lines.length - 1].left + lines[lines.length - 1].width;

      await moveTo(from, box.top + height / 2, 800);
      const began = performance.now();
      const ms = 1100 * PACE;
      for (let t = 0; t < 1 && live(); ) {
        await new Promise(requestAnimationFrame);
        t = Math.min((performance.now() - began) / ms, 1);
        const eased = t * t * (3 - 2 * t);
        const x = from + (to - from) * eased;
        const y = box.top + height / 2 + (box.height - height) * eased;
        const at = Math.min(Math.floor((y - box.top) / height), lines.length - 1);
        setPointer({ x, y, ms: 0, down: true });
        setSelected(
          lines.slice(0, at + 1).map((l, i) => ({
            left: l.left,
            top: box.top + i * height,
            width: i < at ? l.width : Math.max(0, Math.min(x - l.left, l.width)),
            height,
          })),
        );
      }
      if (!live()) return;
      setPointer((p) => p && { ...p, down: false });
      setPop({ id: 1, x: to, y: box.top + box.height + 10, up: false });
      await sleep(650);
      await clickOn(page.current?.querySelector("[data-demo-bubble] button"));
      if (live()) setPop(null);
    };

    const play = async ({ ask, block, next, ...look }: Ask) => {
      const view = editor.view;
      const el = view.dom.children[block];
      if (!el || !page.current) return;
      const writing = look.mode === "write";
      if (writing) {
        const b = local(el.getBoundingClientRect());
        await moveTo(b.left + 60, b.top + b.height / 2);
        await click(2);
      } else await dragOver(el);
      if (!live()) return;

      const box = local(el.getBoundingClientRect());
      const top = writing ? box.top : box.top + box.height + 10;
      for (let n = 0; n <= ask.length; n++) {
        if (!live()) return;
        setPrompt({ ...look, top, text: ask.slice(0, n) });
        await sleep(n ? 34 : 450);
      }
      await sleep(450);
      if (!live()) return;
      setPrompt(null);
      setSelected([]);

      const blocks = serializeDoc(view.state.doc).split("\n");
      const id = beginRequest(view, blocks, { start: block, end: block });
      if (writing) await sleep(1100);
      else {
        const words = next.replace(/<[^>]*>/g, "").split(" ");
        for (let n = 1; n <= words.length && live(); n++) {
          updateLive(view, id, `<p>${words.slice(0, n).join(" ")} `);
          await sleep(70);
        }
      }
      if (!live()) return;
      updateProposal(view, id, [...blocks.slice(0, block), next, ...blocks.slice(block + 1)], true);
      endRequest(view, id, true);
      await sleep(1700);
      await clickOn(live() ? view.dom.querySelector(".sg-accept") : null);
      if (live()) acceptSuggestions(view);
    };

    void (async () => {
      await document.fonts.ready;
      await sleep(700);
      if (!live() || !page.current) return;
      setPointer({ x: page.current.clientWidth * 0.7, y: 330, ms: 0, down: false });
      await sleep(400);
      for (const ask of ASKS) {
        if (!live()) return;
        await play(ask);
        await sleep(500);
      }
      if (live()) setPointer(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [editor]);

  return (
    // Named as the app's main column: the change chips move off a gutter this narrow by its width.
    <section className="@container/doc flex h-full flex-col text-left" aria-label="asert's editor changing a document from three one-line requests">
      {/* inert: it looks like the app, but none of it may take a click or the Tab key from the form. */}
      <div className="shrink-0" inert>
        <div className="tabbar">
          <div className="tab active pr-[9px]">
            <span className="min-w-0 flex-1 truncate text-[13.5px] tracking-[-0.005em]">Weekly report</span>
            <X size={14} strokeWidth={1.75} className="text-faint" />
          </div>
          <span className="tab-new">
            <Plus size={15} strokeWidth={1.75} />
          </span>
        </div>
        <Toolbar
          editor={editor}
          start={
            <span className={`${TB.btn} w-8 text-text`}>
              <Menu size={16} strokeWidth={1.75} />
            </span>
          }
        />
      </div>
      {/* The ruler numbers a whole A4; here the sheet is as wide as its half of the screen, so they stop at its edge. */}
      <div className="flex min-h-0 flex-1 bg-canvas [&_.canvas]:overflow-hidden [&_.ruled>div:first-child>div]:overflow-hidden">
        <Rulers margins={margins} onChange={setMargins}>
          <div
            className="page w-full! max-w-[210mm] max-[1180px]:[&_:is(td,th)]:px-0.5"
            style={{ background: PAPER }}
            ref={page}
            inert
          >
            {selected.map((line, i) => (
              <div key={i} className="absolute -z-1 bg-blue/18" style={line} />
            ))}
            <EditorContent editor={editor} />
            {editor && pop && (
              <div data-demo-bubble>
                <Bubble pop={pop} editor={editor} onAsk={noop} onGenerate={noop} />
              </div>
            )}
            {prompt && <DemoPrompt {...prompt} />}
            {pointer && (
              <svg
                className="absolute top-0 left-0 z-30 drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)]"
                style={{
                  // As macOS does: gone while typing, when it would sit over the words.
                  opacity: prompt ? 0 : 1,
                  transform: `translate(${pointer.x}px, ${pointer.y}px) scale(${pointer.down ? 0.86 : 1})`,
                  transformOrigin: "0 0",
                  transition: `transform ${pointer.ms * PACE}ms cubic-bezier(0.4, 0, 0.2, 1)`,
                }}
                width="18"
                height="22"
                viewBox="0 0 18 22"
                aria-hidden="true"
              >
                <path d="M1 1v16.2l4.3-4 2.8 6.6 3-1.3-2.8-6.4H14.5z" fill="#0a0a0a" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
              </svg>
            )}
          </div>
        </Rulers>
      </div>
    </section>
  );
}
