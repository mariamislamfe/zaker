import { useState } from 'react'
import { Flame } from 'lucide-react'
import { useMyStreak, errorText, STREAK_DAY_SECONDS } from '../../hooks/useGamification'
import { formatHumanDuration } from '../../utils/time'

// Daily streak: 30 minutes of study a day (Cairo time) keeps it going.
// A broken streak (up to 3 missed days) can be brought back with one SOTD per missed day.
export function StreakCard() {
  const { streak, restore } = useMyStreak()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [restoredTo, setRestoredTo] = useState<number | null>(null)

  if (!streak) return <div className="h-[104px] rounded-2xl bg-zinc-100 dark:bg-zinc-800 animate-pulse" />

  const cost = streak.missedDays.length
  const canRestore = streak.current === 0 && cost > 0 && streak.streakBeforeGap > 0
  const todayLeft = Math.max(0, STREAK_DAY_SECONDS - streak.todaySeconds)
  const progress = Math.min(1, streak.todaySeconds / STREAK_DAY_SECONDS)
  const lit = streak.current > 0

  async function doRestore() {
    setBusy(true); setError(null)
    try {
      await restore()
      setRestoredTo(streak!.streakBeforeGap + cost)
      setConfirming(false)
    } catch (err) {
      setError(errorText(err, 'Could not restore the streak.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label="Study streak"
      className={`rounded-2xl border p-4 ${lit
        ? 'border-orange-200 dark:border-orange-900 bg-gradient-to-br from-orange-50 to-amber-50 dark:from-orange-950/50 dark:to-amber-950/30'
        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900'}`}
    >
      <div className="flex items-center gap-4">
        <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 ${lit ? 'bg-gradient-to-br from-orange-400 to-rose-500 text-white shadow-md' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-400'}`}>
          <Flame size={28} className={lit ? 'drop-shadow' : ''} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 leading-none" dir="ltr">
            {streak.current} <span className="text-sm font-semibold text-zinc-500">day{streak.current === 1 ? '' : 's'} streak</span>
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5">
            {streak.todayDone
              ? 'Today is done ✓ Come back tomorrow to keep it going.'
              : <>Study <b dir="ltr">{formatHumanDuration(todayLeft)}</b> more today to {lit ? 'keep' : 'start'} your streak.</>}
          </p>
          <div className="mt-2 h-1.5 rounded-full bg-zinc-200/70 dark:bg-zinc-700 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-orange-400 to-rose-500 transition-[width] duration-700" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
      </div>

      {restoredTo !== null && (
        <p className="mt-3 text-xs font-semibold text-emerald-600">Streak restored to {restoredTo} days 🔥</p>
      )}

      {canRestore && (
        <div className="mt-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 px-3 py-2.5">
          <p className="text-xs text-zinc-600 dark:text-zinc-300">
            You lost a <b>{streak.streakBeforeGap}-day</b> streak ({cost} missed day{cost === 1 ? '' : 's'}).
            Bring it back for <b>{cost} SOTD</b>. You have <b>{streak.sotdAvailable}</b>.
          </p>
          {streak.sotdAvailable >= cost ? (
            confirming ? (
              <div className="mt-2 flex gap-2">
                <button onClick={() => setConfirming(false)} className="flex-1 min-h-[44px] rounded-lg border border-zinc-300 dark:border-zinc-600 text-sm font-medium text-zinc-600 dark:text-zinc-300">Cancel</button>
                <button onClick={doRestore} disabled={busy} className="flex-1 min-h-[44px] rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold disabled:opacity-60">
                  {busy ? 'Restoring…' : `Spend ${cost} SOTD`}
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirming(true)} className="mt-2 w-full min-h-[44px] rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold">
                Restore streak
              </button>
            )
          ) : (
            <p className="mt-1 text-[11px] text-zinc-400">Win Student of the Day to earn SOTDs.</p>
          )}
          {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
        </div>
      )}
    </section>
  )
}
