import { useCallback, useEffect, useRef, useState } from 'react'
import { UserMinus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { StudentAvatar } from '../../lib/characters'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'

// Everyone in the group sees the list. The group's creator and Zaker's admin can also remove
// members; the server (group_member_removal.sql) decides who that is.

interface Members {
  can_manage: boolean
  members: { id: string; name: string; character_id: string | null; is_creator: boolean }[]
  removed: { id: string; name: string }[]
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (fn: string, args: Record<string, unknown>) => (supabase as any).rpc(fn, args) as Promise<{ data: unknown; error: { code?: string; message: string } | null }>

export function GroupMembersModal({ group, currentUserId, onClose }: {
  group: { id: string; name: string }
  currentUserId: string
  onClose: (changed: boolean) => void
}) {
  const [data, setData] = useState<Members | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const changed = useRef(false)

  const load = useCallback(async () => {
    const { data, error } = await rpc('get_group_members', { p_group: group.id })
    if (error) setError(/Only /.test(error.message) ? error.message : 'Could not load the members. Try again.')
    else setData(data as Members)
  }, [group.id])
  useEffect(() => { load() }, [load])

  async function act(fn: string, userId: string) {
    if (working.current) return
    working.current = true
    setBusy(true); setError(null)
    const { error } = await rpc(fn, { p_group: group.id, p_user: userId })
    if (error) setError(error.message || 'Something went wrong. Try again.')
    else { changed.current = true; setConfirmId(null) }
    await load()
    working.current = false
    setBusy(false)
  }

  return (
    <Modal open onClose={() => onClose(changed.current)} title={data ? `Members (${data.members.length})` : 'Members'} maxWidth="sm">
      <div className="-mx-2 max-h-[60vh] overflow-y-auto px-2">
        <p className="mb-3 truncate text-sm text-zinc-500" dir="auto">{group.name}</p>
        {error && <p role="alert" className="mb-3 text-sm text-red-500">{error}</p>}
        {!data ? (
          !error && <div className="h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
        ) : (
          <>
            <ul className="space-y-1">
              {data.members.map(m => (
                <li key={m.id}>
                  <div className="flex min-h-[48px] items-center gap-3">
                    <StudentAvatar characterId={m.character_id} name={m.name} size={32} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">{m.name}{m.id === currentUserId && ' (you)'}</span>
                    {m.is_creator && <span className="shrink-0 rounded-full bg-primary-100 px-2 py-0.5 text-xs font-medium text-primary-700 dark:bg-primary-900 dark:text-primary-300">Creator</span>}
                    {data.can_manage && !m.is_creator && m.id !== currentUserId && (
                      <button
                        onClick={() => setConfirmId(id => (id === m.id ? null : m.id))}
                        aria-label={`Remove ${m.name}`}
                        aria-expanded={confirmId === m.id}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950"
                      >
                        <UserMinus size={17} />
                      </button>
                    )}
                  </div>
                  {confirmId === m.id && (
                    <div className="mb-2 rounded-xl bg-red-50 p-3 dark:bg-red-950/40">
                      <p className="text-xs text-zinc-600 dark:text-zinc-300">
                        They leave the ranking, chat and this week’s prize, and the invite code stops working for them.
                      </p>
                      <div className="mt-2 flex gap-2">
                        <Button size="sm" variant="secondary" className="min-h-[44px] flex-1" onClick={() => setConfirmId(null)}>Cancel</Button>
                        <Button size="sm" variant="danger" className="min-h-[44px] flex-1" loading={busy} onClick={() => act('remove_group_member', m.id)}>Remove</Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {data.removed.length > 0 && (
              <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Removed</p>
                <p className="mb-1 text-xs text-zinc-500">“Allow back” lets them join again with the invite code.</p>
                {data.removed.map(r => (
                  <div key={r.id} className="flex min-h-[48px] items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-sm text-zinc-500">{r.name}</span>
                    <Button size="sm" variant="secondary" className="min-h-[44px] shrink-0" disabled={busy} onClick={() => act('allow_group_member', r.id)}>Allow back</Button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
