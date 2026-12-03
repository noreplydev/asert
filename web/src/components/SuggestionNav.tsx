import { Check, ChevronDown, ChevronUp, X } from "lucide-react";

interface Props {
  /** Zero-based position of the suggestion last navigated to. */
  at: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
}

export function SuggestionNav({ at, total, onPrev, onNext, onAcceptAll, onRejectAll }: Props) {
  return (
    <div className="sg-nav" role="group" aria-label="Sugerencias">
      <span className="sg-nav-count">
        {at + 1}
        <span className="sg-nav-of">/{total}</span>
      </span>
      <button className="sg-nav-arrow" onClick={onPrev} aria-label="Sugerencia anterior" title="Anterior">
        <ChevronUp size={14} />
      </button>
      <button className="sg-nav-arrow" onClick={onNext} aria-label="Sugerencia siguiente" title="Siguiente">
        <ChevronDown size={14} />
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
    </div>
  );
}
