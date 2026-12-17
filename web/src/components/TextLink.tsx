import { Check, Link, Users } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { call } from "../lib/documents";
import { Throbber } from "./Throbber";

const urlOf = (token: string) => `${location.origin}/api/text/${token}`;

/**
 * Who else reads the document. For now, AIs: the document's one public plain-text link, made the first time the
 * popover opens and fetched while it's open, so copying it is instant.
 */
export function TextLink({ docId }: { docId: string }) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);

  // Portalled and fixed: over the sheet and its side panels, whatever stacking the bar sits in.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = button.current?.getBoundingClientRect();
      // As the bar's other popovers: 8px under the button, its corner 6px past the button's.
      if (r) setAt({ top: r.bottom + 8, right: Math.max(4, innerWidth - r.right - 6) });
    };
    place();
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!token) {
      setFailed(false);
      call<{ token: string }>(`/documents/${docId}/link`, { method: "POST" }).then(
        (r) => setToken(r.token),
        () => setFailed(true),
      );
    }
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !pop.current?.contains(t)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, docId]);

  function copy() {
    if (!token) return;
    navigator.clipboard.writeText(urlOf(token)).then(() => {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1400);
    });
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Collaborators"
        title="Collaborators"
        onClick={() => setOpen((v) => !v)}
        className={`grid size-7 cursor-pointer place-items-center rounded-[7px] border-none transition-colors duration-120 ${open ? "bg-hover text-ink" : "bg-transparent text-text hover:bg-hover hover:text-ink"}`}
      >
        <Users size={15} strokeWidth={1.75} />
      </button>
      {open &&
        at &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label="Collaborators"
            style={{ top: at.top, right: at.right }}
            className="fixed z-[100] w-[300px] origin-top-right animate-[bubble-in_140ms_ease-out] overflow-hidden rounded-[14px] border border-line-strong bg-bg font-sans tracking-[-0.005em] text-ink shadow-[0_14px_40px_rgba(0,0,0,0.14)]"
          >
            <p className="m-0 border-b border-line px-3.5 py-2.5 text-[13px] font-medium">Share</p>
            <div className="flex items-center gap-3 py-2.5 pr-2.5 pl-3.5">
              <p className="m-0 min-w-0 flex-1 text-[13.5px] text-text">Link for AIs</p>
              <button
                type="button"
                onClick={copy}
                disabled={!token}
                title={failed ? "Couldn't make the link" : undefined}
                className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] border border-line bg-bg px-2.5 font-sans text-[13px] text-ink transition-colors duration-120 enabled:hover:bg-hover disabled:cursor-default disabled:text-faint"
              >
                {copied ? (
                  <Check size={14} strokeWidth={2} />
                ) : token || failed ? (
                  <Link size={14} strokeWidth={1.75} />
                ) : (
                  <Throbber size={13} label="Making the link" />
                )}
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
