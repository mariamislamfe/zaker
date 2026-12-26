import React, { useRef, useState } from 'react'
import { Users, Plus, LogIn, Copy, Check, Globe, Lock } from 'lucide-react'
import { useGroups, useGroupLeaderboard } from '../hooks/useSocial'
import { useAuth } from '../contexts/AuthContext'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Input, Textarea } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import type { Group } from '../types'
import { useBadgeBoard } from '../hooks/useGamification'
import type { BadgeCounts } from '../hooks/useGamification'
import { GroupChat } from '../components/social/GroupChat'
import { GroupMembersModal } from '../components/social/GroupMembersModal'
import { GroupPrizeCard } from '../components/social/GroupPrizeCard'
import { useGroupUnread } from '../lib/groupChat'
import { LeaderboardSkeleton, LeaderboardTable, PeriodPicker } from '../components/social/Leaderboard'
import type { RankPeriod } from '../lib/periods'

export function GroupsPage() {
  const { user } = useAuth()
  const { groups, loading, createGroup, joinGroupByCode, leaveGroup } = useGroups()
  const { badges } = useBadgeBoard()
  const unread = useGroupUnread()

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [joinOpen, setJoinOpen] = useState(false)
  const [period, setPeriod] = useState<RankPeriod>('week')
  const [offset, setOffset] = useState(0)
  const boardRef = useRef<HTMLDivElement>(null)

  // The first group opens by itself, so a student with one group never has to pick it.
  const selected = groups.find(g => g.id === selectedId) ?? groups[0] ?? null

  function pick(id: string) {
    setSelectedId(id)
    // On phones and tablets the leaderboard is below the list.
    if (window.innerWidth < 1024) setTimeout(() => boardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-[200px] flex-1">
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Groups</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Compete with your friends and win the weekly prize.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" className="min-h-[44px]" icon={<LogIn size={15} />} onClick={() => setJoinOpen(true)}>
            Join Group
          </Button>
          <Button className="min-h-[44px]" icon={<Plus size={15} />} onClick={() => setCreateOpen(true)}>
            Create Group
          </Button>
        </div>
      </div>

      {loading && groups.length === 0 ? (
        <div className="space-y-3">
          {[1, 2].map(i => <div key={i} className="h-24 rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse" />)}
        </div>
      ) : !selected ? (
        <Card padding="lg">
          <div className="py-10 text-center">
            <Users size={32} className="mx-auto text-zinc-300 mb-3" />
            <p className="text-sm text-zinc-500">You haven't joined any groups yet.</p>
            <p className="mt-1 text-xs text-zinc-400">Create one, or join with a friend's invite code.</p>
          </div>
        </Card>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6 [&>*]:min-w-0">
          {/* Group list */}
          <div className="lg:col-span-1 space-y-3">
            {groups.map(group => (
              <button
                key={group.id}
                onClick={() => pick(group.id)}
                aria-pressed={selected.id === group.id}
                className={[
                  'w-full text-left p-4 rounded-xl border-2 transition-all',
                  selected.id === group.id
                    ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                    : 'border-zinc-200 dark:border-zinc-700 hover:border-zinc-300',
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm truncate">{group.name}</p>
                    {group.description && (
                      <p className="text-xs text-zinc-400 mt-1 line-clamp-2 [overflow-wrap:anywhere]">{group.description}</p>
                    )}
                  </div>
                  <span className="flex shrink-0 items-center gap-2">
                    <UnreadBadge count={unread[group.id]} />
                    {group.is_public ? <Globe size={14} className="text-zinc-400" /> : <Lock size={14} className="text-zinc-400" />}
                  </span>
                </div>
              </button>
            ))}
          </div>

          {/* Group leaderboard */}
          <div ref={boardRef} className="lg:col-span-2 space-y-4 scroll-mt-4">
            <GroupBoard
              key={selected.id}
              group={selected}
              period={period}
              offset={offset}
              onPeriod={setPeriod}
              onOffset={setOffset}
              unread={unread[selected.id] ?? 0}
              badges={badges}
              currentUserId={user?.id ?? ''}
              onLeave={() => { leaveGroup(selected.id); setSelectedId(null) }}
            />
          </div>
        </div>
      )}

      {/* Modals */}
      <CreateGroupModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={async (...args) => { const g = await createGroup(...args); setSelectedId(g.id); return g }}
      />
      <JoinGroupModal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        onJoin={async code => { const g = await joinGroupByCode(code); setSelectedId(g.id); return g }}
      />
    </div>
  )
}

// ─── One group: ranking, prize, chat ────────────────────────────────────────────────────────

type BoardTab = 'rank' | 'prize' | 'chat'

function UnreadBadge({ count = 0 }: { count?: number }) {
  if (count <= 0) return null
  return (
    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white" dir="ltr" aria-label={`${count} unread messages`}>
      {count > 99 ? '99+' : count}
    </span>
  )
}

function GroupBoard({
  group, period, offset, onPeriod, onOffset, unread, currentUserId, onLeave, badges,
}: {
  group: Group; period: RankPeriod; offset: number; onPeriod: (p: RankPeriod) => void; onOffset: (o: number) => void
  unread: number; currentUserId: string; onLeave: () => void; badges: Map<string, BadgeCounts>
}) {
  const [tab, setTab] = useState<BoardTab>('rank')
  const isOwner = group.created_by === currentUserId
  const [version, setVersion] = useState(0)   // reload after someone is removed
  const { entries, loading } = useGroupLeaderboard(group.id, period, offset, version)
  const [copied, setCopied] = useState(false)
  const [membersOpen, setMembersOpen] = useState(false)

  function copyCode() {
    navigator.clipboard?.writeText(group.invite_code).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Card padding="lg">
      {/* Group header */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 [overflow-wrap:anywhere]">{group.name}</h2>
          {group.description && (
            <p className="text-sm text-zinc-500 mt-0.5 [overflow-wrap:anywhere]">{group.description}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" className="min-h-[44px]" icon={<Users size={14} />} onClick={() => setMembersOpen(true)}>
            Members
          </Button>
          <button
            onClick={copyCode}
            aria-label={`Copy invite code ${group.invite_code}`}
            className="flex min-h-[44px] items-center gap-1.5 px-3 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs font-mono font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 transition-colors"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {group.invite_code}
          </button>
          <Button variant="ghost" size="sm" className="min-h-[44px]" onClick={onLeave}>
            Leave
          </Button>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 p-1">
        {([['rank', 'Ranking'], ['prize', 'Prize'], ['chat', 'Chat']] as [BoardTab, string][]).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className={[
              'flex min-h-[44px] items-center justify-center gap-1.5 rounded-md text-sm font-medium',
              tab === id
                ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-sm'
                : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300',
            ].join(' ')}
          >
            {label}
            {id === 'chat' && tab !== 'chat' && <UnreadBadge count={unread} />}
          </button>
        ))}
      </div>

      {tab === 'rank' && (
        <div className="space-y-4">
          <PeriodPicker period={period} offset={offset} onPeriod={onPeriod} onOffset={onOffset} />
          {loading ? (
            <LeaderboardSkeleton />
          ) : (
            <LeaderboardTable entries={entries} currentUserId={currentUserId} badges={badges} canNudge />
          )}
        </div>
      )}
      {tab === 'prize' && <GroupPrizeCard key={version} groupId={group.id} isOwner={isOwner} currentUserId={currentUserId} />}
      {tab === 'chat' && <GroupChat groupId={group.id} isOwner={isOwner} currentUserId={currentUserId} />}
      {membersOpen && (
        <GroupMembersModal
          group={group}
          currentUserId={currentUserId}
          onClose={changed => { setMembersOpen(false); if (changed) setVersion(v => v + 1) }}
        />
      )}
    </Card>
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
