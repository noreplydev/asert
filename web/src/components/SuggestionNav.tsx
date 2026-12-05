import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import { Pill } from "./Pill";

// No padding, fill, colour or cursor here: each button sets its own, since utilities on one property don't override by order.
const BUTTON =
  "inline-flex h-[26px] items-center gap-[7px] rounded-full border-none font-mono text-[9.5px] leading-none tracking-[0.14em] uppercase transition-colors duration-120 [&_svg]:shrink-0";
const ARROW = `${BUTTON} w-[26px] cursor-pointer justify-center bg-transparent p-0 text-[#cfcfcf] hover:bg-[#262626] hover:text-white`;
// Labels drop to icons when the gutter is narrow, or gone (the controls sit above the sheet).
const NARROW = "@max-[324px]/side:w-[30px] @max-[324px]/side:justify-center @max-[324px]/side:p-0 @max-[1240px]/doc:w-[30px] @max-[1240px]/doc:justify-center @max-[1240px]/doc:p-0";
const LABEL = "@max-[324px]/side:hidden @max-[1240px]/doc:hidden";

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
      className="z-40"
      headClassName={(open) =>
        open
          ? `${BUTTON} cursor-default bg-transparent pr-2 pl-2.5 text-white tabular-nums`
          : `${BUTTON} cursor-pointer bg-transparent pr-3 pl-2.5 text-[#cfcfcf] tabular-nums`
      }
      label={`Revisiones pendientes: ${label}`}
      count={total}
      headLabel={(open) => (open ? `${at + 1} de ${total}` : `${label}: mostrar controles`)}
      head={(open) =>
        open ? (
          <>
            {at + 1}
            <span className="text-[#7a7a7a]">/{total}</span>
          </>
        ) : (
          <>
            <span className="text-white">{total}</span>
            {noun}
          </>
        )
      }
    >
      {(steer) => (
        <>
          <button className={ARROW} onClick={steer(onNext)} aria-label="Revisión siguiente" title="Siguiente">
            <ChevronDown size={14} />
          </button>
          <button className={ARROW} onClick={steer(onPrev)} aria-label="Revisión anterior" title="Anterior">
            <ChevronUp size={14} />
          </button>
          <span className="mx-[3px] h-3.5 w-px bg-[#3a3a3a]" />
          <button
            className={`${BUTTON} ${NARROW} cursor-pointer bg-transparent px-[11px] text-[#cfcfcf] hover:bg-[#2a1614] hover:text-[#ff8f84]`}
            onClick={onRejectAll}
            aria-label="Rechazar todo"
            title="Rechazar todo"
          >
            <X size={13} />
            <span className={LABEL}>Rechazar todo</span>
          </button>
          <button
            className={`${BUTTON} ${NARROW} cursor-pointer bg-blue px-[11px] text-white hover:bg-blue-hover`}
            onClick={onAcceptAll}
            aria-label="Aceptar todo"
            title="Aceptar todo"
          >
            <Check size={13} />
            <span className={LABEL}>Aceptar todo</span>
          </button>
        </>
      )}
    </Pill>
  );
}
