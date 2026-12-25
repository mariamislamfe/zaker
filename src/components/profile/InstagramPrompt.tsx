import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { EMPTY_INSTAGRAM, loadInstagram, saveInstagram, validateInstagram } from '../../lib/instagram'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { FollowZaker, InstagramFields } from './InstagramFields'

const DAY = 24 * 3600 * 1000

/** Asks students who signed up before the Instagram field existed. "Later" asks again the next day. */
export function InstagramPrompt() {
  const { user } = useAuth()
  const userId = user?.id
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(EMPTY_INSTAGRAM)
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const key = `zaker-instagram-later-${userId}`

  useEffect(() => {
    if (!userId || Date.now() - Number(localStorage.getItem(key) ?? 0) < DAY) return
    let cancelled = false
    // null = not answered yet; undefined = could not check, so do not bother the student
    loadInstagram(userId).then(saved => { if (!cancelled && saved === null) setOpen(true) })
    return () => { cancelled = true }
  }, [userId, key])

  const later = useCallback(() => {
    localStorage.setItem(key, String(Date.now()))
    setOpen(false)
  }, [key])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy.current || !userId) return
    const problem = validateInstagram(value)
    if (problem) { setError(problem); return }
    busy.current = true
    setSaving(true); setError(null)
    try {
      await saveInstagram(userId, value)
      setOpen(false)
    } catch {
      setError('Could not save. Check your connection and try again.')
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={later} title="Add your Instagram">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          We post events, ranks and winners on Instagram. Add your username and follow us so you don't miss them.
        </p>
        <FollowZaker />
        <InstagramFields value={value} onChange={v => { setValue(v); setError(null) }} />
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex gap-3">
          <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={later}>Later</Button>
          <Button type="submit" size="lg" className="flex-1" loading={saving}>Save</Button>
        </div>
      </form>
    </Modal>
  )
}
