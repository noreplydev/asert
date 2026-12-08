import { X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Throbber } from "./Throbber";
import { TitleField } from "./TitleField";

export type SaveState = "saved" | "saving" | "unsaved" | "failed";

interface Props {
  /** The document's place in the workspace's tab strip. */
  slot: HTMLElement | null;
  title: string;
  active: boolean;
  /** Proposed changes waiting for review. */
  pending: number;
  save: SaveState;
  /** Opens with the name field focused, for a document that has none yet. */
  startRenaming: boolean;
  closeDisabled: boolean;
  onRename: (title: string) => void;
  /** The rename ended; the editor takes focus back. */
  onRenamed: () => void;
  onClose: () => void;
}

/**
 * An open document's tab. A click brings it forward (the workspace catches the pointerdown through
 * the portal); a double-click renames it.
 */
export function DocTab({ slot, title, active, pending, save, startRenaming, closeDisabled, onRename, onRenamed, onClose }: Props) {
  const [renaming, setRenaming] = useState(startRenaming);
  // From the first unsaved keystroke, not only while the request is out: the wait before it is part of saving.
  const saving = save === "saving" || save === "unsaved";
  if (!slot) return null;

  return createPortal(
    // pr-[9px] mirrors the title's inset once the ×'s own padding is counted.
    <div className={`tab group pr-[9px] ${active ? "active" : ""}`} title={title || "Untitled document"}>
      {renaming ? (
        <TitleField
          value={title}
          onChange={onRename}
          onDone={() => {
            setRenaming(false);
            onRenamed();
          }}
        />
      ) : (
        <button
          className={`h-full min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left font-sans text-[13.5px] font-normal tracking-[-0.005em] ${title ? "text-inherit" : "text-faint"}`}
          onDoubleClick={() => setRenaming(true)}
        >
          {title || "Untitled document"}
        </button>
      )}
      {pending > 0 && (
        // Changes waiting for review, so a tab behind the one in front still says it needs a look.
        <span
          className="h-[18px] min-w-[18px] shrink-0 rounded-full bg-blue px-[5px] text-center font-sans text-[11px] leading-[18px] font-medium text-white"
          title={`${pending} ${pending === 1 ? "proposed change" : "proposed changes"}`}
        >
          {pending}
        </span>
      )}
      {/* While saving the throbber takes the ×'s place; hovering brings the × back. */}
      <button
        className={`flex size-5 shrink-0 items-center justify-center rounded-[5px] border-none bg-transparent p-0 text-faint transition-[opacity,background-color,color] duration-[120ms] group-hover:opacity-100 focus-visible:opacity-100 enabled:hover:bg-hover enabled:hover:text-ink ${active || saving ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
        disabled={closeDisabled}
        aria-label={saving ? "Close document (saving…)" : "Close document"}
        title={saving ? "Saving… Close document" : "Close document"}
      >
        {saving && (
          <span className="flex group-hover:hidden group-focus-within:hidden" aria-hidden="true">
            <Throbber size={15} />
          </span>
        )}
        <X size={14} strokeWidth={1.75} className={saving ? "hidden group-hover:block group-focus-within:block" : ""} />
      </button>
    </div>,
    slot,
  );
}
