import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Crown, Medal } from 'lucide-react'
import type { LeaderboardEntry } from '../../types'
import type { BadgeCounts } from '../../hooks/useGamification'
import { StudentAvatar } from '../../lib/characters'
import { educationSummary } from '../../lib/education'
import { MAX_BACK, periodLabel, type RankPeriod } from '../../lib/periods'
import { formatHumanDuration } from '../../utils/time'
import { BadgeChips } from './BadgeChips'
import { NudgeButton } from './NudgeButton'

// Shared by the Rank and Groups pages.

const PERIODS: { id: RankPeriod; label: string }[] = [
  { id: 'day',   label: 'Day' },
  { id: 'week',  label: 'Week' },
  { id: 'month', label: 'Month' },
]

// Day / Week / Month chips, then ‹ period › to move to earlier weeks or months.
export function PeriodPicker({ period, offset, onPeriod, onOffset }: {
  period: RankPeriod; offset: number; onPeriod: (p: RankPeriod) => void; onOffset: (o: number) => void
}) {
  const { title, dates } = periodLabel(period, offset)
  const arrow = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-30 disabled:pointer-events-none'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex gap-1.5">
        {PERIODS.map(p => (
          <Chip key={p.id} active={period === p.id} onClick={() => { onPeriod(p.id); onOffset(0) }}>{p.label}</Chip>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label="Earlier" className={arrow} disabled={offset <= MAX_BACK[period]} onClick={() => onOffset(offset - 1)}>
          <ChevronLeft size={18} />
        </button>
        <div className="min-w-[132px] text-center leading-tight" aria-live="polite">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap" dir="ltr">{dates}</p>
        </div>
        <button type="button" aria-label="Later" className={arrow} disabled={offset >= 0} onClick={() => onOffset(offset + 1)}>
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  )
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={[
        'min-h-[44px] px-3.5 rounded-lg text-xs font-medium border transition-colors',
        active
          ? 'bg-primary-600 border-primary-600 text-white'
          : 'bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700',
      ].join(' ')}
    >
      {children}
    </button>
  )
}

// ─── Leaderboard Table ────────────────────────────────────────────────────────

export function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) return <Crown size={16} className="text-amber-400" />
  if (rank === 2) return <Medal size={16} className="text-zinc-400" />
  if (rank === 3) return <Medal size={16} className="text-amber-600" />
  return <span className="text-xs font-bold text-zinc-400 font-mono w-4 text-center">#{rank}</span>
}

export function LeaderboardTable({ entries, currentUserId, badges, canNudge = false }: {
  entries: LeaderboardEntry[]; currentUserId: string; badges: Map<string, BadgeCounts>; canNudge?: boolean
}) {
  if (entries.length === 0) {
    return <p className="py-8 text-center text-sm text-zinc-400">No data yet.</p>
  }

  return (
    <div className="space-y-2 -mx-4 sm:mx-0">
      {entries.map(entry => {
        const isMe = entry.user_id === currentUserId
        const subtitle = educationSummary(entry)

        return (
          <div
            key={entry.user_id}
            className={[
              'flex items-center gap-2 sm:gap-3 px-2 sm:px-4 py-3 rounded-xl transition-colors',
              isMe
                ? 'bg-primary-50 dark:bg-primary-950 border-2 border-primary-200 dark:border-primary-800'
                : 'hover:bg-zinc-50 dark:hover:bg-zinc-800',
            ].join(' ')}
          >
            {/* Rank */}
            <div className="w-6 flex items-center justify-center shrink-0"><RankBadge rank={entry.rank} /></div>

            {/* Avatar */}
            <StudentAvatar characterId={entry.character_id} name={entry.display_name} size={36} />

            {/* Name + badges */}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5 min-w-0">
                <span className="truncate">{entry.display_name}</span>
                {isMe && <span className="text-xs bg-primary-100 dark:bg-primary-900 text-primary-700 dark:text-primary-300 px-1.5 py-0.5 rounded-full shrink-0">You</span>}
              </p>
              {(entry.streak > 0 || badges.has(entry.user_id)) && (
                <div className="flex flex-wrap items-center gap-1 mt-0.5" dir="ltr">
                  {entry.streak > 0 && (
                    <span
                      className="inline-flex items-center gap-0.5 text-xs font-bold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/60 px-1.5 py-0.5 rounded-full shrink-0"
                      title={`${entry.streak}-day streak`}
                      aria-label={`${entry.streak}-day streak`}
                      dir="ltr"
                    >
                      🔥{entry.streak}
                    </span>
                  )}
                  <BadgeChips badges={badges.get(entry.user_id)} />
                </div>
              )}
              {subtitle && <p className="text-xs text-zinc-400 truncate">{subtitle}</p>}
            </div>

            {/* Time */}
            <span className="text-sm font-semibold font-mono text-zinc-700 dark:text-zinc-300 shrink-0">
              {formatHumanDuration(entry.total_seconds)}
            </span>
            {canNudge && !isMe && <NudgeButton userId={entry.user_id} name={entry.display_name} />}
          </div>
        )
      })}
    </div>
  )
}

export function LeaderboardSkeleton() {
  return (
    <div className="space-y-2">
      {[1, 2, 3, 4, 5].map(i => (
        <div key={i} className="h-14 rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse" />
      ))}
    </div>
  )
}
