import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Whole requests, not topics: picked, they fill the sheet to be edited or sent, and show how to ask. */
const STARTERS = [
  {
    label: "Proposal",
    ask: "Write a one-page proposal to redesign a restaurant's website, with a table of phases, dates and prices",
  },
  {
    label: "Weekly report",
    ask: "Write a weekly report for a product team: summary, a timeline table and three key numbers",
  },
  {
    label: "Meeting agenda",
    ask: "Write the agenda for a 30-minute project kickoff, with a table of minutes, topics and owners",
  },
  {
    label: "Diagram",
    ask: "Draw a diagram of how an online order goes from checkout to delivery, with a short explanation of each step",
  },
];

interface Props {
  /** Settles once the document exists, or failed to. */
  onAsk: (ask: string) => Promise<void>;
}

/** The home's empty sheet, where a document's own would be: what's typed on it is asked of the AI, which writes it there. */
export function HomePage({ onAsk }: Props) {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  const fit = () => {
    const el = field.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit, [value]);
  // A turned phone or the sidebar rewraps the text without changing it.
  useEffect(() => {
    let width = 0;
    const ro = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      fit();
    });
    ro.observe(field.current!);
    return () => ro.disconnect();
  }, []);

  const submit = async () => {
    const ask = value.trim();
    if (!ask || sending) return;
    setSending(true);
    await onAsk(ask);
    setSending(false);
  };

  return (
    <form
      className="home-page"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onMouseDown={(e) => {
        // The whole sheet is the field, not only its line of text.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        field.current?.focus();
      }}
    >
      <textarea
        ref={field}
        rows={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void submit();
        }}
        placeholder="What do you want to write?"
        aria-label="What do you want to write?"
        autoFocus
      />
      {value.trim() ? (
        <button type="submit" className="home-write" disabled={sending}>
          Write it <kbd>↵</kbd>
        </button>
      ) : (
        <div className="home-starters">
          {STARTERS.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => {
                setValue(s.ask);
                field.current?.focus();
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
