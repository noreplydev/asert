import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import { Pill } from "./Pill";

interface Props {
  /** Zero-based position of the revision last navigated to. */
  at: number;
  /** Revisions pending: one per AI request, whatever number of changes each holds. */
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
}

export function SuggestionNav({ at, total, onPrev, onNext, onAcceptAll, onRejectAll }: Props) {
  const noun = total === 1 ? "revisión" : "revisiones";
  const label = `${total} ${noun}`;

  return (
    <Pill
      className="sg-nav"
      label={`Revisiones pendientes: ${label}`}
      count={total}
      headLabel={(open) => (open ? `${at + 1} de ${total}` : `${label}: mostrar controles`)}
      head={(open) =>
        open ? (
          <>
            {at + 1}
            <span className="sg-nav-of">/{total}</span>
          </>
        ) : (
          <>
            <span className="sg-nav-total">{total}</span>
            {noun}
          </>
        )
      }
    >
      {(steer) => (
        <>
          <button className="sg-nav-arrow" onClick={steer(onNext)} aria-label="Revisión siguiente" title="Siguiente">
            <ChevronDown size={14} />
          </button>
          <button className="sg-nav-arrow" onClick={steer(onPrev)} aria-label="Revisión anterior" title="Anterior">
            <ChevronUp size={14} />
          </button>
          <span className="sg-nav-sep" />
          <button className="reject" onClick={onRejectAll} aria-label="Rechazar todo" title="Rechazar todo">
            <X size={13} />
            <span className="sg-nav-label">Rechazar todo</span>
          </button>
          <button className="accept" onClick={onAcceptAll} aria-label="Aceptar todo" title="Aceptar todo">
            <Check size={13} />
            <span className="sg-nav-label">Aceptar todo</span>
          </button>
        </>
      )}
    </Pill>
  );
}
