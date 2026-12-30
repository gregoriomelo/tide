export type CelestialSymbolKind = 'sunrise' | 'sunset' | 'moonrise';

export interface CelestialGlyphProps {
  kind: CelestialSymbolKind;
}

export function CelestialGlyph({ kind }: CelestialGlyphProps) {
  if (kind === 'sunrise') {
    return (
      <>
        <line x1="-7.5" y1="5.5" x2="7.5" y2="5.5" />
        <path d="M -4.2 5.5 A 4.2 4.2 0 0 1 4.2 5.5" />
        <line x1="0" y1="-1.2" x2="0" y2="-6.6" />
        <path d="M -2.6 -4.1 L 0 -6.7 L 2.6 -4.1" />
      </>
    );
  }

  if (kind === 'sunset') {
    return (
      <>
        <line x1="-7.5" y1="5.5" x2="7.5" y2="5.5" />
        <path d="M -4.2 5.5 A 4.2 4.2 0 0 1 4.2 5.5" />
        <line x1="0" y1="-6.6" x2="0" y2="-1.2" />
        <path d="M -2.6 -3.8 L 0 -1.2 L 2.6 -3.8" />
      </>
    );
  }

  return (
    <>
      <line x1="-7.5" y1="5.5" x2="7.5" y2="5.5" />
      <path d="M 0 -6 A 4.5 4.5 0 1 0 4.5 -1.5 A 3.5 3.5 0 0 1 0 -6 Z" />
    </>
  );
}

export interface CelestialIconProps {
  kind: CelestialSymbolKind;
  className?: string;
}

export function CelestialIcon({ kind, className }: CelestialIconProps) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="-9 -9 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <CelestialGlyph kind={kind} />
    </svg>
  );
}
