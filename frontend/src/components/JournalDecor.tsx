/**
 * Lightweight pure-CSS & minimal inline-SVG paper-cut / study-journal accents.
 * Strictly reserved for the 20% decorative/interactive layer (never over PDF text).
 */

export function WashiTape({
  variant = "yellow",
  className = "",
}: {
  variant?: "yellow" | "mint" | "pink" | "sky";
  className?: string;
}) {
  const tone =
    variant === "mint"
      ? "washi-tape-mint"
      : variant === "pink"
        ? "washi-tape-pink"
        : variant === "sky"
          ? "washi-tape-sky"
          : "";
  return <span aria-hidden="true" className={`washi-tape ${tone} ${className}`} />;
}

export function PaperclipIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M16.5 6.5v9.25a4.25 4.25 0 0 1-8.5 0V6a2.75 2.75 0 0 1 5.5 0v8.75a1.25 1.25 0 0 1-2.5 0V7.5" />
    </svg>
  );
}

export function HandUnderline({ className = "w-full" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 12"
      fill="none"
      preserveAspectRatio="none"
      className={className}
    >
      <path
        d="M3 8.5C52 3.2 145 2.5 217 7.8"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function HandArrow({ className = "h-5 w-8" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 36 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M2 15C10 6 22 5 32 10" />
      <path d="M26 5.5L33 10.3L26.5 14.5" />
    </svg>
  );
}

export function HandCheckIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M3.5 10.8L8 15.2L16.5 4.8" />
    </svg>
  );
}
