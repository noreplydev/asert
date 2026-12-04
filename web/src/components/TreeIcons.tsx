import type { ReactNode } from "react";

// Filled glyphs: lucide only draws outlines, which read as a code editor's file tree.

function Glyph({ size = 18, children }: { size?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  );
}

const folder = (
  <>
    <path
      fill="currentColor"
      d="M2.5 6.5A2.5 2.5 0 0 1 5 4h3.9c.62 0 1.21.23 1.67.65L12 6h7a2.5 2.5 0 0 1 2.5 2.5v9A2.5 2.5 0 0 1 19 20H5a2.5 2.5 0 0 1-2.5-2.5z"
    />
    <path fill="#fff" fillOpacity="0.22" d="M2.5 9h19v-.5A2.5 2.5 0 0 0 19 6H12l-1.44-1.35A2.4 2.4 0 0 0 8.9 4H5a2.5 2.5 0 0 0-2.5 2.5z" />
  </>
);

const doc = (
  <>
    <path
      fill="currentColor"
      d="M6.5 2h7.38c.4 0 .78.16 1.06.44l4.62 4.62c.28.28.44.66.44 1.06V19.5A2.5 2.5 0 0 1 17.5 22h-11A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"
    />
    <path fill="#fff" fillOpacity="0.45" d="M14 2.2V6.5A1.5 1.5 0 0 0 15.5 8h4.3z" />
    <rect x="7.5" y="12" width="9" height="1.6" rx="0.8" fill="#fff" />
    <rect x="7.5" y="15.4" width="6" height="1.6" rx="0.8" fill="#fff" />
  </>
);

export const FolderGlyph = ({ size }: { size?: number }) => <Glyph size={size}>{folder}</Glyph>;

export const DocGlyph = ({ size }: { size?: number }) => <Glyph size={size}>{doc}</Glyph>;

export const PersonGlyph = ({ size }: { size?: number }) => (
  <Glyph size={size}>
    <circle cx="12" cy="7.5" r="4.5" fill="currentColor" />
    <path fill="currentColor" d="M3.5 20c0-3.6 3.8-6.5 8.5-6.5s8.5 2.9 8.5 6.5v.5A1.5 1.5 0 0 1 19 22H5a1.5 1.5 0 0 1-1.5-1.5z" />
  </Glyph>
);

/** Drawn for the menu bar's 10.5px mono caps: cap-high, with 1px strokes on the pixel grid like the letters' stems. */
export const PanelGlyph = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" aria-hidden="true">
    <rect x="0.5" y="1.5" width="11" height="9" rx="2" />
    <path d="M4.5 1.5v9" />
  </svg>
);
