import { useState } from 'react'
import { Gift, ImagePlus, Plus, Trash2, Check, Clock, Vote } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { useGroupPrizes, errorText } from '../../hooks/useGamification'
import type { PrizeOption } from '../../hooks/useGamification'
import { formatHumanDuration } from '../../utils/time'

const egp = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)} EGP`

// Shown as a small square, so 480 px is plenty: usually well under 60 KB.
async function toWebp(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file (JPG, PNG or WebP).')
  if (file.size > 15 * 1024 * 1024) throw new Error('That image is too big (15 MB max).')
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Could not read that image.') })
  const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height))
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

function SuggestModal({ onClose, groupId, onSave }: {
  onClose: () => void
  groupId: string
  onSave: (title: string, amount: number, imagePath: string | null) => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function pick(f: File | null) {
    setError(null)
    setFile(f)
    setPreview(f ? URL.createObjectURL(f) : null)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    const t = title.trim()
    const n = Number(amount)
    if (!t) { setError('Name the prize.'); return }
    if (amount.trim() === '' || !Number.isInteger(n) || n < 0 || n > 100000) { setError('Amount must be a whole number from 0 to 100,000 EGP.'); return }
    setSaving(true); setError(null)
    try {
      let imagePath: string | null = null
      if (file) {
        const blob = await toWebp(file)
        imagePath = `${groupId}/${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}.webp`
        const { error: upErr } = await supabase.storage.from('prize-images').upload(imagePath, blob, { contentType: 'image/webp', cacheControl: '31536000', upsert: false })
        if (upErr) throw upErr
      }
      await onSave(t, n, imagePath)
      onClose()
    } catch (err) {
      setError(errorText(err, 'Could not add your suggestion.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Suggest a prize" maxWidth="sm">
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
          hint="The winner gets this total. The others who are playing split it between them."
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
          <Button type="submit" loading={saving} className="flex-1">Suggest</Button>
        </div>
      </form>
    </Modal>
  )
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`)
const shortDate = (iso: string) => day(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

// "2d 5h" / "5h 10m" until a deadline
function timeLeft(iso: string) {
  const m = Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 60000))
  if (m >= 1440) return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`
  return `${m}m`
}

function PrizePicture({ url }: { url: string | null }) {
  return url
    ? <img src={url} alt="" loading="lazy" className="w-14 h-14 rounded-xl object-cover shrink-0" />
    : <span className="w-14 h-14 rounded-xl bg-white/70 dark:bg-zinc-900/50 flex items-center justify-center text-violet-500 shrink-0"><Gift size={24} /></span>
}

export function GroupPrizeCard({ groupId, isOwner, currentUserId }: { groupId: string; isOwner: boolean; currentUserId: string }) {
  const { prizes, round, loading, reload, suggest, vote, removeOption, setIn, markPaid, confirmPaid } = useGroupPrizes(groupId)
  const [suggesting, setSuggesting] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const last = prizes.find(p => p.finalized_at && p.winner_id) ?? null

  async function act(key: string, fn: () => Promise<void>) {
    if (busy) return
    setBusy(key); setError(null)
    try { await fn() } catch (err) { setError(errorText(err)) }
    setBusy(null)
  }

  if (loading) return <div className="h-40 rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse" />

  if (!round) {
    return (
      <div className="py-12 text-center text-sm text-zinc-500">
        <p>Prizes could not load.</p>
        <button onClick={reload} className="mt-2 min-h-[44px] px-4 font-semibold text-primary-600 underline">Try again</button>
      </div>
    )
  }

  const votingThisWeek = round.vote_week === round.this_week
  const joinThisWeek = round.join_week === round.this_week
  const current = votingThisWeek ? null : prizes.find(p => p.week_start === round.this_week && !p.finalized_at) ?? null
  const players = current ? current.participant_ids.length : 0
  const others = Math.max(0, players - 1)
  const totalVotes = round.options.reduce((n, o) => n + o.votes, 0)
  const weekEnd = (iso: string) => { const d = day(iso); d.setUTCDate(d.getUTCDate() + 6); return d.toISOString().slice(0, 10) }

  const me = round.members.find(m => m.id === currentUserId)
  const playing = round.members.filter(m => m.in)
  const sittingOut = round.members.filter(m => !m.in)
  const entry = (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-44">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {me?.in ? `You’re in ${joinThisWeek ? 'this' : 'next'} week’s challenge` : `You’re sitting ${joinThisWeek ? 'this' : 'next'} week out`}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {me?.in ? 'If someone else wins, you pay a share.' : 'You can’t win the prize, and you pay nothing.'} You can change this for another <span dir="ltr">{timeLeft(round.join_closes_at)}</span>.
          </p>
        </div>
        <Button
          variant={me?.in ? 'secondary' : 'primary'}
          className="min-h-[44px]"
          loading={busy === 'in'}
          onClick={() => act('in', () => setIn(!me?.in))}
        >
          {me?.in ? 'Sit this one out' : 'Join the challenge'}
        </Button>
      </div>
      <p className="mt-3 text-xs text-zinc-500 [overflow-wrap:anywhere]">
        <b className="text-zinc-700 dark:text-zinc-300">Playing ({playing.length}/{round.members.length}):</b> {playing.map(m => m.name).join(', ') || 'nobody yet'}
      </p>
      {sittingOut.length > 0 && (
        <p className="mt-1 text-xs text-zinc-500 [overflow-wrap:anywhere]">
          <b className="text-zinc-700 dark:text-zinc-300">Sitting out:</b> {sittingOut.map(m => m.name).join(', ')}
        </p>
      )}
    </div>
  )

  const optionRow = (o: PrizeOption, i: number) => {
    const canRemove = o.by_id === currentUserId || isOwner
    return (
      <li key={o.id} className={`rounded-xl border p-3 ${o.my_vote ? 'border-violet-400 dark:border-violet-600 bg-white dark:bg-violet-950/60' : 'border-violet-200/70 dark:border-violet-900 bg-white/60 dark:bg-zinc-900/40'}`}>
        <div className="flex items-start gap-3">
          <PrizePicture url={o.image_url} />
          <div className="min-w-0 flex-1">
            <p className="text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 [overflow-wrap:anywhere]" dir="auto">{o.title}</p>
            <p className="text-sm font-semibold text-violet-700 dark:text-violet-300" dir="ltr">{egp(o.amount_egp)}</p>
            <p className="truncate text-xs text-zinc-500">{i === 0 && o.votes > 0 && <b className="text-violet-600 dark:text-violet-300">Leading · </b>}by {o.by_id === currentUserId ? 'you' : o.by_name ?? 'someone'}</p>
          </div>
          {canRemove && (
            <button
              onClick={() => setRemoving(id => (id === o.id ? null : o.id))}
              aria-label={`Remove ${o.title}`}
              className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:text-red-500"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
        <div className="mt-2 flex items-center gap-3">
          <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-violet-100 dark:bg-violet-950">
            <div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${totalVotes ? (o.votes / totalVotes) * 100 : 0}%` }} />
          </div>
          <span className="shrink-0 text-xs font-semibold text-zinc-600 dark:text-zinc-300">{o.votes} vote{o.votes === 1 ? '' : 's'}</span>
          <Button
            size="sm"
            variant={o.my_vote ? 'primary' : 'secondary'}
            className="min-h-[44px] shrink-0"
            icon={o.my_vote ? <Check size={13} /> : undefined}
            disabled={!round.can_vote || !!busy}
            aria-pressed={o.my_vote}
            onClick={() => act(`vote-${o.id}`, () => vote(o.id))}
          >
            {o.my_vote ? 'Voted' : 'Vote'}
          </Button>
        </div>
        {removing === o.id && (
          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-zinc-500">
            <span>Remove it and its votes?</span>
            <Button size="sm" variant="danger" className="min-h-[44px]" loading={busy === `rm-${o.id}`} onClick={() => act(`rm-${o.id}`, () => removeOption(o.id))}>Remove</Button>
          </div>
        )}
      </li>
    )
  }

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

      {/* This week's prize, once the vote is over */}
      {!votingThisWeek && (
        <div className="rounded-2xl border border-violet-200 dark:border-violet-900 bg-gradient-to-br from-violet-50 to-fuchsia-50 dark:from-violet-950/50 dark:to-fuchsia-950/30 p-4">
          <div className="flex items-start gap-3">
            <PrizePicture url={current?.image_url ?? null} />
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-violet-500">This week’s prize</p>
              {current ? (
                <>
                  <p className="text-left text-base font-bold text-zinc-900 dark:text-zinc-100 [overflow-wrap:anywhere]" dir="auto">{current.title}</p>
                  <p className="text-sm font-semibold text-violet-700 dark:text-violet-300" dir="ltr">
                    {egp(current.amount_egp)}
                    {others > 0 && current.amount_egp > 0 && <span className="font-normal text-zinc-500"> · {egp(Math.round((current.amount_egp / others) * 100) / 100)} from each of {others} others</span>}
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-500">Most study Sat–Fri among the {players} playing wins. Ends Friday midnight, Cairo time.</p>
                </>
              ) : (
                <p className="text-sm text-zinc-500 mt-0.5">No prize this week. Vote for next week’s below.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {joinThisWeek && entry}

      {/* Suggestions + voting */}
      <div className="rounded-2xl border border-violet-200 dark:border-violet-900 bg-gradient-to-br from-violet-50 to-fuchsia-50 dark:from-violet-950/50 dark:to-fuchsia-950/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-44">
            <p className="flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-zinc-100">
              <Vote size={16} className="shrink-0 text-violet-500" /> Vote for {votingThisWeek ? 'this' : 'next'} week’s prize
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              <span dir="ltr">{shortDate(round.vote_week)} – {shortDate(weekEnd(round.vote_week))}</span>
            </p>
          </div>
          <Button className="min-h-[44px]" icon={<Plus size={15} />} disabled={!round.can_vote} onClick={() => setSuggesting(true)}>Suggest a prize</Button>
        </div>
        <p className="mt-2 flex items-center gap-1 text-[11px] text-zinc-500">
          <Clock size={11} className="shrink-0" /> Voting closes in {timeLeft(round.vote_closes_at)} (Monday midnight, Cairo time). The most votes wins.
        </p>
        {!round.can_vote && <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">You’re sitting this one out. Join the challenge to suggest and vote.</p>}
        {round.options.length === 0
          ? <p className="py-8 text-center text-sm text-zinc-500">No suggestions yet. Anyone in the group can add one.</p>
          : <ul className="mt-3 space-y-2">{round.options.map(optionRow)}</ul>}
      </div>

      {!joinThisWeek && entry}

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

      {suggesting && <SuggestModal onClose={() => setSuggesting(false)} groupId={groupId} onSave={suggest} />}
    </div>
  )
}
