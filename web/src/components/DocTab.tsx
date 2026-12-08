import { X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { TitleField } from "./TitleField";

interface Props {
  /** The document's place in the workspace's tab strip. */
  slot: HTMLElement | null;
  title: string;
  active: boolean;
  /** Proposed changes waiting for review. */
  pending: number;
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
export function DocTab({ slot, title, active, pending, startRenaming, closeDisabled, onRename, onRenamed, onClose }: Props) {
  const [renaming, setRenaming] = useState(startRenaming);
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
      <button
        className={`flex size-5 shrink-0 items-center justify-center rounded-[5px] border-none bg-transparent p-0 text-faint transition-[opacity,background-color,color] duration-[120ms] group-hover:opacity-100 focus-visible:opacity-100 enabled:hover:bg-hover enabled:hover:text-ink ${active ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
        disabled={closeDisabled}
        aria-label="Close document"
        title="Close document"
      >
        <X size={14} strokeWidth={1.75} />
      </button>
    </div>,
    slot,
  );
}
