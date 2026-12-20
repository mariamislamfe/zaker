import { useRef, useState, type ReactNode } from 'react'
import { Ban, Download, RotateCcw } from 'lucide-react'
import {
  formatCountdown, setAwardDisqualified, useAwardExclusions, useAwardTop, useNow, usePodium,
  type AwardPerson, type PodiumSpot,
} from '../../hooks/useGamification'
import { StudentAvatar } from '../../lib/characters'
import { Logo } from '../ui/Logo'
import { formatHumanDuration } from '../../utils/time'

// Admin only: SOTD, SOTW and SOTM each on their own card. The day shows its winner; the week and the
// month show their top 3. Each has a countdown and a story-size picture (1080 × 1920) to post.
// (The server refuses get_podium and get_award_top to anyone but the admin.)

type Kind = PodiumSpot['kind']

const META: Record<Kind, { label: string; word: string; from: string; to: string; ink: string }> = {
  day:   { label: 'SOTD', word: 'DAY',   from: '#fdba74', to: '#f97316', ink: '#7c2d12' },
  week:  { label: 'SOTW', word: 'WEEK',  from: '#7dd3fc', to: '#3b82f6', ink: '#0c4a6e' },
  month: { label: 'SOTM', word: 'MONTH', from: '#fde047', to: '#f59e0b', ink: '#78350f' },
}
const TITLE: Record<Kind, string> = { day: 'Student of the Day', week: 'Student of the Week', month: 'Student of the Month' }
const MEDAL = ['🥇', '🥈', '🥉']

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
  const [version, setVersion] = useState(0)
  const reload = () => setVersion(v => v + 1)
  const spots = usePodium(version)
  if (!spots) return null
  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Awards to post</h2>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Only you see this. SOTD is decided at midnight, SOTW after Friday, SOTM after the last day of the month (Cairo time).
          If someone cheated, disqualify them and the award goes to the next student.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {(['day', 'week', 'month'] as const).map(k => {
          const spot = spots.find(s => s.kind === k)
          return spot ? <AwardCard key={k} spot={spot} version={version} onChanged={reload} /> : null
        })}
      </div>
      <span hidden data-award-logo><Logo size={64} /></span>
    </div>
  )
}

function AwardCard({ spot, version, onChanged }: { spot: PodiumSpot; version: number; onChanged: () => void }) {
  const m = META[spot.kind]
  const now = useNow()
  const count = spot.kind === 'day' ? 1 : 3
  const lastTop = useAwardTop(spot.kind, -1, version)
  const nowTop = useAwardTop(spot.kind, 0, version)

  // Before rank_periods.sql is run, fall back to the single winner / leader from get_podium.
  const winners: AwardPerson[] = (lastTop ?? (spot.holder ? [spot.holder] : [])).slice(0, count)
  const leaders: AwardPerson[] = (nowTop ?? (spot.leader ? [{ ...spot.leader, wins: 0 }] : [])).slice(0, count)

  return (
    <section aria-label={TITLE[spot.kind]} className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
      <div className="px-4 py-3 flex items-center justify-between" style={{ background: `linear-gradient(135deg, ${m.from}, ${m.to})` }}>
        <span className="font-black tracking-wide" style={{ color: m.ink }}>★ {m.label}</span>
        <span className="text-xs font-semibold" style={{ color: m.ink }}>{TITLE[spot.kind]}{count > 1 ? ' · top 3' : ''}</span>
      </div>

      <AwardBlock
        kind={spot.kind}
        heading={`${count > 1 ? 'Winners' : 'Winner'} · ${periodLabel(spot.kind, spot.holderPeriod)}`}
        period={periodLabel(spot.kind, spot.holderPeriod)}
        stamp={spot.holderPeriod}
        people={winners}
        loading={lastTop === undefined}
        empty="No winner"
        button="Save winner image"
        version={version}
        onChanged={onChanged}
        primary
      />
      <AwardBlock
        kind={spot.kind}
        heading={`Leading now · ${periodLabel(spot.kind, spot.periodFrom)}`}
        sub={<>Decided in <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-200">{formatCountdown(new Date(spot.decidedAt).getTime() - now)}</span></>}
        period={periodLabel(spot.kind, spot.periodFrom)}
        stamp={spot.periodFrom}
        people={leaders}
        loading={nowTop === undefined}
        empty="Nobody yet"
        button='Save "so far" image'
        version={version}
        onChanged={onChanged}
        live
      />
    </section>
  )
}

function AwardBlock({ kind, heading, sub, period, stamp, people, loading, empty, button, primary, live, version, onChanged }: {
  kind: Kind; heading: string; sub?: ReactNode; period: string; stamp: string; people: AwardPerson[]
  loading: boolean; empty: string; button: string; primary?: boolean; live?: boolean
  version: number; onChanged: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [acting, setActing] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const excluded = useAwardExclusions(kind, stamp, version)
  const label = META[kind].label

  async function toggle(id: string, name: string, disqualify: boolean) {
    if (acting) return
    const question = disqualify
      ? live
        ? `Disqualify ${name} from ${label} (${period})?\n\nThey will be left out when this ${kind} is decided. You can restore them.`
        : `Disqualify ${name} from ${label} (${period})?\n\n${name} loses the badge and ${label} goes to the next student, who gets a notification. You can restore it.`
      : `Restore ${name} for ${label} (${period})?`
    if (!window.confirm(question)) return
    setActing(id); setError(null); setNotice(null)
    try {
      const winner = await setAwardDisqualified(kind, stamp, id, disqualify)
      setNotice(live
        ? (disqualify ? `${name} is out of this ${kind}.` : `${name} is back in this ${kind}.`)
        : winner ? `${label} now goes to ${winner}.` : `Nobody else studied, so there is no ${label}.`)
      onChanged()
    } catch (e) {
      setError(e instanceof Error && /Admins only/.test(e.message) ? 'Only the admin can do this.' : 'Could not save. Run award_disqualify.sql in Supabase, then try again.')
    } finally {
      setActing(null)
    }
  }

  async function save() {
    if (!people.length || busy) return
    setBusy(true); setError(null)
    try {
      const blob = await renderAwardImage({
        kind, period, live: !!live,
        people: people.map(p => ({
          name: p.name, seconds: p.seconds, wins: live ? 0 : p.wins,
          avatar: box.current?.querySelector<SVGSVGElement>(`[data-avatar="${p.id}"] svg`) ?? null,
        })),
      })
      await shareOrDownload(blob, `zaker-${META[kind].label.toLowerCase()}-${stamp}${live ? '-so-far' : ''}.jpg`)
    } catch {
      setError('Could not make the picture. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={box} className={`p-4 ${primary ? 'border-b border-zinc-100 dark:border-zinc-800' : ''}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{heading}</p>
      {sub && <p className="text-xs text-zinc-500 dark:text-zinc-400" dir="ltr">{sub}</p>}
      <ul className="mt-2 space-y-2">
        {loading ? (
          <li className="h-12 rounded-lg bg-zinc-100 dark:bg-zinc-800 animate-pulse" />
        ) : people.length === 0 ? (
          <li className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-400 font-bold">?</div>
            <p className="font-semibold text-zinc-500">{empty}</p>
          </li>
        ) : people.map((p, i) => (
          <li key={p.id} className="flex items-center gap-3">
            {people.length > 1 && <span className="w-6 text-center text-lg" aria-label={`Place ${i + 1}`}>{MEDAL[i]}</span>}
            <span data-avatar={p.id}>
              <StudentAvatar characterId={p.characterId} name={p.name} size={i === 0 ? 48 : 40} />
            </span>
            <div className="min-w-0 flex-1">
              <p className={`font-semibold text-zinc-900 dark:text-zinc-100 truncate ${i === 0 ? '' : 'text-sm'}`}>{p.name}</p>
              <p className="text-xs text-zinc-500 font-mono" dir="ltr">
                {formatHumanDuration(p.seconds)}{live ? ' so far' : ''}
                {!live && p.wins > 1 && <span className="ml-1.5 font-bold text-amber-600">{META[kind].label} ×{p.wins}</span>}
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggle(p.id, p.name, true)}
              disabled={acting !== null}
              aria-label={`Disqualify ${p.name}`}
              title="Disqualify (cheating): the award goes to the next student"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950 disabled:opacity-40"
            >
              <Ban size={17} />
            </button>
          </li>
        ))}
      </ul>
      {excluded.length > 0 && (
        <div className="mt-2 rounded-lg bg-red-50 dark:bg-red-950/40 px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-red-600 dark:text-red-400">Disqualified</p>
          <ul className="mt-1 space-y-1">
            {excluded.map(x => (
              <li key={x.id} className="flex items-center justify-between gap-2">
                <span className="text-sm text-zinc-700 dark:text-zinc-300 truncate line-through decoration-red-400">{x.name}</span>
                <button
                  type="button"
                  onClick={() => toggle(x.id, x.name, false)}
                  disabled={acting !== null}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white disabled:opacity-40"
                >
                  <RotateCcw size={13} /> Restore
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {notice && <p role="status" className="mt-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">{notice}</p>}
      <button
        type="button"
        onClick={save}
        disabled={!people.length || busy}
        className={primary
          ? 'mt-3 w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold disabled:opacity-40'
          : 'mt-3 w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-lg border border-zinc-200 dark:border-zinc-700 text-sm font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40'}
      >
        <Download size={15} /> {busy ? 'Saving…' : button}
      </button>
      {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
    </div>
  )
}

async function shareOrDownload(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type || 'image/jpeg' })
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: 'Zaker' }); return } catch { /* cancelled: download instead */ }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// ─── Story picture (1080 × 1920): space background, glowing ring, orbit ───────

const W = 1080, H = 1920
type Ctx = CanvasRenderingContext2D
const font = (weight: number, size: number) => `${weight} ${size}px Inter, system-ui, sans-serif`

const TONES = {
  gold:   { stops: ['#fff1b8', '#fbbf24', '#f97316'], glow: '#f97316', ink: '#5b2a06' },
  silver: { stops: ['#ffffff', '#cbd5e1', '#64748b'], glow: '#cbd5e1', ink: '#1e293b' },
  bronze: { stops: ['#fed7aa', '#ea8a3c', '#9a3412'], glow: '#ea580c', ink: '#431407' },
}
type Tone = keyof typeof TONES

function svgImage(svg: SVGSVGElement, size: number): Promise<HTMLImageElement> {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(size))
  clone.setAttribute('height', String(size))
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone))
  return img.decode().then(() => img)
}

function fit(ctx: Ctx, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}

// Rounded rectangle path (no ctx.roundRect: Safari < 16 lacks it).
function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// Small seeded random so every picture has the same sky.
function rand(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
}

function sparkle(ctx: Ctx, x: number, y: number, r: number, color = '#ffffff') {
  ctx.save()
  ctx.shadowColor = color; ctx.shadowBlur = r * 1.6
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.quadraticCurveTo(x, y, x, y + r)
  ctx.quadraticCurveTo(x, y, x - r, y)
  ctx.quadraticCurveTo(x, y, x, y - r)
  ctx.fill()
  ctx.restore()
}

function star5(ctx: Ctx, cx: number, cy: number, R: number) {
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rad = i % 2 ? R * 0.45 : R
    ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad)
  }
  ctx.closePath()
  ctx.fill()
}

// A planet lit from (lx, ly): dark body with a bright blue rim on the lit side.
function planet(ctx: Ctx, cx: number, cy: number, r: number, lx: number, ly: number) {
  const dx = lx - cx, dy = ly - cy, d = Math.hypot(dx, dy) || 1
  const ux = dx / d, uy = dy / d
  ctx.save()
  const body = ctx.createRadialGradient(cx + ux * r * 0.5, cy + uy * r * 0.5, r * 0.1, cx, cy, r)
  body.addColorStop(0, '#24308f'); body.addColorStop(0.7, '#111652'); body.addColorStop(1, '#0a0c36')
  ctx.fillStyle = body
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill()
  const rim = ctx.createLinearGradient(cx + ux * r, cy + uy * r, cx - ux * r * 0.2, cy - uy * r * 0.2)
  rim.addColorStop(0, 'rgba(147,197,253,0.95)'); rim.addColorStop(0.35, 'rgba(96,165,250,0.35)'); rim.addColorStop(1, 'rgba(96,165,250,0)')
  ctx.strokeStyle = rim; ctx.lineWidth = 6
  ctx.shadowColor = '#3b82f6'; ctx.shadowBlur = 50
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke()
  ctx.restore()
}

function background(ctx: Ctx) {
  const bg = ctx.createLinearGradient(0, 0, W * 0.3, H)
  bg.addColorStop(0, '#0a0a35'); bg.addColorStop(0.45, '#17105e'); bg.addColorStop(1, '#0a1150')
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H)
  for (const [x, y, r, c] of [[880, 380, 560, 'rgba(124,58,237,0.38)'], [120, 1150, 620, 'rgba(59,130,246,0.22)'], [950, 1450, 520, 'rgba(147,51,234,0.25)'], [300, 300, 420, 'rgba(79,70,229,0.2)']] as const) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, c); g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  }
  const rnd = rand(7)
  for (let i = 0; i < 150; i++) {
    ctx.globalAlpha = 0.25 + rnd() * 0.7
    ctx.fillStyle = '#ffffff'
    ctx.beginPath(); ctx.arc(rnd() * W, rnd() * H, 0.6 + rnd() * 1.8, 0, Math.PI * 2); ctx.fill()
  }
  ctx.globalAlpha = 1
  planet(ctx, -70, -60, 380, 400, 400)
  planet(ctx, 1230, 1560, 280, 700, 1400)
  planet(ctx, 540, 3150, 1300, 540, 0)
  for (const [x, y, r] of [[912, 166, 26], [78, 590, 10], [960, 960, 14], [125, 1400, 12], [895, 1360, 16], [200, 660, 8], [980, 265, 9]]) sparkle(ctx, x, y, r)
}

function calendarIcon(ctx: Ctx, x: number, y: number, s: number) {
  ctx.save()
  ctx.strokeStyle = '#e0e7ff'; ctx.fillStyle = '#e0e7ff'; ctx.lineWidth = s * 0.08
  rr(ctx, x, y + s * 0.12, s, s * 0.88, s * 0.14); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(x, y + s * 0.38); ctx.lineTo(x + s, y + s * 0.38); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(x + s * 0.28, y); ctx.lineTo(x + s * 0.28, y + s * 0.24); ctx.moveTo(x + s * 0.72, y); ctx.lineTo(x + s * 0.72, y + s * 0.24); ctx.stroke()
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    ctx.beginPath(); ctx.arc(x + s * (0.27 + c * 0.23), y + s * (0.57 + r * 0.2), s * 0.05, 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
}

function clockIcon(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.save()
  ctx.strokeStyle = '#e0e7ff'; ctx.lineWidth = r * 0.16; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.55); ctx.lineTo(cx, cy); ctx.lineTo(cx + r * 0.42, cy + r * 0.3); ctx.stroke()
  ctx.restore()
}

// Hours in a rounded pill with a gradient border; wins (×N) in gold after it.
function hoursPill(ctx: Ctx, cx: number, cy: number, size: number, text: string, extra: string) {
  ctx.font = font(600, size)
  const tw = ctx.measureText(text).width
  ctx.font = font(800, size)
  const ew = extra ? ctx.measureText(extra).width : 0
  const ir = size * 0.5, gap = size * 0.5, pad = size * 1.05, h = size * 2.25
  const w = pad * 2 + ir * 2 + gap + tw + ew
  const x = cx - w / 2
  ctx.save()
  rr(ctx, x, cy - h / 2, w, h, h / 2)
  ctx.fillStyle = 'rgba(28,24,92,0.78)'; ctx.fill()
  const border = ctx.createLinearGradient(x, 0, x + w, 0)
  border.addColorStop(0, 'rgba(99,102,241,0.9)'); border.addColorStop(0.5, 'rgba(168,85,247,0.9)'); border.addColorStop(1, 'rgba(99,102,241,0.9)')
  ctx.strokeStyle = border; ctx.lineWidth = 3; ctx.stroke()
  const hl = ctx.createLinearGradient(x, 0, x + w, 0)
  hl.addColorStop(0, 'rgba(251,191,36,0)'); hl.addColorStop(0.5, 'rgba(251,191,36,0.95)'); hl.addColorStop(1, 'rgba(251,191,36,0)')
  ctx.strokeStyle = hl; ctx.lineWidth = 3
  ctx.beginPath(); ctx.moveTo(x + w * 0.2, cy + h / 2); ctx.lineTo(x + w * 0.8, cy + h / 2); ctx.stroke()
  ctx.restore()
  clockIcon(ctx, x + pad + ir, cy, ir)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#ffffff'; ctx.font = font(600, size)
  ctx.fillText(text, x + pad + ir * 2 + gap, cy + size * 0.36)
  if (extra) {
    ctx.fillStyle = '#fbbf24'; ctx.font = font(800, size)
    ctx.fillText(extra, x + pad + ir * 2 + gap + tw, cy + size * 0.36)
  }
  ctx.textAlign = 'center'
}

// The planet ring: drawn behind the disc, so it shows only outside the circle (as in the design).
function orbitRing(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.save()
  ctx.translate(cx, cy); ctx.rotate(-0.3)
  const g = ctx.createLinearGradient(-r * 1.8, 0, r * 1.8, 0)
  g.addColorStop(0, '#fde68a'); g.addColorStop(0.5, '#f97316'); g.addColorStop(1, '#fbbf24')
  ctx.strokeStyle = g; ctx.lineWidth = r * 0.04
  ctx.shadowColor = '#f97316'; ctx.shadowBlur = r * 0.15
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 1.75, r * 0.42, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

async function avatarDisc(ctx: Ctx, o: { cx: number; cy: number; r: number; tone: Tone; orbit: boolean; place?: number; name: string; avatar: SVGSVGElement | null }) {
  const { cx, cy, r } = o
  const t = TONES[o.tone]
  if (o.orbit) orbitRing(ctx, cx, cy, r)
  ctx.save()
  const ring = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r)
  ring.addColorStop(0, t.stops[0]); ring.addColorStop(0.5, t.stops[1]); ring.addColorStop(1, t.stops[2])
  ctx.shadowColor = t.glow; ctx.shadowBlur = r * 0.45
  ctx.fillStyle = ring
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
  ctx.fillStyle = '#14183a'
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2); ctx.fill()
  const inner = r * 0.88
  if (o.avatar) {
    const img = await svgImage(o.avatar, Math.round(inner * 2))
    ctx.save()
    ctx.beginPath(); ctx.arc(cx, cy, inner, 0, Math.PI * 2); ctx.clip()
    ctx.drawImage(img, cx - inner, cy - inner, inner * 2, inner * 2)
    ctx.restore()
  } else {
    ctx.fillStyle = '#a5b4fc'; ctx.font = font(800, r * 0.9)
    ctx.fillText((o.name[0] ?? '?').toUpperCase(), cx, cy + r * 0.32)
  }
  sparkle(ctx, cx + r * 0.72, cy - r * 0.7, r * 0.12, '#fff7d6')
  if (o.place) {
    const pr = Math.max(26, r * 0.2), py = cy + r * 0.95
    ctx.save()
    const g = ctx.createLinearGradient(cx - pr, py - pr, cx + pr, py + pr)
    g.addColorStop(0, t.stops[0]); g.addColorStop(1, t.stops[2])
    ctx.shadowColor = t.glow; ctx.shadowBlur = 20
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(cx, py, pr, 0, Math.PI * 2); ctx.fill()
    ctx.restore()
    ctx.strokeStyle = '#14183a'; ctx.lineWidth = 5
    ctx.beginPath(); ctx.arc(cx, py, pr, 0, Math.PI * 2); ctx.stroke()
    ctx.fillStyle = t.ink; ctx.font = font(900, pr * 1.15)
    ctx.fillText(String(o.place), cx, py + pr * 0.4)
  }
}

type ImagePerson = { name: string; seconds: number; wins: number; avatar: SVGSVGElement | null }

async function renderAwardImage(o: { kind: Kind; period: string; live: boolean; people: ImagePerson[] }): Promise<Blob> {
  await document.fonts?.ready
  const m = META[o.kind]
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  ctx.textAlign = 'center'
  background(ctx)

  // Logo
  const logo = document.querySelector<SVGSVGElement>('[data-award-logo] svg')
  if (logo) {
    ctx.save(); ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 50
    ctx.drawImage(await svgImage(logo, 140), W / 2 - 70, 118, 140, 140)
    ctx.restore()
  }

  // Badge pill: ★ SOTD ★
  const badge = o.live ? `${m.label} · SO FAR` : m.label
  ctx.font = font(800, 46)
  const bw = ctx.measureText(badge).width + 170, bh = 78, by = 300
  ctx.save()
  rr(ctx, W / 2 - bw / 2, by, bw, bh, bh / 2)
  ctx.fillStyle = 'rgba(251,191,36,0.08)'; ctx.fill()
  ctx.shadowColor = '#f59e0b'; ctx.shadowBlur = 24
  ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3.5; ctx.stroke()
  ctx.restore()
  const gold = ctx.createLinearGradient(0, by, 0, by + bh)
  gold.addColorStop(0, '#fde68a'); gold.addColorStop(1, '#f59e0b')
  ctx.fillStyle = gold
  star5(ctx, W / 2 - bw / 2 + 52, by + bh / 2, 20)
  star5(ctx, W / 2 + bw / 2 - 52, by + bh / 2, 20)
  ctx.font = font(800, 46)
  ctx.fillText(badge, W / 2, by + bh / 2 + 16)

  // Title: STUDENT OF THE + gold word
  const lead = 'STUDENT OF THE '
  let ts = 86
  ctx.font = font(900, ts)
  while (ctx.measureText(lead + m.word).width > W - 110) { ts -= 2; ctx.font = font(900, ts) }
  const lw = ctx.measureText(lead).width, ww = ctx.measureText(m.word).width
  const tx = W / 2 - (lw + ww) / 2, ty = 470
  ctx.textAlign = 'left'
  ctx.fillStyle = '#ffffff'; ctx.fillText(lead, tx, ty)
  const wordG = ctx.createLinearGradient(0, ty - ts, 0, ty)
  wordG.addColorStop(0, '#fde68a'); wordG.addColorStop(1, '#f59e0b')
  ctx.fillStyle = wordG; ctx.fillText(m.word, tx + lw, ty)
  ctx.textAlign = 'center'

  // Date row with lines and a calendar
  const dateText = o.live ? `${o.period} · so far` : o.period
  ctx.font = font(500, 38)
  const dw = ctx.measureText(dateText).width
  const icon = 44, rowW = icon + 20 + dw, rx = W / 2 - rowW / 2, ry = 538
  calendarIcon(ctx, rx, ry - icon / 2 - 4, icon)
  ctx.fillStyle = '#e0e7ff'; ctx.textAlign = 'left'
  ctx.fillText(dateText, rx + icon + 20, ry + 13)
  ctx.textAlign = 'center'
  for (const [x1, x2] of [[Math.max(70, rx - 120), rx - 28], [rx + rowW + 28, Math.min(W - 70, rx + rowW + 120)]]) {
    if (x2 - x1 < 20) continue
    const lg = ctx.createLinearGradient(x1, 0, x2, 0)
    const left = x1 < rx
    lg.addColorStop(0, left ? 'rgba(224,231,255,0)' : 'rgba(224,231,255,0.8)')
    lg.addColorStop(1, left ? 'rgba(224,231,255,0.8)' : 'rgba(224,231,255,0)')
    ctx.strokeStyle = lg; ctx.lineWidth = 2.5
    ctx.beginPath(); ctx.moveTo(x1, ry); ctx.lineTo(x2, ry); ctx.stroke()
  }

  const winsText = (p: ImagePerson) => (p.wins > 1 ? `  ·  ${m.label} ×${p.wins}` : '')
  let cardY: number

  if (o.people.length === 1 || o.kind === 'day') {
    // One winner, big
    const p = o.people[0]
    await avatarDisc(ctx, { cx: W / 2, cy: 900, r: 246, tone: 'gold', orbit: true, name: p.name, avatar: p.avatar })
    ctx.fillStyle = '#ffffff'; ctx.font = font(800, 96)
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 20
    ctx.fillText(fit(ctx, p.name, W - 140), W / 2, 1268)
    ctx.restore()
    hoursPill(ctx, W / 2, 1360, 42, `${formatHumanDuration(p.seconds)} of study`, winsText(p))
    cardY = 1570
  } else {
    // Top 3: #1 in the middle, #2 left, #3 right
    const [first, second, third] = o.people
    await avatarDisc(ctx, { cx: W / 2, cy: 800, r: 180, tone: 'gold', orbit: true, place: 1, name: first.name, avatar: first.avatar })
    ctx.fillStyle = '#ffffff'; ctx.font = font(800, 74)
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 18
    ctx.fillText(fit(ctx, first.name, W - 160), W / 2, 1096)
    ctx.restore()
    hoursPill(ctx, W / 2, 1172, 34, `${formatHumanDuration(first.seconds)} of study`, winsText(first))
    const sides: [ImagePerson | undefined, number, Tone, number][] = [[second, 262, 'silver', 2], [third, W - 262, 'bronze', 3]]
    for (const [p, cx, tone, place] of sides) {
      if (!p) continue
      await avatarDisc(ctx, { cx, cy: 1340, r: 108, tone, orbit: false, place, name: p.name, avatar: p.avatar })
      ctx.fillStyle = '#ffffff'; ctx.font = font(700, 46)
      ctx.fillText(fit(ctx, p.name, 420), cx, 1510)
      ctx.font = font(600, 32)
      const hrs = formatHumanDuration(p.seconds)
      const extra = p.wins > 1 ? `  ×${p.wins}` : ''
      const hw = ctx.measureText(hrs).width, ew = extra ? ctx.measureText(extra).width : 0
      ctx.textAlign = 'left'
      ctx.fillStyle = '#c7d2fe'; ctx.fillText(hrs, cx - (hw + ew) / 2, 1556)
      if (extra) { ctx.fillStyle = '#fbbf24'; ctx.fillText(extra, cx - (hw + ew) / 2 + hw, 1556) }
      ctx.textAlign = 'center'
    }
    cardY = 1606
  }

  // Bottom card: 🏆 | Study with Zaker
  const cx0 = 108, cw = W - 216, ch = 186
  ctx.save()
  rr(ctx, cx0, cardY, cw, ch, 44)
  const cardFill = ctx.createLinearGradient(0, cardY, 0, cardY + ch)
  cardFill.addColorStop(0, 'rgba(91,33,182,0.42)'); cardFill.addColorStop(1, 'rgba(30,27,75,0.6)')
  ctx.fillStyle = cardFill; ctx.fill()
  const cardStroke = ctx.createLinearGradient(cx0, 0, cx0 + cw, 0)
  cardStroke.addColorStop(0, 'rgba(167,139,250,0.55)'); cardStroke.addColorStop(0.5, 'rgba(251,191,36,0.85)'); cardStroke.addColorStop(1, 'rgba(167,139,250,0.55)')
  ctx.strokeStyle = cardStroke; ctx.lineWidth = 3; ctx.stroke()
  ctx.restore()
  ctx.font = font(400, 104)
  ctx.fillText('🏆', 282, cardY + ch / 2 + 36)
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3
  ctx.beginPath(); ctx.moveTo(386, cardY + 44); ctx.lineTo(386, cardY + ch - 44); ctx.stroke()
  ctx.textAlign = 'left'
  ctx.fillStyle = '#ffffff'; ctx.font = font(800, 52); ctx.fillText('Study with Zaker', 446, cardY + 88)
  ctx.fillStyle = '#a5b4fc'; ctx.font = font(500, 36); ctx.fillText('Most study time wins', 446, cardY + 140)

  return new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.92))
}
