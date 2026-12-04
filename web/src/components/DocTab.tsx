import { X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { TitleField } from "./TitleField";
import "./DocTab.css";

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
    <div className={`tab doc-tab ${active ? "active" : ""}`} title={title || "Sin título"}>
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
        <button className={`tab-open ${title ? "" : "tab-untitled"}`} onDoubleClick={() => setRenaming(true)}>
          {title || "Sin título"}
        </button>
      )}
      {pending > 0 && (
        <span className="tab-badge" title={`${pending} ${pending === 1 ? "cambio propuesto" : "cambios propuestos"}`}>
          {pending}
        </span>
      )}
      <button className="tab-close" onClick={onClose} disabled={closeDisabled} aria-label="Cerrar documento" title="Cerrar documento">
        <X size={14} strokeWidth={1.75} />
      </button>
    </div>,
    slot,
  );
}
