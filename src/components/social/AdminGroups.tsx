import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Card } from '../ui/Card'
import { GroupMembersModal } from './GroupMembersModal'

// Admin only (checked on the server): every group, to open its members and remove someone.
// The chat is not shown here: only a group's members can read it.

interface GroupRow { id: string; name: string; creator: string | null; member_count: number }

export function AdminGroups({ currentUserId }: { currentUserId: string }) {
  const [groups, setGroups] = useState<GroupRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<GroupRow | null>(null)

  const load = useCallback(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc('admin_list_groups')
    if (error) setError(error.code === 'PGRST202' ? 'Run group_member_removal.sql in Supabase to manage groups.' : 'Could not load the groups.')
    else { setError(null); setGroups((data ?? []) as GroupRow[]) }
  }, [])
  useEffect(() => { load() }, [load])

  const q = search.trim().toLowerCase()
  const shown = (groups ?? []).filter(g => !q || `${g.name} ${g.creator ?? ''}`.toLowerCase().includes(q))

  return (
    <Card padding="lg">
      <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 uppercase tracking-wide mb-4">
        Groups{groups ? ` (${groups.length})` : ''}
      </h2>
      {error ? <p className="text-sm text-red-500">{error}</p> : !groups ? (
        <div className="h-20 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : (
        <>
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Find a group"
            aria-label="Find a group"
            className="w-full min-h-[44px] mb-3 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm text-zinc-900 dark:text-zinc-100"
          />
          {shown.length === 0 && <p className="py-4 text-center text-sm text-zinc-400">No groups found.</p>}
          <div className="max-h-96 overflow-y-auto">
            {shown.map(g => (
              <button key={g.id} onClick={() => setOpen(g)} className="flex min-h-[52px] w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">{g.name}</span>
                  <span className="block truncate text-xs text-zinc-400">by {g.creator ?? 'someone who left Zaker'}</span>
                </span>
                <span className="shrink-0 text-xs font-medium text-zinc-500">{g.member_count} member{g.member_count === 1 ? '' : 's'}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {open && <GroupMembersModal group={open} currentUserId={currentUserId} onClose={changed => { setOpen(null); if (changed) load() }} />}
    </Card>
  )
}
