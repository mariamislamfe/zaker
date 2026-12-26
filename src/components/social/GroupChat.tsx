import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Send, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { StudentAvatar } from '../../lib/characters'
import { errorText } from '../../hooks/useGamification'
import { markGroupRead, onGroupMessage } from '../../lib/groupChat'

const PAGE = 50
const MAX = 1000

interface Message {
  id: string
  user_id: string
  body: string
  created_at: string
  deleted_at: string | null
  author: { nickname: string | null; username: string; character_id: string | null } | null
}

const nameOf = (m: Message) => m.author?.nickname?.trim() || m.author?.username || 'Someone'
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const dayOf = (iso: string) => {
  const d = new Date(iso), today = new Date(), yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function GroupChat({ groupId, isOwner, currentUserId }: { groupId: string; isOwner: boolean; currentUserId: string }) {
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const [hasMore, setHasMore] = useState(false)
  const [off, setOff] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const busy = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)           // stay at the newest message unless the student scrolled up
  const beforeHeight = useRef<number | null>(null)

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('group_messages' as never)
      .select('id, user_id, body, created_at, deleted_at, author:profiles!group_messages_user_id_fkey(nickname, username, character_id)')
      .eq('group_id', groupId)
      .order('created_at', { ascending: false })
      .limit(limit + 1)
    if (err) {
      // keep what is on screen if only the connection failed
      setMessages(prev => { if (!prev) setOff(true); return prev })
      return
    }
    const rows = (data ?? []) as unknown as Message[]
    setOff(false)
    setHasMore(rows.length > limit)
    setMessages(rows.slice(0, limit).reverse())
    if (document.visibilityState === 'visible') markGroupRead(groupId)
  }, [groupId, limit])

  useEffect(() => { load() }, [load])
  useEffect(() => onGroupMessage(id => { if (id === null || id === groupId) load() }), [groupId, load])

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    if (beforeHeight.current !== null) {
      el.scrollTop += el.scrollHeight - beforeHeight.current
      beforeHeight.current = null
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages])

  async function send() {
    const body = text.trim()
    if (!body || busy.current) return
    busy.current = true
    setSending(true); setError(null)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: err } = await (supabase.rpc as any)('send_group_message', { p_group: groupId, p_body: body })
    if (err) setError(errorText(err, 'Could not send. Try again.'))
    else { setText(''); stick.current = true; await load() }
    busy.current = false
    setSending(false)
  }

  async function remove(id: string) {
    setConfirmId(null); setError(null)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: err } = await (supabase.rpc as any)('delete_group_message', { p_message: id })
    if (err) setError(errorText(err, 'Could not delete it. Try again.'))
    else load()
  }

  if (off) {
    return (
      <div className="py-12 text-center text-sm text-zinc-500">
        <p>The chat could not load.</p>
        <button onClick={load} className="mt-2 min-h-[44px] px-4 font-semibold text-primary-600 underline">Try again</button>
      </div>
    )
  }

  return (
    <div>
      <div
        ref={listRef}
        onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}
        role="log"
        aria-label="Group chat"
        className="h-[52vh] min-h-[260px] overflow-y-auto overscroll-contain rounded-xl bg-zinc-50 dark:bg-zinc-950/50 px-3 py-3"
      >
        {!messages ? (
          <p className="py-10 text-center text-sm text-zinc-400">Loading…</p>
        ) : messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-400">No messages yet. Say hi 👋</p>
        ) : (
          <>
            {hasMore && (
              <button
                onClick={() => { beforeHeight.current = listRef.current?.scrollHeight ?? null; setLimit(l => l + PAGE) }}
                className="mx-auto mb-2 block min-h-[44px] px-4 text-xs font-semibold text-primary-600 dark:text-primary-400"
              >
                Show earlier messages
              </button>
            )}
            {messages.map((m, i) => {
              const prev = messages[i - 1]
              const mine = m.user_id === currentUserId
              const newDay = !prev || dayOf(prev.created_at) !== dayOf(m.created_at)
              const first = newDay || prev.user_id !== m.user_id
              const canDelete = !m.deleted_at && (mine || isOwner)
              return (
                <div key={m.id}>
                  {newDay && <p className="my-3 text-center text-[11px] font-medium text-zinc-400">{dayOf(m.created_at)}</p>}
                  <div className={`flex items-end gap-2 ${mine ? 'justify-end' : ''} ${first ? 'mt-3' : 'mt-1'}`}>
                    {!mine && <div className="w-8 shrink-0 self-start">{first && <StudentAvatar characterId={m.author?.character_id ?? null} name={nameOf(m)} size={32} />}</div>}
                    <div className="min-w-0 max-w-[80%]">
                      {!mine && first && <p className="mb-0.5 truncate text-xs font-semibold text-zinc-500 dark:text-zinc-400">{nameOf(m)}</p>}
                      <button
                        type="button"
                        disabled={!canDelete}
                        onClick={() => setConfirmId(id => (id === m.id ? null : m.id))}
                        title={canDelete ? 'Tap for options' : undefined}
                        className={[
                          'block w-fit max-w-full rounded-2xl px-3 py-2 text-start text-sm disabled:cursor-default',
                          mine ? 'ms-auto bg-primary-600 text-white' : 'bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700',
                        ].join(' ')}
                      >
                        {m.deleted_at
                          ? <span className="italic opacity-70">Message deleted</span>
                          : <span dir="auto" className="block whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</span>}
                        <span className={`mt-0.5 block text-[10px] ${mine ? 'text-white/70' : 'text-zinc-400'}`} dir="ltr">{timeOf(m.created_at)}</span>
                      </button>
                      {confirmId === m.id && canDelete && (
                        <button onClick={() => remove(m.id)} className={`flex min-h-[44px] items-center gap-1 px-2 text-xs font-semibold text-red-500 ${mine ? 'ms-auto' : ''}`}>
                          <Trash2 size={13} /> Delete for everyone
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>

      {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
      <form onSubmit={e => { e.preventDefault(); send() }} className="mt-3 flex items-end gap-2">
        <textarea
          value={text}
          onChange={e => setText(e.target.value.slice(0, MAX))}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
          rows={1}
          dir="auto"
          placeholder="Message your group"
          aria-label="Message your group"
          className="min-h-[44px] max-h-32 min-w-0 flex-1 resize-none rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-primary-500 [field-sizing:content]"
        />
        <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50">
          <Send size={18} />
        </button>
      </form>
      {text.length > MAX - 100 && <p className="mt-1 text-right text-[11px] text-zinc-400" dir="ltr">{text.length}/{MAX}</p>}
    </div>
  )
}
