import { useEffect, useSyncExternalStore } from 'react'
import { supabase } from './supabase'

// Unread chat counts for every group the student is in. One live connection (opened by the
// layout) feeds the menu badge, the group list and the open chat.

// The new functions are not in the generated database types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (fn: string, args?: Record<string, unknown>) => (supabase.rpc as any)(fn, args) as PromiseLike<{ data: unknown; error: { message: string } | null }>

let unread: Record<string, number> = {}
const subscribers = new Set<() => void>()
const messageListeners = new Set<(groupId: string | null) => void>()

function setUnread(next: Record<string, number>) {
  unread = next
  subscribers.forEach(fn => fn())
}

async function refreshUnread() {
  const { data, error } = await rpc('get_group_unread')
  if (error || !Array.isArray(data)) return
  setUnread(Object.fromEntries((data as { group_id: string; unread: number }[]).map(r => [r.group_id, Number(r.unread)])))
}

export async function markGroupRead(groupId: string) {
  if (unread[groupId]) setUnread({ ...unread, [groupId]: 0 })
  await rpc('mark_group_read', { p_group: groupId })
}

/** Called when a message in any of my groups is added or deleted (null = check again). */
export function onGroupMessage(fn: (groupId: string | null) => void) {
  messageListeners.add(fn)
  return () => { messageListeners.delete(fn) }
}

export function useGroupUnread() {
  return useSyncExternalStore(fn => { subscribers.add(fn); return () => { subscribers.delete(fn) } }, () => unread)
}

export function useGroupChatConnection(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const changed = (groupId: string | null) => {
      messageListeners.forEach(fn => fn(groupId))
      clearTimeout(timer)
      timer = setTimeout(refreshUnread, 1000)
    }
    const wake = () => { if (document.visibilityState === 'visible') changed(null) }

    refreshUnread()
    // the database only sends messages from groups this student is in
    const channel = supabase
      .channel(`group-chat-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_messages' }, payload => {
        changed((payload.new as { group_id?: string } | null)?.group_id ?? null)
      })
      .subscribe()
    // in case live updates drop
    const poll = setInterval(wake, 60_000)
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      clearTimeout(timer)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      supabase.removeChannel(channel)
      setUnread({})
    }
  }, [userId])
}
