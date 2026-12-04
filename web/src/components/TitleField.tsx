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
      className="title"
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
