import { useState } from 'react'
import { Hand } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { errorText, sendNudge } from '../../hooks/useGamification'

const QUICK = ['Time to study! 📚', 'يلا ذاكر!', 'Are you studying? 👀', 'Beat me today 🔥']
const MAX = 120

export function NudgeButton({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  async function send() {
    if (sending) return
    setSending(true); setError(null)
    try {
      await sendNudge(userId, message)
      setSent(true)
      setTimeout(() => { setOpen(false); setSent(false); setMessage('') }, 1200)
    } catch (err) {
      setError(errorText(err, 'Could not send the nudge.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <button
        onClick={() => { setOpen(true); setError(null) }}
        title={`Nudge ${name}`}
        aria-label={`Nudge ${name}`}
        className="w-11 h-11 -my-2 rounded-full flex items-center justify-center text-pink-500 hover:bg-pink-50 dark:hover:bg-pink-950 shrink-0"
      >
        <Hand size={17} />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Nudge ${name}`} maxWidth="sm">
        <div className="space-y-4">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {name} gets a notification that you nudged them. Add a message if you like.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK.map(q => (
              <button
                key={q}
                type="button"
                onClick={() => setMessage(q)}
                className="px-3 py-2 rounded-full text-xs font-medium border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                dir="auto"
              >
                {q}
              </button>
            ))}
          </div>
          <div>
            <textarea
              value={message}
              onChange={e => setMessage(e.target.value.slice(0, MAX))}
              rows={2}
              dir="auto"
              placeholder="Message (optional)"
              aria-label="Message (optional)"
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            <p className="text-right text-[11px] text-zinc-400" dir="ltr">{message.length}/{MAX}</p>
          </div>
          {error && <p className="text-sm text-red-500">{error}</p>}
          <div className="flex gap-3">
            <Button variant="secondary" type="button" onClick={() => setOpen(false)} className="flex-1">Cancel</Button>
            <Button type="button" onClick={send} loading={sending} disabled={sent} className="flex-1">
              {sent ? 'Sent ✓' : 'Send nudge 👋'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
