// Calendar periods for the ranks, in Cairo time: a day, a week (Saturday to Friday) or a month.
// Offset 0 is the current period, -1 the one before, and so on. Mirrors rank_period_bounds() in SQL.

export type RankPeriod = 'day' | 'week' | 'month'

const DAY = 86_400_000

/** Today's date in Cairo as a UTC-midnight Date (only the calendar day matters). */
export function cairoToday(now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** First and last day (inclusive) of a period. */
export function periodRange(period: RankPeriod, offset: number, today = cairoToday()): { from: Date; to: Date } {
  if (period === 'day') {
    const from = new Date(today.getTime() + offset * DAY)
    return { from, to: from }
  }
  if (period === 'month') {
    const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset, 1))
    const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0))
    return { from, to }
  }
  // getUTCDay: Sunday 0 … Saturday 6 → days since the last Saturday
  const sinceSat = (today.getUTCDay() + 1) % 7
  const from = new Date(today.getTime() - sinceSat * DAY + offset * 7 * DAY)
  return { from, to: new Date(from.getTime() + 6 * DAY) }
}

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' })

/** e.g. "This week · 19 – 25 Dec", "November 2026", "Yesterday". */
export function periodLabel(period: RankPeriod, offset: number, today = cairoToday()): { title: string; dates: string } {
  const { from, to } = periodRange(period, offset, today)
  const sameYear = from.getUTCFullYear() === today.getUTCFullYear()
  if (period === 'day') {
    const title = offset === 0 ? 'Today' : offset === -1 ? 'Yesterday' : fmt(from, { weekday: 'long' })
    return { title, dates: fmt(from, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }) }
  }
  if (period === 'month') {
    const title = offset === 0 ? 'This month' : offset === -1 ? 'Last month' : fmt(from, { month: 'long' })
    return { title, dates: `1 – ${to.getUTCDate()} ${fmt(from, { month: 'long', year: 'numeric' })}` }
  }
  const title = offset === 0 ? 'This week' : offset === -1 ? 'Last week' : 'Week'
  const sameMonth = from.getUTCMonth() === to.getUTCMonth()
  const start = fmt(from, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })
  const end = fmt(to, sameYear && to.getUTCFullYear() === today.getUTCFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
  return { title, dates: `Sat ${start} – Fri ${end}` }
}

/** How far back the arrows go (the server allows the same). */
export const MAX_BACK: Record<RankPeriod, number> = { day: -60, week: -52, month: -24 }
