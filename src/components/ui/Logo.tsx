// Zaker mark: an hourglass-shaped Z inside a study-timer ring; the amber dot is "now".
// Same drawing as public/favicon.svg: change both together.
export function Logo({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="15" fill="#082f49" />
      <circle cx="32" cy="32" r="23" fill="none" stroke="#0c4a6e" strokeWidth="3.5" />
      <path d="M32 9 A23 23 0 1 1 9 32" fill="none" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
      <polygon points="24.5,24.8 33.5,24.8 29,29.2" fill="#7dd3fc" />
      <polygon points="29.5,39.6 40,39.6 35,34.6" fill="#f59e0b" />
      <path
        d="M21.5 20.5 H42.5 L21.5 43.5 H42.5"
        fill="none" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"
      />
      <circle cx="9" cy="32" r="4" fill="#f59e0b" />
    </svg>
  )
}
