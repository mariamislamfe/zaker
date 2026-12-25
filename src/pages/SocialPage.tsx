import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Trophy, Building2, GraduationCap, UserCircle } from 'lucide-react'
import { useStudentRanking, useUniversityRanking } from '../hooks/useSocial'
import type { StudentFilter } from '../hooks/useSocial'
import { useAuth } from '../contexts/AuthContext'
import { Card } from '../components/ui/Card'
import { formatHumanDuration } from '../utils/time'
import { FACULTIES, FACULTY_GROUPS, facultyLabel, getEducation, trackLabel } from '../lib/education'
import { useBadgeBoard } from '../hooks/useGamification'
import { CatTugOfWar } from '../components/social/CatTugOfWar'
import { Chip, LeaderboardSkeleton, LeaderboardTable, PeriodPicker, RankBadge } from '../components/social/Leaderboard'
import type { RankPeriod } from '../lib/periods'

type Tab = 'students' | 'universities'

export function SocialPage() {
  const { user, profile } = useAuth()
  const edu = getEducation(profile)
  const { badges } = useBadgeBoard()

  const [tab, setTab] = useState<Tab>('students')
  const [period, setPeriod] = useState<RankPeriod>('week')
  const [offset, setOffset] = useState(0)
  const [scopeId, setScopeId] = useState('all')
  const [uniFaculty, setUniFaculty] = useState<string | null>(null)

  // Student scopes depend on who is looking: a high-school student sees their track,
  // a university student sees their faculty (all universities) and their own university.
  const scopes = useMemo(() => {
    const list: { id: string; label: string; filter: StudentFilter }[] = [
      { id: 'all', label: 'All students', filter: {} },
    ]
    if (edu.level === 'high_school' && edu.track) {
      list.push({ id: 'track', label: `${trackLabel(edu.track)} students`, filter: { track: edu.track } })
    }
    if (edu.level === 'university') {
      if (edu.faculty) {
        list.push({
          id: 'faculty',
          label: `All ${facultyLabel(edu.faculty)}`,
          filter: { level: 'university', faculty: edu.faculty },
        })
      }
      if (edu.university) {
        list.push({
          id: 'university',
          label: edu.university,
          filter: { level: 'university', university: edu.university },
        })
      }
    }
    return list
  }, [edu.level, edu.track, edu.faculty, edu.university])

  const scope = scopes.find(s => s.id === scopeId) ?? scopes[0]
  const { entries: studentEntries, loading: studentsLoading } = useStudentRanking(scope.filter, period, offset)
  const { entries: uniEntries, loading: unisLoading } = useUniversityRanking(uniFaculty, period, offset)

  const tabs: { id: Tab; label: string }[] = [
    { id: 'students',     label: '🎓 Students' },
    { id: 'universities', label: '🏛️ Universities' },
  ]

  return (
    <div className="space-y-6">
      {/* Females vs males (weekly), at the very top */}
      <CatTugOfWar />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-[200px] flex-1">
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Rank</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            See where you stand among students and universities.
          </p>
        </div>
      </div>

      {/* Character hint */}
      {profile && !profile.character_id && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
          <span aria-hidden>🐱</span>
          <span><Link to="/settings" className="inline-block py-3 underline font-semibold">Pick your cat character</Link> to show it next to your name.</span>
        </div>
      )}

      {/* Nickname hint */}
      {!profile?.nickname && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-950 border border-primary-200 dark:border-primary-800 text-xs text-primary-700 dark:text-primary-300">
          <UserCircle size={14} className="shrink-0" />
          <span>
            Ranks show your username <b>{profile?.username}</b>.{' '}
            <Link to="/settings" className="underline font-semibold">Set a nickname</Link> to show that instead.
          </span>
        </div>
      )}

      {/* Tab switcher + period */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg p-1 w-fit">
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={[
                'px-4 min-h-[40px] rounded-md text-sm font-medium transition-colors',
                tab === t.id
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300',
              ].join(' ')}
            >
              {t.label}
            </button>
          ))}
        </div>
        <PeriodPicker period={period} offset={offset} onPeriod={setPeriod} onOffset={setOffset} />
      </div>

      {/* Students */}
      {tab === 'students' && (
        <Card padding="lg">
          <div className="flex items-center gap-2 mb-4">
            <Trophy size={18} className="text-amber-500" />
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Student Ranking</h2>
          </div>
          <div className="flex flex-wrap gap-1.5 mb-5">
            {scopes.map(s => (
              <Chip key={s.id} active={scope.id === s.id} onClick={() => setScopeId(s.id)}>{s.label}</Chip>
            ))}
          </div>
          {studentsLoading ? (
            <LeaderboardSkeleton />
          ) : (
            <LeaderboardTable entries={studentEntries} currentUserId={user?.id ?? ''} badges={badges} />
          )}
        </Card>
      )}

      {/* Universities */}
      {tab === 'universities' && (
        <Card padding="lg">
          <div className="flex items-center gap-2 mb-4">
            <Building2 size={18} className="text-amber-500" />
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">University Ranking</h2>
          </div>
          <div className="mb-5">
            <select
              value={uniFaculty ?? ''}
              onChange={e => setUniFaculty(e.target.value || null)}
              aria-label="Filter by faculty"
              className="w-full sm:w-auto max-w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            >
              <option value="">All faculties · كل الكليات</option>
              {FACULTY_GROUPS.map(g => (
                <optgroup key={g.id} label={`${g.label} · ${g.ar}`}>
                  {FACULTIES.filter(f => f.group === g.id).map(f => (
                    <option key={f.value} value={f.value}>{f.label} · {f.ar}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          {unisLoading ? (
            <LeaderboardSkeleton />
          ) : uniEntries.length === 0 ? (
            <p className="py-8 text-center text-sm text-zinc-400">No universities yet.</p>
          ) : (
            <div className="space-y-2">
              {uniEntries.map(u => {
                const mine = !!edu.university && u.university.toLowerCase() === edu.university.trim().toLowerCase()
                return (
                  <div
                    key={u.university}
                    className={[
                      'flex items-center gap-2 sm:gap-3 px-2 sm:px-4 py-3 rounded-xl transition-colors',
                      mine
                        ? 'bg-primary-50 dark:bg-primary-950 border-2 border-primary-200 dark:border-primary-800'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800',
                    ].join(' ')}
                  >
                    <div className="w-6 flex items-center justify-center shrink-0"><RankBadge rank={u.rank} /></div>
                    <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900 flex items-center justify-center text-primary-700 dark:text-primary-300 shrink-0">
                      <GraduationCap size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                        <span className="truncate">{u.university}</span>
                        {mine && <span className="text-xs bg-primary-100 dark:bg-primary-900 text-primary-700 dark:text-primary-300 px-1.5 py-0.5 rounded-full shrink-0">Yours</span>}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {u.student_count} student{u.student_count === 1 ? '' : 's'} · avg {formatHumanDuration(u.avg_seconds)}
                      </p>
                    </div>
                    <span className="text-sm font-semibold font-mono text-zinc-700 dark:text-zinc-300 shrink-0">
                      {formatHumanDuration(u.total_seconds)}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
