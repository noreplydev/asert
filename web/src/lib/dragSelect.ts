import { Extension } from "@tiptap/core";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import { CellSelection, cellAround } from "@tiptap/pm/tables";
import type { EditorView } from "@tiptap/pm/view";

/** Distance from the scroller's edge where auto-scroll kicks in, and its top speed per frame. */
const EDGE = 40;
const MAX_SPEED = 28;

const WORD = /[\p{L}\p{N}_'’]/u;

/** Fired on the editor DOM when an empty top-level block is double-clicked; detail is its block index. */
export const WRITE_EVENT = "notes-write";

/**
 * Double click selects the word, triple click the paragraph. Native multi-click selection
 * no longer fires once the first mousedown is ours, so these are done here too.
 */
function multiClick(view: EditorView, event: MouseEvent): boolean {
  const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!at) return false;
  const $pos = view.state.doc.resolve(at.pos);
  if (!$pos.parent.isTextblock) return false;
  if (event.detail === 2 && $pos.depth === 1 && $pos.parent.content.size === 0) {
    view.dom.dispatchEvent(new CustomEvent(WRITE_EVENT, { detail: $pos.index(0) }));
    return true;
  }
  let from = $pos.start();
  let to = $pos.end();
  if (event.detail === 2) {
    const text = $pos.parent.textContent;
    let l = $pos.parentOffset;
    let r = $pos.parentOffset;
    if (WORD.test(text[r] ?? "") || WORD.test(text[l - 1] ?? "")) {
      while (l > 0 && WORD.test(text[l - 1])) l--;
      while (r < text.length && WORD.test(text[r])) r++;
    } else {
      r = Math.min(r + 1, text.length);
    }
    to = from + r;
    from = from + l;
  }
  view.focus();
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
  return true;
}

/**
 * Mouse selection that keeps tracking once the pointer leaves the text column, like Docs:
 * the pointer is projected onto the column, and holding it past the top or bottom of the
 * scroller scrolls the page while the selection grows.
 *
 * Drags that start inside an existing selection (drag-to-move) and clicks on form controls
 * stay native.
 */
function startDrag(view: EditorView, event: MouseEvent): boolean {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return false;
  const target = event.target as HTMLElement;
  if (target.closest("input, label, button, [contenteditable='false']")) return false;
  if (event.detail === 2 || event.detail === 3) return multiClick(view, event);
  if (event.detail > 3) return false;

  const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!at) return false;
  const { from, to, empty, anchor: current } = view.state.selection;
  if (!event.shiftKey && !empty && at.pos >= from && at.pos <= to) return false;

  const anchor = event.shiftKey ? current : at.pos;
  const scroller = view.dom.closest(".canvas") as HTMLElement | null;
  let pointer = { x: event.clientX, y: event.clientY };
  let frame = 0;

  const select = () => {
    const dom = view.dom.getBoundingClientRect();
    const box = scroller?.getBoundingClientRect() ?? dom;
    const left = Math.min(Math.max(pointer.x, dom.left + 1), dom.right - 1);
    const top = Math.min(Math.max(pointer.y, Math.max(dom.top, box.top) + 1), Math.min(dom.bottom, box.bottom) - 1);
    const head = view.posAtCoords({ left, top });
    if (!head) return;
    const doc = view.state.doc;
    // Across cells of one table it selects the cells, as the table's own drag would: what merging acts on.
    const from = cellAround(doc.resolve(anchor));
    const to = cellAround(doc.resolve(head.pos));
    const sel =
      from && to && from.pos !== to.pos && from.node(-1) === to.node(-1)
        ? CellSelection.create(doc, from.pos, to.pos)
        : TextSelection.between(doc.resolve(anchor), doc.resolve(head.pos));
    if (!sel.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(sel).setMeta("pointer", true));
  };

  const scroll = () => {
    frame = 0;
    if (!scroller) return;
    const box = scroller.getBoundingClientRect();
    const over = pointer.y < box.top + EDGE ? pointer.y - (box.top + EDGE) : pointer.y > box.bottom - EDGE ? pointer.y - (box.bottom - EDGE) : 0;
    if (!over) return;
    scroller.scrollTop += Math.max(-MAX_SPEED, Math.min(MAX_SPEED, over / 2));
    select();
    frame = requestAnimationFrame(scroll);
  };

  const move = (e: MouseEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
    select();
    if (!frame) frame = requestAnimationFrame(scroll);
  };

  const up = () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("mousemove", move);
    document.removeEventListener("mouseup", up);
  };

  view.focus();
  select();
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up);
  return true;
}

export const DragSelect = Extension.create({
  name: "dragSelect",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mousedown(view, event) {
              if (!startDrag(view, event)) return false;
              // We own this drag: no native selection racing ours once the pointer leaves the text.
              event.preventDefault();
              return true;
            },
          },
        },
      }),
    ];
  },
});
