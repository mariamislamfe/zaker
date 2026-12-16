import { useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { formatCountdown, useNow, usePodium, type PodiumSpot } from '../../hooks/useGamification'
import { StudentAvatar } from '../../lib/characters'
import { Logo } from '../ui/Logo'
import { formatHumanDuration } from '../../utils/time'

// Admin only: SOTD, SOTW and SOTM each on their own card, with the last decided winner, who is
// leading the running period, a countdown, and a picture to post on social media.
// (The server refuses get_podium to anyone but the admin.)

type Kind = PodiumSpot['kind']

const META: Record<Kind, { label: string; title: string; from: string; to: string; ink: string }> = {
  day:   { label: 'SOTD', title: 'Student of the Day',   from: '#fdba74', to: '#f97316', ink: '#7c2d12' },
  week:  { label: 'SOTW', title: 'Student of the Week',  from: '#7dd3fc', to: '#3b82f6', ink: '#0c4a6e' },
  month: { label: 'SOTM', title: 'Student of the Month', from: '#fde047', to: '#f59e0b', ink: '#78350f' },
}

// Dates come as YYYY-MM-DD (Cairo days): format them as plain calendar dates.
const asDate = (ymd: string) => new Date(ymd + 'T00:00:00Z')
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' })

function periodLabel(kind: Kind, ymd: string): string {
  if (!ymd) return ''
  const d = asDate(ymd)
  if (kind === 'day') return fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (kind === 'month') return fmt(d, { month: 'long', year: 'numeric' })
  const e = new Date(d); e.setUTCDate(e.getUTCDate() + 6)   // Saturday to Friday
  const sameMonth = d.getUTCMonth() === e.getUTCMonth()
  return `${fmt(d, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })} – ${fmt(e, { day: 'numeric', month: sameMonth ? 'long' : 'short', year: 'numeric' })}`
}

export function AdminAwards() {
  const spots = usePodium()
  if (!spots) return null
  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Awards to post</h2>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Only you see this. SOTD is decided at midnight, SOTW after Friday, SOTM after the last day of the month (Cairo time).
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {(['day', 'week', 'month'] as const).map(k => {
          const spot = spots.find(s => s.kind === k)
          return spot ? <AwardCard key={k} spot={spot} /> : null
        })}
      </div>
    </div>
  )
}

function AwardCard({ spot }: { spot: PodiumSpot }) {
  const m = META[spot.kind]
  const now = useNow()
  const holderRef = useRef<HTMLDivElement>(null)
  const leaderRef = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState<'holder' | 'leader' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const winnerPeriod = periodLabel(spot.kind, spot.holderPeriod)
  const runningPeriod = periodLabel(spot.kind, spot.periodFrom)

  async function save(which: 'holder' | 'leader') {
    const person = which === 'holder' ? spot.holder : spot.leader
    const box = (which === 'holder' ? holderRef : leaderRef).current
    if (!person || !box || busy) return
    setBusy(which); setError(null)
    try {
      const blob = await renderAwardImage({
        kind: spot.kind,
        name: person.name,
        seconds: person.seconds,
        wins: which === 'holder' ? spot.holder?.wins ?? 1 : 0,
        period: which === 'holder' ? winnerPeriod : runningPeriod,
        live: which === 'leader',
        avatar: box.querySelector('svg'),
      })
      const stamp = which === 'holder' ? spot.holderPeriod : spot.periodFrom
      await shareOrDownload(blob, `zaker-${m.label.toLowerCase()}-${stamp}${which === 'leader' ? '-so-far' : ''}.png`)
    } catch {
      setError('Could not make the picture. Try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-label={m.title} className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
      <div className="px-4 py-3 text-white flex items-center justify-between" style={{ background: `linear-gradient(135deg, ${m.from}, ${m.to})` }}>
        <span className="font-black tracking-wide" style={{ color: m.ink }}>★ {m.label}</span>
        <span className="text-xs font-semibold" style={{ color: m.ink }}>{m.title}</span>
      </div>

      {/* Last decided winner */}
      <div className="p-4 border-b border-zinc-100 dark:border-zinc-800">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Winner · {winnerPeriod}</p>
        <div className="mt-2 flex items-center gap-3">
          <div ref={holderRef}>
            {spot.holder
              ? <StudentAvatar characterId={spot.holder.characterId} name={spot.holder.name} size={56} />
              : <Empty size={56} />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">{spot.holder?.name ?? 'No winner'}</p>
            {spot.holder && (
              <p className="text-xs text-zinc-500 font-mono" dir="ltr">
                {formatHumanDuration(spot.holder.seconds)}
                {spot.holder.wins > 1 && <span className="ml-1.5 font-bold text-amber-600">×{spot.holder.wins}</span>}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => save('holder')}
          disabled={!spot.holder || busy !== null}
          className="mt-3 w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold disabled:opacity-40"
        >
          <Download size={15} /> {busy === 'holder' ? 'Saving…' : 'Save winner image'}
        </button>
      </div>

      {/* Running period */}
      <div className="p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Leading now · {runningPeriod}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400" dir="ltr">
          Decided in <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-200">{formatCountdown(new Date(spot.decidedAt).getTime() - now)}</span>
        </p>
        <div className="mt-2 flex items-center gap-3">
          <div ref={leaderRef}>
            {spot.leader
              ? <StudentAvatar characterId={spot.leader.characterId} name={spot.leader.name} size={44} />
              : <Empty size={44} />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200 truncate">{spot.leader?.name ?? 'Nobody yet'}</p>
            {spot.leader && <p className="text-xs text-zinc-500 font-mono" dir="ltr">{formatHumanDuration(spot.leader.seconds)} so far</p>}
          </div>
        </div>
        <button
          type="button"
          onClick={() => save('leader')}
          disabled={!spot.leader || busy !== null}
          className="mt-3 w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-lg border border-zinc-200 dark:border-zinc-700 text-sm font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40"
        >
          <Download size={15} /> {busy === 'leader' ? 'Saving…' : 'Save "so far" image'}
        </button>
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
      </div>
      <span hidden data-award-logo><Logo size={64} /></span>
    </section>
  )
}

function Empty({ size }: { size: number }) {
  return (
    <div style={{ width: size, height: size }} className="rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-400 font-bold">?</div>
  )
}

async function shareOrDownload(blob: Blob, name: string) {
  const file = new File([blob], name, { type: 'image/png' })
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: 'Zaker' }); return } catch { /* cancelled: download instead */ }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// ─── Picture for social media (1080 × 1350, Instagram portrait) ───────────────

const STARS = [[6, 8], [14, 30], [22, 14], [33, 5], [41, 24], [52, 10], [61, 28], [70, 7], [78, 20], [88, 12], [94, 30], [9, 52], [90, 50], [18, 70], [84, 74]]

function svgImage(svg: SVGSVGElement, size: number): Promise<HTMLImageElement> {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(size))
  clone.setAttribute('height', String(size))
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone))
  return img.decode().then(() => img)
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}

async function renderAwardImage(o: {
  kind: Kind; name: string; seconds: number; wins: number; period: string; live: boolean; avatar: SVGSVGElement | null
}): Promise<Blob> {
  await document.fonts?.ready
  const m = META[o.kind]
  const W = 1080, H = 1350
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  const font = (weight: number, size: number) => `${weight} ${size}px Inter, system-ui, sans-serif`
  ctx.textAlign = 'center'

  // Background
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H)
  g.addColorStop(0, '#1e1b4b'); g.addColorStop(0.5, '#312e81'); g.addColorStop(1, '#0f172a')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W / 2, 640, 60, W / 2, 640, 520)
  glow.addColorStop(0, m.to + '55'); glow.addColorStop(1, m.to + '00')
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H)
  STARS.forEach(([x, y], i) => {
    ctx.globalAlpha = 0.3 + (i % 4) * 0.15; ctx.fillStyle = '#fff'
    ctx.beginPath(); ctx.arc((x / 100) * W, (y / 100) * H, i % 3 ? 3 : 5, 0, Math.PI * 2); ctx.fill()
  })
  ctx.globalAlpha = 1

  // Logo + brand
  const logo = document.querySelector<SVGSVGElement>('[data-award-logo] svg')
  if (logo) ctx.drawImage(await svgImage(logo, 84), W / 2 - 42, 64, 84, 84)

  // Title
  ctx.fillStyle = m.from; ctx.font = font(900, 40)
  ctx.fillText(o.live ? `LEADING NOW · ${m.label}` : `★ ${m.label} ★`, W / 2, 222)
  ctx.fillStyle = '#ffffff'; ctx.font = font(800, 66)
  ctx.fillText(m.title.toUpperCase(), W / 2, 304)
  ctx.fillStyle = '#c7d2fe'; ctx.font = font(500, 36)
  ctx.fillText(o.live ? `${o.period} · so far` : o.period, W / 2, 360)

  // Avatar with a glowing ring
  const size = 400, ay = 450, cx = W / 2
  const ring = ctx.createLinearGradient(cx - size / 2, ay, cx + size / 2, ay + size)
  ring.addColorStop(0, m.from); ring.addColorStop(1, m.to)
  ctx.save(); ctx.shadowColor = m.to; ctx.shadowBlur = 70
  ctx.fillStyle = ring; ctx.beginPath(); ctx.arc(cx, ay + size / 2, size / 2 + 16, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
  if (o.avatar && o.avatar.tagName.toLowerCase() === 'svg') {
    ctx.drawImage(await svgImage(o.avatar, size), cx - size / 2, ay, size, size)
  } else {
    ctx.fillStyle = '#1e1b4b'; ctx.beginPath(); ctx.arc(cx, ay + size / 2, size / 2, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#a5b4fc'; ctx.font = font(800, 170)
    ctx.fillText((o.name[0] ?? '?').toUpperCase(), cx, ay + size / 2 + 60)
  }
  if (o.kind === 'month' && !o.live) { ctx.font = font(400, 110); ctx.fillText('👑', cx, ay - 6) }

  // Name, time, wins
  ctx.fillStyle = '#ffffff'; ctx.font = font(800, 76)
  ctx.fillText(fit(ctx, o.name, W - 140), W / 2, 970)
  ctx.fillStyle = '#e0e7ff'; ctx.font = font(600, 40)
  ctx.fillText(`${formatHumanDuration(o.seconds)} of study`, W / 2, 1036)
  if (o.wins > 1) {
    const label = `${m.label} ×${o.wins}`
    ctx.font = font(800, 34)
    const w = ctx.measureText(label).width + 56
    ctx.fillStyle = m.to; ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, 1068, w, 60, 30); ctx.fill()
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, W / 2, 1110)
  }

  // Footer
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(0, 1200, W, H - 1200)
  ctx.fillStyle = '#ffffff'; ctx.font = font(700, 38); ctx.fillText('Study with Zaker', W / 2, 1270)
  ctx.fillStyle = '#a5b4fc'; ctx.font = font(500, 26); ctx.fillText('Most study time wins', W / 2, 1312)

  return new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'))
}
