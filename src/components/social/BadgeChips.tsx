import type { BadgeCounts } from '../../hooks/useGamification'

// SOTD / SOTW / SOTM next to a name. The current holder of each title gets the
// bright, glowing version; titles won before show in a quiet style with the count.
const KINDS = [
  { key: 'sotm', current: 'currentMonth', label: 'SOTM', title: 'Student of the Month',
    on: 'bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white shadow-[0_0_10px_rgba(168,85,247,0.55)] ring-1 ring-fuchsia-300',
    off: 'bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-950 dark:text-violet-300 dark:border-violet-800' },
  { key: 'sotw', current: 'currentWeek', label: 'SOTW', title: 'Student of the Week',
    on: 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-[0_0_10px_rgba(14,165,233,0.55)] ring-1 ring-sky-300',
    off: 'bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-800' },
  { key: 'sotd', current: 'currentDay', label: 'SOTD', title: 'Student of the Day',
    on: 'bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-[0_0_10px_rgba(245,158,11,0.6)] ring-1 ring-amber-200',
    off: 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800' },
] as const

export function BadgeChips({ badges }: { badges: BadgeCounts | undefined }) {
  if (!badges) return null
  const shown = KINDS.filter(k => badges[k.key] > 0 || badges[k.current])
  if (shown.length === 0) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1" dir="ltr">
      {shown.map(k => {
        const count = badges[k.key]
        const isCurrent = badges[k.current]
        const tip = `${k.title}${isCurrent ? ' (current)' : ''} · won ${count} time${count === 1 ? '' : 's'}`
        return (
          <span
            key={k.key}
            title={tip}
            aria-label={tip}
            className={`inline-flex items-center px-1.5 py-px rounded-md text-[10px] font-extrabold tracking-wide leading-4 whitespace-nowrap ${isCurrent ? k.on : k.off}`}
          >
            {isCurrent && <span aria-hidden className="mr-0.5">★</span>}
            {k.label}{count > 1 && <span className="opacity-90">×{count}</span>}
          </span>
        )
      })}
    </span>
  )
}
