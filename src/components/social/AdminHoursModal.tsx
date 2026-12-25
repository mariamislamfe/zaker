import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Pencil, RotateCcw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Modal } from '../ui/Modal'
import { formatHumanDuration } from '../../utils/time'

// Admin only: correct a student's sessions, e.g. a timer left on overnight.
// The server (admin_edit_hours.sql) checks the admin, keeps the original time for Undo, and
// updates badges and the weekly battle.

interface SessionRow {
  id: string
  subject: string | null
  started_at: string
  ended_at: string | null
  duration_seconds: number
  is_manual: boolean
  original_seconds: number | null
}

const PAGE = 30
const LONG = 6 * 3600   // worth a look: probably a forgotten timer

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (fn: string, args: Record<string, unknown>) => (supabase as any).rpc(fn, args) as Promise<{ data: unknown; error: { code?: string; message: string } | null }>

const cairo = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('en-GB', { ...o, timeZone: 'Africa/Cairo' })
const time = (iso: string) => cairo(iso, { hour: '2-digit', minute: '2-digit' })

function explain(error: { code?: string; message: string }) {
  if (error.code === 'PGRST202') return 'Run admin_edit_hours.sql in Supabase first, then try again.'
  if (/Admins only|Longer than|between 0 and 16|not found/i.test(error.message)) return error.message + '.'
  return 'Could not save. Check your connection and try again.'
}

export function AdminHoursModal({ student, onClose }: {
  student: { id: string; name: string }
  onClose: (changed: boolean) => void
}) {
  const [rows, setRows] = useState<SessionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)   // blocks a double click before the button re-renders as disabled

  const load = useCallback(async (skip: number) => {
    setLoading(true)
    const { data, error } = await rpc('admin_list_sessions', { p_user: student.id, p_skip: skip })
    setLoading(false)
    if (error) { setError(explain(error)); return }
    const list = (data ?? []) as SessionRow[]
    setRows(prev => (skip ? [...prev, ...list] : list))
    setMore(list.length === PAGE)
  }, [student.id])

  useEffect(() => { load(0) }, [load])

  // seconds = the new study time, null = undo
  async function save(row: SessionRow, seconds: number | null) {
    if (saving.current) return
    saving.current = true
    setBusy(true); setError(null)
    const { data, error } = await rpc('admin_set_session_time', { p_session: row.id, p_seconds: seconds })
    saving.current = false
    setBusy(false)
    if (error) { setError(explain(error)); return }
    setRows(prev => prev.map(r => r.id === row.id
      ? { ...r, duration_seconds: Number(data), original_seconds: seconds === null ? null : r.original_seconds ?? r.duration_seconds }
      : r))
    setEditing(null)
    setChanged(true)
  }

  const close = useCallback(() => onClose(changed), [onClose, changed])

  return (
    <Modal open onClose={close} title={`Edit hours · ${student.name}`} maxWidth="lg">
      <div className="max-h-[65vh] overflow-y-auto overscroll-contain -mx-2 px-2 space-y-2">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Newest first, Cairo time. Ranks, streaks and badges follow the corrected time.
        </p>
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        {rows.map(r => (
          <div key={r.id} className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {cairo(r.started_at, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  <span dir="ltr">{time(r.started_at)}{r.ended_at ? ` – ${time(r.ended_at)}` : ''}</span>
                  {r.subject ? ` · ${r.subject}` : ''}{r.is_manual ? ' · added by hand' : ''}
                </p>
              </div>
              <div className="text-right shrink-0" dir="ltr">
                <p className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1">
                  {r.duration_seconds >= LONG && <AlertTriangle size={14} className="text-amber-500" aria-label="Very long session" />}
                  {formatHumanDuration(r.duration_seconds)}
                </p>
                {r.original_seconds !== null && (
                  <p className="font-mono text-xs text-zinc-400 line-through">{formatHumanDuration(r.original_seconds)}</p>
                )}
              </div>
              {r.original_seconds !== null && (
                <button type="button" disabled={busy} onClick={() => save(r, null)} aria-label="Undo the correction" title="Undo the correction"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40">
                  <RotateCcw size={16} />
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => { setError(null); setEditing(editing === r.id ? null : r.id) }}
                aria-label="Edit this session" aria-expanded={editing === r.id} title="Edit this session"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40">
                <Pencil size={16} />
              </button>
            </div>
            {editing === r.id && <EditForm row={r} busy={busy} onSave={s => save(r, s)} />}
          </div>
        ))}
        {!loading && !error && rows.length === 0 && <p className="py-8 text-center text-sm text-zinc-400">No finished sessions.</p>}
        {loading && <div className="h-14 rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse" />}
        {more && !loading && (
          <button type="button" onClick={() => load(rows.length)}
            className="w-full min-h-[44px] rounded-lg border border-zinc-200 dark:border-zinc-700 text-sm font-medium text-zinc-600 dark:text-zinc-300">
            Older sessions
          </button>
        )}
      </div>
    </Modal>
  )
}

function EditForm({ row, busy, onSave }: { row: SessionRow; busy: boolean; onSave: (seconds: number) => void }) {
  const [mode, setMode] = useState<'remove' | 'set'>('remove')
  const [h, setH] = useState('')
  const [m, setM] = useState('')

  const typed = (Number(h) || 0) * 3600 + (Number(m) || 0) * 60
  const result = mode === 'remove' ? row.duration_seconds - typed : typed
  const filled = h !== '' || m !== ''
  const problem = !filled ? null
    : result < 0 ? `This session is only ${formatHumanDuration(row.duration_seconds)}.`
    : result > 57600 ? 'A session can be 16 hours at most.' : null

  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 2)
  const box = 'w-16 min-h-[44px] rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-center font-mono text-zinc-900 dark:text-zinc-100'

  return (
    <form className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-3"
      onSubmit={e => { e.preventDefault(); if (filled && !problem && !busy) onSave(result) }}>
      <div className="flex gap-1.5">
        {([['remove', 'Remove time'], ['set', 'Set exact time']] as const).map(([id, text]) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}
            className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold border ${mode === id
              ? 'bg-primary-600 border-primary-600 text-white'
              : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'}`}>
            {text}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300" dir="ltr">
        <input inputMode="numeric" aria-label="Hours" placeholder="0" value={h} onChange={e => setH(digits(e.target.value))} className={box} autoFocus /> h
        <input inputMode="numeric" aria-label="Minutes" placeholder="0" value={m} onChange={e => setM(digits(e.target.value))} className={box} /> m
        {filled && !problem && (
          <span className="font-mono text-xs">{formatHumanDuration(row.duration_seconds)} → <b>{formatHumanDuration(result)}</b></span>
        )}
      </div>
      {problem && <p className="text-xs text-red-500">{problem}</p>}
      <button type="submit" disabled={!filled || !!problem || busy}
        className="w-full min-h-[44px] rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold disabled:opacity-40">
        {busy ? 'Saving…' : 'Save'}
      </button>
    </form>
  )
}
