import { useState } from 'react'
import { Gift, ImagePlus, Pencil, Trash2, Check, Clock } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { useGroupPrizes, currentWeekStart, errorText } from '../../hooks/useGamification'
import type { GroupPrize } from '../../hooks/useGamification'
import { formatHumanDuration } from '../../utils/time'

const egp = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)} EGP`

// Resize to at most 1200 px and re-encode as WebP (≤ 2 MB) before upload.
async function toWebp(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file (JPG, PNG or WebP).')
  if (file.size > 15 * 1024 * 1024) throw new Error('That image is too big (15 MB max).')
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Could not read that image.') })
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const q of [0.82, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/webp', q))
    if (blob && blob.type === 'image/webp' && blob.size <= 2 * 1024 * 1024) return blob
  }
  throw new Error('Could not shrink that image. Try another one.')
}

function PrizeModal({ open, onClose, groupId, prize, onSave }: {
  open: boolean
  onClose: () => void
  groupId: string
  prize: GroupPrize | null
  onSave: (title: string, amount: number, imagePath: string | null) => Promise<void>
}) {
  const [title, setTitle] = useState(prize?.title ?? '')
  const [amount, setAmount] = useState(prize ? String(prize.amount_egp) : '')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(prize?.image_url ?? null)
  const [keepImage, setKeepImage] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function pick(f: File | null) {
    setError(null)
    setFile(f)
    setPreview(f ? URL.createObjectURL(f) : null)
    setKeepImage(false)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    const t = title.trim()
    const n = Number(amount)
    if (!t) { setError('Name the prize.'); return }
    if (!Number.isInteger(n) || n < 0 || n > 100000) { setError('Amount must be a whole number from 0 to 100,000 EGP.'); return }
    setSaving(true); setError(null)
    try {
      let imagePath: string | null = null
      if (file) {
        const blob = await toWebp(file)
        imagePath = `${groupId}/${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}.webp`
        const { error: upErr } = await supabase.storage.from('prize-images').upload(imagePath, blob, { contentType: 'image/webp', upsert: false })
        if (upErr) throw upErr
      } else if (keepImage && prize?.image_url) {
        imagePath = prize.image_url.split('/prize-images/')[1] ?? null
      }
      await onSave(t, n, imagePath)
      onClose()
    } catch (err) {
      setError(errorText(err, 'Could not save the prize.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={prize ? 'Edit this week’s prize' : 'Set this week’s prize'} maxWidth="sm">
      <form onSubmit={submit} className="space-y-4">
        <Input label="Prize" placeholder="e.g. Pizza night 🍕" value={title} maxLength={80} onChange={e => setTitle(e.target.value)} />
        <Input
          label="Total money (EGP)"
          type="number"
          inputMode="numeric"
          min={0}
          max={100000}
          step={1}
          placeholder="200"
          value={amount}
          onChange={e => setAmount(e.target.value)}
          hint="The winner gets this total. The other members split it between them."
        />
        <div>
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">Picture (optional)</p>
          <label className="flex items-center gap-3 cursor-pointer rounded-xl border-2 border-dashed border-zinc-200 dark:border-zinc-700 p-3 hover:bg-zinc-50 dark:hover:bg-zinc-800">
            {preview
              ? <img src={preview} alt="" className="w-16 h-16 rounded-lg object-cover" />
              : <span className="w-16 h-16 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-400"><ImagePlus size={22} /></span>}
            <span className="text-sm text-zinc-500">{preview ? 'Change picture' : 'Add a picture'}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e => pick(e.target.files?.[0] ?? null)} />
          </label>
          {preview && (
            <button type="button" onClick={() => pick(null)} className="mt-1 text-xs text-zinc-400 underline py-2">Remove picture</button>
          )}
        </div>
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex gap-3">
          <Button variant="secondary" type="button" onClick={onClose} className="flex-1">Cancel</Button>
          <Button type="submit" loading={saving} className="flex-1">Save prize</Button>
        </div>
      </form>
    </Modal>
  )
}

export function GroupPrizeCard({ groupId, isOwner, currentUserId }: { groupId: string; isOwner: boolean; currentUserId: string }) {
  const { prizes, loading, setPrize, removePrize, joinPrize, markPaid, confirmPaid } = useGroupPrizes(groupId)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const week = currentWeekStart()
  const current = prizes.find(p => p.week_start === week && !p.finalized_at) ?? null
  const last = prizes.find(p => p.finalized_at && p.winner_id) ?? null

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key); setError(null)
    try { await fn() } catch (err) { setError(errorText(err)) }
    setBusy(null)
  }

  if (loading) return <div className="h-20 rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse mb-5" />

  const others = current ? Math.max(0, current.participant_ids.length - 1) : 0
  const inCurrent = !!current?.participant_ids.includes(currentUserId)

  return (
    <div className="mb-5 space-y-3">
      {/* This week */}
      <div className="rounded-2xl border border-violet-200 dark:border-violet-900 bg-gradient-to-br from-violet-50 to-fuchsia-50 dark:from-violet-950/50 dark:to-fuchsia-950/30 p-4">
        <div className="flex items-start gap-3">
          {current?.image_url
            ? <img src={current.image_url} alt="" loading="lazy" className="w-16 h-16 rounded-xl object-cover shrink-0" />
            : <span className="w-16 h-16 rounded-xl bg-white/70 dark:bg-zinc-900/50 flex items-center justify-center text-violet-500 shrink-0"><Gift size={26} /></span>}
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-violet-500">This week’s prize</p>
            {current ? (
              <>
                <p className="text-base font-bold text-zinc-900 dark:text-zinc-100 break-words">{current.title}</p>
                <p className="text-sm font-semibold text-violet-700 dark:text-violet-300" dir="ltr">
                  {egp(current.amount_egp)}
                  {others > 0 && current.amount_egp > 0 && <span className="font-normal text-zinc-500"> · {egp(Math.round((current.amount_egp / others) * 100) / 100)} from each of {others} others</span>}
                </p>
              </>
            ) : (
              <p className="text-sm text-zinc-500 mt-0.5">{isOwner ? 'No prize yet. Set one to make this week count.' : 'No prize this week.'}</p>
            )}
            <p className="mt-1 flex items-center gap-1 text-[11px] text-zinc-500"><Clock size={11} className="shrink-0" /> Most study Sat–Fri wins (SOTW of the group). Ends Friday midnight, Cairo time.</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {isOwner && (
            <Button size="sm" className="min-h-[44px]" variant="secondary" icon={current ? <Pencil size={13} /> : <Gift size={13} />} onClick={() => setEditing(true)}>
              {current ? 'Edit prize' : 'Set a prize'}
            </Button>
          )}
          {isOwner && current && (
            <Button size="sm" className="min-h-[44px]" variant="ghost" icon={<Trash2 size={13} />} loading={busy === 'remove'} onClick={() => act('remove', () => removePrize(current.id))}>
              Remove
            </Button>
          )}
          {current && !inCurrent && (
            <Button size="sm" className="min-h-[44px]" loading={busy === 'join'} onClick={() => act('join', () => joinPrize(current.id))}>Join this prize</Button>
          )}
        </div>
      </div>

      {/* Last decided prize + who paid */}
      {last && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-sm text-zinc-700 dark:text-zinc-300">
            🏆 <b>{last.winner_id === currentUserId ? 'You' : last.winner_name}</b> won <b>“{last.title}”</b>
            {last.winner_seconds != null && <span className="text-zinc-400"> · <span dir="ltr">{formatHumanDuration(last.winner_seconds)}</span></span>}
          </p>
          {last.payments.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {last.payments.map(p => {
                const mine = p.payer_id === currentUserId
                const iAmWinner = last.winner_id === currentUserId
                return (
                  <li key={p.payer_id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1 min-w-0 truncate text-zinc-700 dark:text-zinc-300">{mine ? 'You' : p.payer_name}</span>
                    <span className="font-mono text-xs text-zinc-500" dir="ltr">{egp(p.amount_egp)}</span>
                    {p.confirmed_at ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600"><Check size={12} /> Received</span>
                    ) : mine && !p.paid_at ? (
                      <Button size="sm" className="min-h-[44px]" loading={busy === `pay-${p.payer_id}`} onClick={() => act(`pay-${p.payer_id}`, () => markPaid(last.id))}>I paid</Button>
                    ) : iAmWinner ? (
                      <Button size="sm" className="min-h-[44px]" variant="success" loading={busy === `ok-${p.payer_id}`} onClick={() => act(`ok-${p.payer_id}`, () => confirmPaid(last.id, p.payer_id))}>
                        {p.paid_at ? 'Confirm received' : 'Got it'}
                      </Button>
                    ) : (
                      <span className="text-xs text-zinc-400">{p.paid_at ? 'Paid, waiting' : 'Not paid yet'}</span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-zinc-400">Zaker keeps track only: send the money yourselves (cash, InstaPay, wallet).</p>
        </div>
      )}

      {error && <p className="text-sm text-red-500">{error}</p>}

      {editing && (
        <PrizeModal open={editing} onClose={() => setEditing(false)} groupId={groupId} prize={current} onSave={setPrize} />
      )}
    </div>
  )
}
