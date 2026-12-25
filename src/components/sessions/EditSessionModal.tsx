import { useRef, useState } from 'react'
import { X, Check } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useSubjects } from '../../hooks/useSubjects'
import { formatHumanDuration } from '../../utils/time'

interface Props {
  sessionId: string
  currentDurationSeconds: number
  subjectId: string
  onClose: () => void
  onSaved: (saved: { durationSeconds: number; subjectId: string }) => void
}

const MAX_SECONDS = 16 * 3600   // same limit as the database

export function EditSessionModal({
  sessionId, currentDurationSeconds, subjectId: currentSubjectId, onClose, onSaved,
}: Props) {
  const [hours,   setHours]   = useState(Math.floor(currentDurationSeconds / 3600))
  const [minutes, setMinutes] = useState(Math.floor((currentDurationSeconds % 3600) / 60))
  const [subjectId, setSubjectId] = useState(currentSubjectId)
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const busy = useRef(false)   // blocks a double click
  const { subjects } = useSubjects()
  const color = subjects.find(s => s.id === subjectId)?.color ?? '#6366f1'

  // keep the leftover seconds when only the subject changes
  const sameTime = hours * 3600 + minutes * 60 === Math.floor(currentDurationSeconds / 60) * 60
  const newDuration = sameTime ? currentDurationSeconds : hours * 3600 + minutes * 60
  const unchanged = sameTime && subjectId === currentSubjectId
  const tooLong = newDuration > MAX_SECONDS

  async function handleSave() {
    if (newDuration <= 0 || unchanged || tooLong || busy.current) return
    busy.current = true
    setSaving(true); setError(null)
    const { data, error: err } = await supabase.from('sessions')
      .update({ ...(sameTime ? {} : { duration_seconds: newDuration }), subject_id: subjectId })
      .eq('id', sessionId)
      .select('duration_seconds')
    busy.current = false
    setSaving(false)
    if (err || !data?.length) { setError('Could not save. Check your connection and try again.'); return }
    const saved = data[0].duration_seconds
    onSaved({ durationSeconds: saved, subjectId })
    if (saved < newDuration) {
      // the database keeps a session the admin corrected at the admin's number
      setHours(Math.floor(saved / 3600)); setMinutes(Math.floor((saved % 3600) / 60))
      setError(`This session can't be longer than ${formatHumanDuration(saved)}.`)
      return
    }
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4"
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 w-full max-w-sm shadow-2xl border border-zinc-200 dark:border-zinc-800">

        {/* Header */}
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2.5">
            <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: color }} />
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">Edit Session</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex h-11 w-11 -mr-2.5 items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 transition-colors">
            <X size={16} />
          </button>
        </div>

        {/* Subject */}
        <label htmlFor="edit-session-subject" className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mt-3 mb-1.5 block">Subject</label>
        <select
          id="edit-session-subject" value={subjectId} onChange={e => setSubjectId(e.target.value)}
          className="w-full min-h-[44px] px-3 mb-4 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 transition-colors"
        >
          {!subjects.some(s => s.id === subjectId) && <option value={subjectId}>Current subject</option>}
          {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>

        {/* Duration inputs */}
        <div className="flex items-end gap-3 mb-2">
          <div className="flex-1">
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5 block">Hours</label>
            <input
              type="number" inputMode="numeric" aria-label="Hours" min={0} max={16} value={hours}
              onChange={e => setHours(Math.max(0, Math.min(16, +e.target.value || 0)))}
              className="w-full px-3 py-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-center font-mono text-xl font-bold focus:outline-none focus:ring-2 focus:ring-primary-500 transition-colors"
            />
          </div>
          <span className="text-2xl font-bold text-zinc-300 dark:text-zinc-600 pb-3">:</span>
          <div className="flex-1">
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5 block">Minutes</label>
            <input
              type="number" inputMode="numeric" aria-label="Minutes" min={0} max={59} value={minutes}
              onChange={e => setMinutes(Math.max(0, Math.min(59, +e.target.value || 0)))}
              className="w-full px-3 py-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-center font-mono text-xl font-bold focus:outline-none focus:ring-2 focus:ring-primary-500 transition-colors"
            />
          </div>
        </div>

        {/* Preview */}
        <p className="text-center text-xs text-zinc-400 mb-5">
          {newDuration > 0 ? formatHumanDuration(newDuration) : 'Enter a duration'}
          {!sameTime && currentDurationSeconds > 0 && (
            <span className="text-zinc-300 dark:text-zinc-600"> (was {formatHumanDuration(currentDurationSeconds)})</span>
          )}
        </p>

        {(error || tooLong) && (
          <p role="alert" className="mb-4 text-xs text-red-500 text-center">{tooLong ? 'A session can be 16 hours at most.' : error}</p>
        )}

        {/* Actions */}
        <div className="flex gap-3">
          <button onClick={onClose}
            className="flex-1 min-h-[44px] py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-sm font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors">
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving || newDuration <= 0 || unchanged || tooLong}
            className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-40 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2">
            {saving
              ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : <Check size={15} />}
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
