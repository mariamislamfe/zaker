import { useEffect, useState } from 'react'
import { BellRing } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { formatCountdown, useNow, useWeeklyBattle, type BattleWeek } from '../../hooks/useGamification'
import { formatHumanDuration } from '../../utils/time'

import femalesCat from '../../assets/cats/females.webp'
import malesCat from '../../assets/cats/males.webp'

// Males vs females: two meme cats (cut out of real photos) push against each other.
// The battle runs every week, Saturday to Friday (Cairo). The team with more study time this week
// pushes the other one back; each finished week is recorded and the wins show as ×N.

const CAT_H = 132   // px, height of each cat photo
const WALL_HALF = 9  // px, width of each colour of the wall
const WALL_H = 120   // px

// Brick rows: mortar lines every 12px, with offset joints on alternate rows.
function brick(face: string, mortar: string) {
  return [
    `repeating-linear-gradient(to bottom, transparent 0 10px, ${mortar} 10px 12px)`,
    `linear-gradient(${face}, ${face})`,
  ].join(', ')
}

export function CatTugOfWar() {
  const { profile, updateProfile } = useAuth()
  const { battle, history } = useWeeklyBattle()
  const now = useNow()
  const [showHistory, setShowHistory] = useState(false)
  const [shown, setShown] = useState(50)
  const [savingTeam, setSavingTeam] = useState(false)
  const [teamError, setTeamError] = useState<string | null>(null)

  const girls = battle?.girlsSeconds ?? 0
  const boys = battle?.boysSeconds ?? 0
  const total = girls + boys
  const girlsShare = total > 0 ? girls / total : 0.5
  // Where the two cats meet: 50% when tied, up to 70% / 30% when one team dominates.
  const target = 50 + Math.max(-1, Math.min(1, (girlsShare - 0.5) * 2.5)) * 20

  // Start in the middle, then slide to the real score so the push is visible.
  useEffect(() => {
    const t = setTimeout(() => setShown(target), 250)
    return () => clearTimeout(t)
  }, [target])

  const diff = Math.abs(girls - boys)
  const tied = total === 0 || diff < 60
  const girlsWin = !tied && girls > boys
  const boysWin = !tied && boys > girls
  const girlsPct = Math.round(girlsShare * 100)

  async function pickTeam(gender: 'female' | 'male') {
    setSavingTeam(true); setTeamError(null)
    try { await updateProfile({ gender }) } catch { setTeamError('Could not save. Try again.') }
    setSavingTeam(false)
  }

  return (
    <section
      aria-label="Males versus females"
      className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
    >
      {/* Title + countdown */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
        <span className="uppercase tracking-wider">Weekly battle</span>
        {battle && (
          <span dir="ltr">Ends in <span className="font-mono text-zinc-700 dark:text-zinc-200">{formatCountdown(new Date(battle.endsAt).getTime() - now)}</span></span>
        )}
      </div>

      {/* Scores */}
      <div className="flex items-start justify-between gap-3 px-4 pt-2">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-pink-500 flex items-center gap-1.5">
            Females <WinTally wins={battle?.girlsWins ?? 0} cls="bg-pink-500" />
          </p>
          <p className="text-lg font-extrabold text-pink-600 dark:text-pink-400 font-mono" dir="ltr">{formatHumanDuration(girls)}</p>
          <p className="text-[11px] text-zinc-400">{battle?.girlsCount ?? 0} studying</p>
        </div>
        <p className="pt-1 text-center text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 leading-tight">
          {total === 0
            ? <>No study yet<br />this week</>
            : tied
            ? <>Neck and neck<br />this week</>
            : <>{girls > boys ? 'Females' : 'Males'} lead by<br /><span dir="ltr">{formatHumanDuration(diff)}</span></>}
        </p>
        <div className="min-w-0 text-right">
          <p className="text-xs font-bold uppercase tracking-wider text-sky-500 flex items-center justify-end gap-1.5">
            <WinTally wins={battle?.boysWins ?? 0} cls="bg-sky-500" /> Males
          </p>
          <p className="text-lg font-extrabold text-sky-600 dark:text-sky-400 font-mono" dir="ltr">{formatHumanDuration(boys)}</p>
          <p className="text-[11px] text-zinc-400">{battle?.boysCount ?? 0} studying</p>
        </div>
      </div>

      {/* Arena: each photo is pinned to the meeting point; the winner stands taller, the loser leans back */}
      <div className="relative h-[146px] mt-1 overflow-hidden bg-gradient-to-r from-pink-50 via-white to-sky-50 dark:from-pink-950/40 dark:via-zinc-900 dark:to-sky-950/40">
        <div className="absolute inset-y-3 left-1/2 border-l-2 border-dashed border-zinc-300 dark:border-zinc-700" aria-hidden />
        <div
          className="absolute bottom-0 transition-[left] duration-[1200ms] ease-out motion-reduce:transition-none"
          style={{ left: `${shown}%`, transform: `translateX(calc(-100% - ${WALL_HALF - 3}px))` }}
        >
          <div className="cat-push">
            <img
              src={femalesCat}
              alt="Females cat"
              width={109}
              height={CAT_H}
              style={{ height: CAT_H, width: 'auto' }}
              className={`block origin-bottom-right drop-shadow-md transition-transform duration-700 ${girlsWin ? 'scale-105' : boysWin ? 'scale-90 -rotate-6' : ''}`}
            />
          </div>
        </div>
        <div
          className="absolute bottom-0 transition-[left] duration-[1200ms] ease-out motion-reduce:transition-none"
          style={{ left: `${shown}%`, transform: `translateX(${WALL_HALF - 3}px)` }}
        >
          <div className="cat-push">
            <img
              src={malesCat}
              alt="Males cat"
              width={110}
              height={CAT_H}
              style={{ height: CAT_H, width: 'auto' }}
              className={`block origin-bottom-left drop-shadow-md transition-transform duration-700 ${boysWin ? 'scale-105' : girlsWin ? 'scale-90 rotate-6' : ''}`}
            />
          </div>
        </div>
        {/* The wall they push on: pink half on the females' side, baby-blue half on the males' side */}
        <div
          className="absolute bottom-0 z-10 flex transition-[left] duration-[1200ms] ease-out motion-reduce:transition-none"
          style={{ left: `${shown}%`, transform: 'translateX(-50%)', height: WALL_H }}
          aria-hidden
        >
          <div className="rounded-tl-md shadow-[inset_-2px_0_0_rgba(0,0,0,0.08)]" style={{ width: WALL_HALF, background: brick('#f9a8d4', '#f472b6') }} />
          <div className="rounded-tr-md" style={{ width: WALL_HALF, background: brick('#a5d8ff', '#74c0fc') }} />
        </div>
      </div>

      {/* Share bar */}
      <div className="px-4 pb-4 pt-2">
        <div className="flex h-2 rounded-full overflow-hidden bg-zinc-100 dark:bg-zinc-800" role="img" aria-label={`Females ${girlsPct}%, males ${100 - girlsPct}%`}>
          <div className="bg-pink-400 transition-[width] duration-700" style={{ width: `${total ? girlsPct : 50}%` }} />
          <div className="bg-sky-400 flex-1" />
        </div>
        <div className="flex justify-between mt-1 text-[11px] font-semibold" dir="ltr">
          <span className="text-pink-500">{total ? girlsPct : 50}%</span>
          <span className="text-sky-500">{total ? 100 - girlsPct : 50}%</span>
        </div>

        {history.length > 0 && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setShowHistory(v => !v)}
              aria-expanded={showHistory}
              className="min-h-[44px] w-full text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              {showHistory ? 'Hide past weeks' : `Past weeks (${history.length})`}
            </button>
            {showHistory && <BattleHistory weeks={history} />}
          </div>
        )}

        {profile && !profile.gender && (
          <div
            role="status"
            className="mt-3 rounded-xl p-[2px] bg-gradient-to-r from-pink-400 to-sky-400 shadow-sm"
          >
            <div className="rounded-[10px] bg-white dark:bg-zinc-900 px-3 py-3">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-pink-100 to-sky-100 dark:from-pink-950 dark:to-sky-950">
                  <BellRing size={16} className="text-zinc-700 dark:text-zinc-200" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Pick your team</p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Are you on the Females or the Males team? Your study time counts for your team in this weekly battle.
                  </p>
                </div>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  disabled={savingTeam}
                  onClick={() => pickTeam('female')}
                  className="min-h-[44px] rounded-lg bg-pink-500 hover:bg-pink-600 text-white text-sm font-semibold disabled:opacity-60"
                >
                  Female
                </button>
                <button
                  disabled={savingTeam}
                  onClick={() => pickTeam('male')}
                  className="min-h-[44px] rounded-lg bg-sky-500 hover:bg-sky-600 text-white text-sm font-semibold disabled:opacity-60"
                >
                  Male
                </button>
              </div>
              {teamError && <p className="mt-2 text-xs text-red-500">{teamError}</p>}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function WinTally({ wins, cls }: { wins: number; cls: string }) {
  if (wins <= 0) return null
  return (
    <span className={`px-1.5 py-px rounded-md text-[10px] font-extrabold text-white normal-case tracking-normal whitespace-nowrap ${cls}`} dir="ltr" title={`Won ${wins} week${wins === 1 ? '' : 's'}`}>
      🏆×{wins}
    </span>
  )
}

function weekLabel(start: string) {
  const d = new Date(start + 'T00:00:00')
  const e = new Date(d); e.setDate(e.getDate() + 6)
  const f = (x: Date) => x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `${f(d)} – ${f(e)}`
}

function BattleHistory({ weeks }: { weeks: BattleWeek[] }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-zinc-400 text-left">
          <th className="font-medium py-1.5">Week</th>
          <th className="font-medium py-1.5">Winner</th>
          <th className="font-medium py-1.5 text-right text-pink-500">Females</th>
          <th className="font-medium py-1.5 text-right text-sky-500">Males</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {weeks.map(w => (
          <tr key={w.weekStart}>
            <td className="py-1.5 text-zinc-500 dark:text-zinc-400 whitespace-nowrap" dir="ltr">{weekLabel(w.weekStart)}</td>
            <td className="py-1.5 font-semibold">
              {w.winner === 'female' ? <span className="text-pink-500">Females</span>
                : w.winner === 'male' ? <span className="text-sky-500">Males</span>
                : <span className="text-zinc-400">Tie</span>}
            </td>
            <td className="py-1.5 text-right font-mono" dir="ltr">{formatHumanDuration(w.femaleSeconds)}</td>
            <td className="py-1.5 text-right font-mono" dir="ltr">{formatHumanDuration(w.maleSeconds)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
