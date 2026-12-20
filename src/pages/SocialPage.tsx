import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Users, Plus, LogIn, Trophy, Crown, Medal, Copy, Check, Globe, Lock, Building2, GraduationCap, UserCircle,
  ChevronLeft, ChevronRight,
} from 'lucide-react'
import { useGroups, useGroupLeaderboard, useStudentRanking, useUniversityRanking } from '../hooks/useSocial'
import type { StudentFilter } from '../hooks/useSocial'
import { useAuth } from '../contexts/AuthContext'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Input, Textarea } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { formatHumanDuration } from '../utils/time'
import { FACULTIES, FACULTY_GROUPS, educationSummary, facultyLabel, getEducation, trackLabel } from '../lib/education'
import type { Group, LeaderboardEntry } from '../types'
import { useBadgeBoard } from '../hooks/useGamification'
import type { BadgeCounts } from '../hooks/useGamification'
import { BadgeChips } from '../components/social/BadgeChips'
import { CatTugOfWar } from '../components/social/CatTugOfWar'
import { NudgeButton } from '../components/social/NudgeButton'
import { GroupPrizeCard } from '../components/social/GroupPrizeCard'
import { StudentAvatar } from '../lib/characters'
import { MAX_BACK, periodLabel, type RankPeriod } from '../lib/periods'

type Tab = 'students' | 'universities' | 'groups'

const PERIODS: { id: RankPeriod; label: string }[] = [
  { id: 'day',   label: 'Day' },
  { id: 'week',  label: 'Week' },
  { id: 'month', label: 'Month' },
]

// Day / Week / Month chips, then ‹ period › to move to earlier weeks or months.
function PeriodPicker({ period, offset, onPeriod, onOffset }: {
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

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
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

export function SocialPage() {
  const { user, profile } = useAuth()
  const { groups, loading: groupsLoading, createGroup, joinGroupByCode, leaveGroup } = useGroups()
  const edu = getEducation(profile)
  const { badges } = useBadgeBoard()

  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [joinOpen, setJoinOpen] = useState(false)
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
    { id: 'groups',       label: '👥 My Groups' },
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
            See where you stand among students, universities and your groups.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button variant="secondary" className="min-h-[44px]" icon={<LogIn size={15} />} onClick={() => setJoinOpen(true)}>
            Join Group
          </Button>
          <Button className="min-h-[44px]" icon={<Plus size={15} />} onClick={() => setCreateOpen(true)}>
            Create Group
          </Button>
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
                      'flex items-center gap-3 px-4 py-3 rounded-xl transition-colors',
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

      {/* Groups */}
      {tab === 'groups' && (
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Group list */}
          <div className="lg:col-span-1 space-y-3">
            {groupsLoading ? (
              [1, 2].map(i => (
                <div key={i} className="h-24 rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse" />
              ))
            ) : groups.length === 0 ? (
              <Card padding="lg">
                <div className="py-8 text-center">
                  <Users size={32} className="mx-auto text-zinc-300 mb-3" />
                  <p className="text-sm text-zinc-500">You haven't joined any groups yet.</p>
                  <Button className="mt-4" size="sm" onClick={() => setCreateOpen(true)}>
                    Create one
                  </Button>
                </div>
              </Card>
            ) : (
              groups.map(group => (
                <button
                  key={group.id}
                  onClick={() => setSelectedGroup(group)}
                  className={[
                    'w-full text-left p-4 rounded-xl border-2 transition-all',
                    selectedGroup?.id === group.id
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                      : 'border-zinc-200 dark:border-zinc-700 hover:border-zinc-300',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm">{group.name}</p>
                      {group.description && (
                        <p className="text-xs text-zinc-400 mt-1 line-clamp-2">{group.description}</p>
                      )}
                    </div>
                    {group.is_public ? (
                      <Globe size={14} className="text-zinc-400 shrink-0" />
                    ) : (
                      <Lock size={14} className="text-zinc-400 shrink-0" />
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Group leaderboard */}
          <div className="lg:col-span-2">
            {selectedGroup ? (
              <GroupLeaderboard
                group={selectedGroup}
                period={period}
                offset={offset}
                badges={badges}
                currentUserId={user?.id ?? ''}
                onLeave={() => { leaveGroup(selectedGroup.id); setSelectedGroup(null) }}
              />
            ) : (
              <Card padding="lg">
                <div className="py-16 text-center text-zinc-400">
                  <Users size={36} className="mx-auto mb-3 opacity-30" />
                  <p className="text-sm">Select a group to view its leaderboard.</p>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      <CreateGroupModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={createGroup}
      />
      <JoinGroupModal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        onJoin={joinGroupByCode}
      />
    </div>
  )
}

// ─── Group Leaderboard ────────────────────────────────────────────────────────

function GroupLeaderboard({
  group, period, offset, currentUserId, onLeave, badges,
}: {
  group: Group; period: RankPeriod; offset: number; currentUserId: string; onLeave: () => void; badges: Map<string, BadgeCounts>
}) {
  const { entries, loading } = useGroupLeaderboard(group.id, period, offset)
  const [copied, setCopied] = useState(false)

  function copyCode() {
    navigator.clipboard?.writeText(group.invite_code).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Card padding="lg">
      {/* Group header */}
      <div className="flex items-start justify-between mb-5">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{group.name}</h2>
          {group.description && (
            <p className="text-sm text-zinc-500 mt-0.5">{group.description}</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            onClick={copyCode}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs font-mono font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 transition-colors"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {group.invite_code}
          </button>
          <Button variant="ghost" size="sm" onClick={onLeave}>
            Leave
          </Button>
        </div>
      </div>

      <GroupPrizeCard groupId={group.id} isOwner={group.created_by === currentUserId} currentUserId={currentUserId} />

      {loading ? (
        <LeaderboardSkeleton />
      ) : (
        <LeaderboardTable entries={entries} currentUserId={currentUserId} badges={badges} canNudge />
      )}
    </Card>
  )
}

// ─── Leaderboard Table ────────────────────────────────────────────────────────

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) return <Crown size={16} className="text-amber-400" />
  if (rank === 2) return <Medal size={16} className="text-zinc-400" />
  if (rank === 3) return <Medal size={16} className="text-amber-600" />
  return <span className="text-xs font-bold text-zinc-400 font-mono w-4 text-center">#{rank}</span>
}

function LeaderboardTable({ entries, currentUserId, badges, canNudge = false }: {
  entries: LeaderboardEntry[]; currentUserId: string; badges: Map<string, BadgeCounts>; canNudge?: boolean
}) {
  if (entries.length === 0) {
    return <p className="py-8 text-center text-sm text-zinc-400">No data yet.</p>
  }

  return (
    <div className="space-y-2">
      {entries.map(entry => {
        const isMe = entry.user_id === currentUserId
        const subtitle = educationSummary(entry)

        return (
          <div
            key={entry.user_id}
            className={[
              'flex items-center gap-3 px-4 py-3 rounded-xl transition-colors',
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

function LeaderboardSkeleton() {
  return (
    <div className="space-y-2">
      {[1, 2, 3, 4, 5].map(i => (
        <div key={i} className="h-14 rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse" />
      ))}
    </div>
  )
}

// ─── Create Group Modal ───────────────────────────────────────────────────────

function CreateGroupModal({ open, onClose, onCreate }: {
  open: boolean
  onClose: () => void
  onCreate: (name: string, description: string, isPublic: boolean) => Promise<Group>
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [isPublic, setIsPublic] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) { setError('Group name is required.'); return }
    setSaving(true)
    setError(null)
    try {
      await onCreate(name.trim(), description.trim(), isPublic)
      setName(''); setDescription(''); setIsPublic(false)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Create Study Group" maxWidth="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Group Name"
          placeholder="e.g. CS Study Buddies"
          value={name}
          onChange={e => setName(e.target.value)}
          error={error ?? undefined}
        />
        <Textarea
          label="Description (optional)"
          placeholder="What's this group about?"
          value={description}
          onChange={e => setDescription(e.target.value)}
          rows={3}
        />
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={isPublic}
            onChange={e => setIsPublic(e.target.checked)}
            className="w-4 h-4 rounded text-primary-600"
          />
          <div>
            <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Public group
            </span>
            <p className="text-xs text-zinc-400">Anyone can find and view this group's leaderboard.</p>
          </div>
        </label>
        <div className="flex gap-3 pt-2">
          <Button variant="secondary" type="button" onClick={onClose} className="flex-1">Cancel</Button>
          <Button type="submit" loading={saving} className="flex-1">Create Group</Button>
        </div>
      </form>
    </Modal>
  )
}

// ─── Join Group Modal ─────────────────────────────────────────────────────────

function JoinGroupModal({ open, onClose, onJoin }: {
  open: boolean
  onClose: () => void
  onJoin: (code: string) => Promise<Group>
}) {
  const [code, setCode] = useState('')
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!code.trim()) return
    setJoining(true)
    setError(null)
    try {
      await onJoin(code.trim())
      setCode('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join group.')
    } finally {
      setJoining(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Join a Group" maxWidth="sm">
      <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-4">
        Enter the 8-character invite code shared by your friend.
      </p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Invite Code"
          placeholder="e.g. AB12CD34"
          value={code}
          onChange={e => setCode(e.target.value.toUpperCase())}
          error={error ?? undefined}
          className="font-mono tracking-widest text-center text-lg"
        />
        <div className="flex gap-3">
          <Button variant="secondary" type="button" onClick={onClose} className="flex-1">Cancel</Button>
          <Button type="submit" loading={joining} className="flex-1">Join Group</Button>
        </div>
      </form>
    </Modal>
  )
}
