interface Props {
  value: string;
  onChange: (title: string) => void;
  /** Enter or Esc hands focus back to the document. */
  onDone: () => void;
}

export function TitleField({ value, onChange, onDone }: Props) {
  return (
    <input
      className="title"
      value={value}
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
