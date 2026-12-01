import { Extension } from "@tiptap/core";
import { GapCursor } from "@tiptap/pm/gapcursor";
import type { Node as PMNode, ResolvedPos } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** Blocks with no line of their own to put the cursor on before or after them. */
const isBox = (node: PMNode | null | undefined) => !!node && (node.type.name === "table" || node.type.name === "figure");

type Edge = "before" | "after";

/**
 * Which box edge the gap cursor is drawn on: between two boxes the same position is both "after
 * the first" and "before the second", so the side the user reached it from is remembered.
 */
interface Remembered {
  pos: number;
  edge: Edge;
}

const key = new PluginKey<Remembered | null>("blockGap");

const gapAt = (view: EditorView, pos: number, edge: Edge) => {
  view.dispatch(view.state.tr.setSelection(new GapCursor(view.state.doc.resolve(pos))).setMeta(key, { pos, edge }).scrollIntoView());
  return true;
};

/** Leaves the gap for the block on that side: the gap plugin would skip past a gap it considers invalid. */
function leaveGap(view: EditorView, $pos: ResolvedPos, dir: 1 | -1): boolean {
  const next = Selection.findFrom($pos, dir) ?? Selection.near($pos, dir);
  view.dispatch(view.state.tr.setSelection(next).scrollIntoView());
  return true;
}

/** New paragraph at the gap, holding `text`, with the cursor at its end. */
function fillGap(view: EditorView, text: string): boolean {
  const { state } = view;
  const pos = state.selection.from;
  const paragraph = state.schema.nodes.paragraph.create(null, text ? state.schema.text(text) : null);
  const tr = state.tr.insert(pos, paragraph);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1 + text.length)).scrollIntoView());
  return true;
}

function handleArrow(view: EditorView, key: string): boolean {
  const { state } = view;
  const sel = state.selection;
  const up = key === "ArrowUp" || key === "ArrowLeft";
  const vertical = key === "ArrowUp" || key === "ArrowDown";

  if (sel instanceof GapCursor) return leaveGap(view, sel.$head, up ? -1 : 1);

  // A drawing is selected as a node: step out of it onto the gap on that side.
  if (sel instanceof NodeSelection && sel.$from.depth === 0 && isBox(sel.node)) {
    return up ? gapAt(view, sel.from, "before") : gapAt(view, sel.to, "after");
  }

  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  const { $from } = sel;

  // A paragraph next to a table or drawing: its edge goes to the gap, not into the box.
  if ($from.depth === 1) {
    const index = $from.index(0);
    const neighbour = up ? (index > 0 ? state.doc.child(index - 1) : null) : index + 1 < state.doc.childCount ? state.doc.child(index + 1) : null;
    const atEdge = vertical ? view.endOfTextblock(up ? "up" : "down") : up ? $from.parentOffset === 0 : $from.parentOffset === $from.parent.content.size;
    if (atEdge && isBox(neighbour)) return up ? gapAt(view, $from.before(1), "after") : gapAt(view, $from.after(1), "before");
    return false;
  }

  // Leaving a table through its first or last row.
  if (vertical && $from.node(1).type.name === "table") {
    const table = $from.node(1);
    let row = -1;
    for (let d = $from.depth; d > 1; d--) if ($from.node(d).type.name === "tableRow") row = $from.index(d - 1);
    const edgeRow = up ? row === 0 : row === table.childCount - 1;
    if (edgeRow && view.endOfTextblock(up ? "up" : "down")) return up ? gapAt(view, $from.before(1), "before") : gapAt(view, $from.after(1), "after");
  }
  return false;
}

/** The part of a box the cursor hugs: the table itself, or the drawing's frame inside its full-width figure. */
function visual(view: EditorView, pos: number): HTMLElement | null {
  const el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement)) return null;
  return el.tagName === "TABLE" ? el : (el.querySelector<HTMLElement>(":scope > .fig-box") ?? el);
}

/** A click beside a box, level with it: the gap before it on its left, after it on its right. */
function besideBox(view: EditorView, x: number, y: number, page: DOMRect): { pos: number; edge: Edge } | null {
  let hit: { pos: number; edge: Edge } | null = null;
  view.state.doc.forEach((node, pos) => {
    if (hit || !isBox(node)) return;
    const r = visual(view, pos)?.getBoundingClientRect();
    if (!r || y < r.top || y > r.bottom) return;
    if (x < r.left && x >= page.left) hit = { pos, edge: "before" };
    else if (x > r.right && x <= page.right) hit = { pos: pos + node.nodeSize, edge: "after" };
  });
  return hit;
}

/** Below the last block or in the space between blocks, when a table or drawing is on one side. */
function betweenBlocks(view: EditorView, y: number): { pos: number; edge: Edge } | null {
  const blocks: { node: PMNode; pos: number; rect: DOMRect }[] = [];
  view.state.doc.forEach((node, pos) => {
    const el = view.nodeDOM(pos);
    if (el instanceof HTMLElement) blocks.push({ node, pos, rect: el.getBoundingClientRect() });
  });
  for (let i = 0; i < blocks.length; i++) {
    const a = blocks[i];
    const b = blocks[i + 1];
    if (y < a.rect.bottom) return null;
    if (!b) return isBox(a.node) ? { pos: a.pos + a.node.nodeSize, edge: "after" } : null;
    if (y < b.rect.top) return isBox(a.node) ? { pos: b.pos, edge: "after" } : isBox(b.node) ? { pos: b.pos, edge: "before" } : null;
  }
  return null;
}

/** The box and edge a gap cursor at `head` is drawn against, if any. */
function edgeOf(view: EditorView, head: number): { pos: number; edge: Edge } | null {
  const $head = view.state.doc.resolve(head);
  if ($head.depth !== 0) return null;
  const remembered = key.getState(view.state);
  const before = $head.nodeBefore;
  const after = $head.nodeAfter;
  const edge: Edge | null =
    remembered?.pos === head && (remembered.edge === "before" ? isBox(after) : isBox(before)) ? remembered.edge : isBox(before) ? "after" : isBox(after) ? "before" : null;
  if (!edge) return null;
  return { pos: edge === "before" ? head : head - before!.nodeSize, edge };
}

/**
 * Puts the cursor right before or after a table or drawing, where ProseMirror's gap cursor only
 * goes when no text block is on the other side. It is drawn as a caret against the box's left or
 * right edge; typing or Enter there starts a new paragraph on that side.
 */
export const BlockGap = Extension.create({
  name: "blockGap",
  // Ahead of the gap cursor plugin, whose arrows would skip these gaps.
  priority: 200,

  addProseMirrorPlugins() {
    return [
      new Plugin<Remembered | null>({
        key,
        state: {
          init: () => null,
          apply: (tr, value: Remembered | null): Remembered | null => {
            const meta = tr.getMeta(key) as Remembered | undefined;
            if (meta) return meta;
            return value && tr.docChanged ? { ...value, pos: tr.mapping.map(value.pos) } : value;
          },
        },
        props: {
          handleKeyDown(view, event) {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
            if (event.key.startsWith("Arrow")) return handleArrow(view, event.key);
            if (event.key === "Enter" && view.state.selection instanceof GapCursor) return fillGap(view, "");
            return false;
          },
          handleTextInput(view, _from, _to, text) {
            return view.state.selection instanceof GapCursor ? fillGap(view, text) : false;
          },
          // Our caret replaces the gap plugin's horizontal line next to boxes.
          attributes: (state): Record<string, string> => {
            const sel = state.selection;
            if (!(sel instanceof GapCursor)) return {};
            const $head = sel.$head;
            return isBox($head.nodeBefore) || isBox($head.nodeAfter) ? { class: "gap-at-box" } : {};
          },
        },
        view(view) {
          const caret = document.createElement("div");
          caret.className = "gap-caret";
          caret.setAttribute("aria-hidden", "true");

          const draw = () => {
            const sel = view.state.selection;
            const page = view.dom.closest<HTMLElement>(".page");
            const at = sel instanceof GapCursor && view.hasFocus() ? edgeOf(view, sel.head) : null;
            const box = at && visual(view, at.pos);
            if (!page || !at || !box) {
              caret.remove();
              return;
            }
            const p = page.getBoundingClientRect();
            const r = box.getBoundingClientRect();
            Object.assign(caret.style, {
              top: `${r.top - p.top}px`,
              height: `${r.height}px`,
              left: `${(at.edge === "before" ? r.left - 4 : r.right + 3) - p.left}px`,
            });
            if (caret.parentElement !== page) page.appendChild(caret);
            // Restart the blink so the caret shows right away after each move.
            caret.style.animation = "none";
            void caret.offsetWidth;
            caret.style.animation = "";
          };

          // Clicks beside a box land in the sheet's margin, outside the editor's own DOM: listen on the document.
          const down = (event: MouseEvent) => {
            if (event.button !== 0 || !view.editable) return;
            const page = view.dom.closest<HTMLElement>(".page");
            const target = event.target as HTMLElement | null;
            if (!page || !target || !page.contains(target)) return;
            // Empty space only: the sheet's margin, the editor's background, a drawing's band beside its
            // frame. Text next to a wrapped drawing is level with it and must keep taking clicks.
            const onBackground = target === view.dom || target.classList.contains("page-gap");
            const empty = onBackground || target === page || target.matches("figure[data-figure]");
            if (!empty) return;
            const hit = besideBox(view, event.clientX, event.clientY, page.getBoundingClientRect()) ?? (onBackground ? betweenBlocks(view, event.clientY) : null);
            if (!hit) return;
            event.preventDefault();
            event.stopPropagation();
            view.focus();
            gapAt(view, hit.pos, hit.edge);
          };
          document.addEventListener("mousedown", down, true);
          view.dom.addEventListener("focus", draw);
          view.dom.addEventListener("blur", draw);
          draw();

          return {
            update: draw,
            destroy() {
              document.removeEventListener("mousedown", down, true);
              view.dom.removeEventListener("focus", draw);
              view.dom.removeEventListener("blur", draw);
              caret.remove();
            },
          };
        },
      }),
    ];
  },
});
