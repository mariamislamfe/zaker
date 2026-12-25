import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, BellRing, Hand, Trophy, Flame, Gift, Users, X } from 'lucide-react'
import { useNotifications } from '../../hooks/useGamification'
import type { AppNotification } from '../../hooks/useGamification'
import { enablePush, getPushState, refreshPushSubscription } from '../../lib/push'
import type { PushState } from '../../lib/push'

const ICONS: Record<AppNotification['kind'], { icon: typeof Bell; cls: string }> = {
  nudge:  { icon: Hand,   cls: 'bg-pink-100 text-pink-600 dark:bg-pink-950 dark:text-pink-300' },
  award:  { icon: Trophy, cls: 'bg-amber-100 text-amber-600 dark:bg-amber-950 dark:text-amber-300' },
  streak: { icon: Flame,  cls: 'bg-orange-100 text-orange-600 dark:bg-orange-950 dark:text-orange-300' },
  prize:  { icon: Gift,   cls: 'bg-violet-100 text-violet-600 dark:bg-violet-950 dark:text-violet-300' },
  team:   { icon: Users,  cls: 'bg-sky-100 text-sky-600 dark:bg-sky-950 dark:text-sky-300' },
}

function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

const PUSH_HELP: Partial<Record<PushState, string>> = {
  'ios-needs-install': 'On iPhone: tap Share → "Add to Home Screen", open Zaker from there, then turn this on.',
  denied: 'Notifications are blocked for this site. Allow them in your browser settings.',
  unsupported: 'This browser cannot show phone notifications.',
}

export function NotificationBell() {
  const { items, unreadCount, markAllRead } = useNotifications()
  const [open, setOpen] = useState(false)
  const [push, setPush] = useState<PushState | null>(null)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushError, setPushError] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    getPushState().then(setPush).catch(() => setPush('unsupported'))
    refreshPushSubscription()
  }, [])

  // Close on outside tap / Escape
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!panelRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  function toggle() {
    const next = !open
    setOpen(next)
    if (next && unreadCount > 0) markAllRead()
  }

  async function turnOnPush() {
    setPushBusy(true); setPushError(null)
    try { setPush(await enablePush()) } catch { setPushError('Could not turn on notifications. Try again.') }
    setPushBusy(false)
  }

  return (
    <div className="relative" ref={panelRef}>
      <button
        onClick={toggle}
        aria-label={unreadCount ? `Notifications, ${unreadCount} new` : 'Notifications'}
        aria-expanded={open}
        className="relative p-2.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center" dir="ltr">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute inset-x-2 sm:inset-x-auto sm:right-0 top-14 sm:top-12 z-50 sm:w-96 max-h-[75vh] flex flex-col rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl">
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 dark:border-zinc-800">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Notifications</p>
            <button onClick={() => setOpen(false)} aria-label="Close" className="p-2 -m-2 rounded-lg text-zinc-400 hover:text-zinc-600"><X size={16} /></button>
          </div>

          {push && push !== 'on' && push !== 'not-configured' && (
            <div className="mx-3 mt-3 rounded-xl bg-primary-50 dark:bg-primary-950 border border-primary-100 dark:border-primary-900 px-3 py-2.5">
              {push === 'off' ? (
                <button
                  onClick={turnOnPush}
                  disabled={pushBusy}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold disabled:opacity-60"
                >
                  <BellRing size={16} /> {pushBusy ? 'Turning on…' : 'Get notifications on this phone'}
                </button>
              ) : (
                <p className="text-xs text-primary-800 dark:text-primary-200">{PUSH_HELP[push]}</p>
              )}
              {pushError && <p className="mt-1 text-xs text-red-500">{pushError}</p>}
            </div>
          )}

          <div className="overflow-y-auto py-2">
            {items.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-zinc-400">No notifications yet.</p>
            ) : items.map(n => {
              const { icon: Icon, cls } = ICONS[n.kind] ?? ICONS.award
              return (
                <button
                  key={n.id}
                  onClick={() => {
                    setOpen(false)
                    // prizes are saved with the Rank link, from when groups were part of that page
                    if (n.kind === 'prize') navigate('/groups')
                    else if (n.link?.startsWith('/')) navigate(n.link)
                  }}
                  className={`w-full text-left flex gap-3 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800 ${n.read_at ? '' : 'bg-primary-50/50 dark:bg-primary-950/30'}`}
                >
                  <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${cls}`}><Icon size={16} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start gap-2">
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 break-words flex-1 min-w-0">{n.title}</span>
                      <span className="text-[11px] text-zinc-400 shrink-0" dir="ltr">{timeAgo(n.created_at)}</span>
                    </span>
                    {n.body && <span className="block text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 break-words" dir="auto">{n.body}</span>}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
