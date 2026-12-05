interface Props {
  value: string;
  onChange: (title: string) => void;
  /** Enter, Esc or clicking away ends the rename and hands focus back to the document. */
  onDone: () => void;
}

/** Opened by a double-click on the tab, already focused with the name selected. */
export function TitleField({ value, onChange, onDone }: Props) {
  return (
    <input
      className="h-6 min-w-0 flex-1 border-none bg-transparent p-0 font-sans text-[13.5px] font-normal tracking-[-0.005em] text-ellipsis text-inherit placeholder:text-faint focus:outline-none"
      value={value}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onBlur={onDone}
      placeholder="Documento sin título"
      aria-label="Título del documento"
      title={value || undefined}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          onDone();
        }
      }}
    />
  );
}
