/**
 * The Cagar mark: a coin held inside a bracket, the bracket open on one side (the part that returns).
 * Drawn with currentColor and the theme's --returned color.
 */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="mark">
      <path d="M12 4H6a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M20 4h6a2 2 0 0 1 2 2v7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M28 20v6a2 2 0 0 1-2 2h-6" fill="none" stroke="var(--returned)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="16" cy="16" r="5" fill="currentColor" />
    </svg>
  );
}
