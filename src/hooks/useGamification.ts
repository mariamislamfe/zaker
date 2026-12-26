import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'

// Supabase errors carry the message our SQL functions raise; show that to the student.
export function errorText(err: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string' && err.message) {
    return err.message
  }
  return fallback
}

// The new functions are not in the generated database types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (fn: string, args?: Record<string, unknown>) => (supabase.rpc as any)(fn, args) as PromiseLike<{ data: unknown; error: { message: string } | null }>

// ─── Badges: SOTD / SOTW / SOTM ──────────────────────────────────────────────

export interface BadgeCounts {
  sotd: number
  sotw: number
  sotm: number
  currentDay: boolean
  currentWeek: boolean
  currentMonth: boolean
}

export interface Champion {
  kind: 'day' | 'week' | 'month'
  userId: string
  name: string
  characterId: string | null
}

export function useBadgeBoard() {
  const { user } = useAuth()
  const [badges, setBadges] = useState<Map<string, BadgeCounts>>(new Map())
  const [champions, setChampions] = useState<Champion[]>([])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    rpc('get_badge_board').then(({ data }) => {
      if (cancelled || !Array.isArray(data)) return
      const map = new Map<string, BadgeCounts>()
      const champs: Champion[] = []
      for (const r of data as Record<string, unknown>[]) {
        const b: BadgeCounts = {
          sotd: Number(r.sotd) || 0,
          sotw: Number(r.sotw) || 0,
          sotm: Number(r.sotm) || 0,
          currentDay: !!r.current_day,
          currentWeek: !!r.current_week,
          currentMonth: !!r.current_month,
        }
        map.set(r.user_id as string, b)
        const who = { userId: r.user_id as string, name: (r.display_name as string) ?? 'Someone', characterId: (r.character_id as string | null) ?? null }
        if (b.currentDay) champs.push({ kind: 'day', ...who })
        if (b.currentWeek) champs.push({ kind: 'week', ...who })
        if (b.currentMonth) champs.push({ kind: 'month', ...who })
      }
      setBadges(map)
      setChampions(champs)
    })
    return () => { cancelled = true }
  }, [user])

  return { badges, champions }
}

// ─── Females vs males: weekly battle ─────────────────────────────────────────

export interface WeeklyBattle {
  weekStart: string
  endsAt: string          // when this week's battle is decided (ISO)
  girlsSeconds: number
  boysSeconds: number
  girlsCount: number
  boysCount: number
  girlsWins: number       // finished weeks won
  boysWins: number
}

export interface BattleWeek {
  weekStart: string
  winner: 'female' | 'male' | 'tie'
  femaleSeconds: number
  maleSeconds: number
}

export function useWeeklyBattle() {
  const { user } = useAuth()
  const [battle, setBattle] = useState<WeeklyBattle | null>(null)
  const [history, setHistory] = useState<BattleWeek[]>([])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    rpc('get_weekly_battle').then(async ({ data }) => {
      if (cancelled) return
      const r = (Array.isArray(data) ? data[0] : null) as Record<string, unknown> | null
      if (r) {
        setBattle({
          weekStart: String(r.week_start),
          endsAt: String(r.ends_at),
          girlsSeconds: Number(r.female_seconds) || 0,
          boysSeconds: Number(r.male_seconds) || 0,
          girlsCount: Number(r.female_count) || 0,
          boysCount: Number(r.male_count) || 0,
          girlsWins: Number(r.female_wins) || 0,
          boysWins: Number(r.male_wins) || 0,
        })
      }
      // Past weeks are recorded by get_weekly_battle, so read them after it.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: rows } = await (supabase.from as any)('battle_results')
        .select('week_start, winner, female_seconds, male_seconds')
        .order('week_start', { ascending: false })
        .limit(12)
      if (cancelled || !Array.isArray(rows)) return
      setHistory((rows as Record<string, unknown>[]).map(w => ({
        weekStart: String(w.week_start),
        winner: w.winner as BattleWeek['winner'],
        femaleSeconds: Number(w.female_seconds) || 0,
        maleSeconds: Number(w.male_seconds) || 0,
      })))
    })
    return () => { cancelled = true }
  }, [user])

  return { battle, history }
}

// ─── Podium: SOTD / SOTW / SOTM now + who leads the running period ───────────

export interface PodiumSpot {
  kind: 'day' | 'week' | 'month'
  holder: { id: string; name: string; characterId: string | null; seconds: number; wins: number } | null
  leader: { id: string; name: string; characterId: string | null; seconds: number } | null
  decidedAt: string       // when the running period is decided (ISO)
  periodFrom: string      // first day of the running period (YYYY-MM-DD)
  holderPeriod: string    // first day of the period the holder won (YYYY-MM-DD)
}

export function usePodium(version = 0) {
  const { user } = useAuth()
  const [spots, setSpots] = useState<PodiumSpot[] | null>(null)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    rpc('get_podium').then(({ data }) => {
      if (cancelled || !Array.isArray(data)) return
      setSpots((data as Record<string, unknown>[]).map(r => ({
        kind: r.kind as PodiumSpot['kind'],
        holder: r.holder_id ? {
          id: String(r.holder_id), name: String(r.holder_name ?? 'Someone'),
          characterId: (r.holder_character as string | null) ?? null,
          seconds: Number(r.holder_seconds) || 0, wins: Number(r.holder_wins) || 1,
        } : null,
        leader: r.leader_id ? {
          id: String(r.leader_id), name: String(r.leader_name ?? 'Someone'),
          characterId: (r.leader_character as string | null) ?? null,
          seconds: Number(r.leader_seconds) || 0,
        } : null,
        decidedAt: String(r.decided_at),
        periodFrom: String(r.period_from ?? ''),
        holderPeriod: String(r.holder_period ?? ''),
      })))
    })
    return () => { cancelled = true }
  }, [user, version])

  return spots
}

// Admin: top 3 of a day / week / month (offset -1 = last finished period, 0 = running one).
// undefined while loading, null when the server function is missing (rank_periods.sql not run yet).
export interface AwardPerson { id: string; name: string; characterId: string | null; seconds: number; wins: number }

export function useAwardTop(kind: PodiumSpot['kind'], offset: number, version = 0): AwardPerson[] | null | undefined {
  const { user } = useAuth()
  const [top, setTop] = useState<AwardPerson[] | null | undefined>(undefined)
  useEffect(() => {
    if (!user) return
    let cancelled = false
    rpc('get_award_top', { p_kind: kind, p_offset: offset }).then(({ data, error }) => {
      if (cancelled) return
      if (error || !Array.isArray(data)) { setTop(null); return }
      setTop((data as Record<string, unknown>[]).map(r => ({
        id: String(r.user_id), name: String(r.name ?? 'Someone'),
        characterId: (r.character_id as string | null) ?? null,
        seconds: Number(r.total_seconds) || 0, wins: Number(r.wins) || 0,
      })))
    })
    return () => { cancelled = true }
  }, [user, kind, offset, version])
  return top
}

// Admin: students disqualified from one period's award (award_disqualify.sql).
export function useAwardExclusions(kind: PodiumSpot['kind'], periodStart: string, version = 0) {
  const { user } = useAuth()
  const [list, setList] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    if (!user || !periodStart) return
    let cancelled = false
    rpc('admin_award_exclusions', { p_kind: kind, p_period_start: periodStart }).then(({ data, error }) => {
      if (cancelled) return
      setList(error || !Array.isArray(data) ? [] : (data as Record<string, unknown>[]).map(r => ({ id: String(r.user_id), name: String(r.name ?? 'Someone') })))
    })
    return () => { cancelled = true }
  }, [user, kind, periodStart, version])
  return list
}

/** Disqualify (or restore) a student for one award period. Resolves to the winner's name afterwards. */
export async function setAwardDisqualified(kind: PodiumSpot['kind'], periodStart: string, userId: string, disqualified: boolean) {
  const { data, error } = await rpc(disqualified ? 'admin_disqualify_award' : 'admin_restore_award',
    { p_kind: kind, p_period_start: periodStart, p_user: userId })
  if (error) throw new Error(error.message)
  return (data as string | null) ?? null
}

// Ticks every second (for countdowns).
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return 'Deciding…'
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0')
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return d > 0 ? `${d}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`
}

// ─── Streak ──────────────────────────────────────────────────────────────────

export interface Streak {
  current: number
  todaySeconds: number
  todayDone: boolean
  missedDays: string[]
  streakBeforeGap: number
  sotdAvailable: number
}

export const STREAK_DAY_SECONDS = 30 * 60

export function useMyStreak() {
  const { user } = useAuth()
  const [streak, setStreak] = useState<Streak | null>(null)

  const refresh = useCallback(async () => {
    if (!user) return
    const { data } = await rpc('get_my_streak')
    const r = (Array.isArray(data) ? data[0] : null) as Record<string, unknown> | null
    if (!r) return
    setStreak({
      current: Number(r.current_streak) || 0,
      todaySeconds: Number(r.today_seconds) || 0,
      todayDone: !!r.today_done,
      missedDays: (r.missed_days as string[] | null) ?? [],
      streakBeforeGap: Number(r.streak_before_gap) || 0,
      sotdAvailable: Number(r.sotd_available) || 0,
    })
  }, [user])

  useEffect(() => { refresh() }, [refresh])

  const restore = useCallback(async () => {
    const { error } = await rpc('restore_streak')
    if (error) throw error
    await refresh()
  }, [refresh])

  return { streak, refresh, restore }
}

// ─── Nudges ──────────────────────────────────────────────────────────────────

export async function sendNudge(toUserId: string, message: string) {
  const { error } = await rpc('send_nudge', { p_to: toUserId, p_message: message.trim() || null })
  if (error) throw error
}

// ─── Notifications ───────────────────────────────────────────────────────────

export interface AppNotification {
  id: string
  kind: 'nudge' | 'award' | 'streak' | 'prize' | 'team'
  title: string
  body: string | null
  link: string | null
  actor_id: string | null
  read_at: string | null
  created_at: string
}

export function useNotifications() {
  const { user } = useAuth()
  const [items, setItems] = useState<AppNotification[]>([])

  const load = useCallback(async () => {
    if (!user) return
    const { data } = await supabase
      .from('notifications' as never)
      .select('id, kind, title, body, link, actor_id, read_at, created_at')
      .order('created_at', { ascending: false })
      .limit(30)
    setItems((data ?? []) as unknown as AppNotification[])
  }, [user])

  useEffect(() => {
    if (!user) return
    load()
    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        payload => setItems(prev => [payload.new as AppNotification, ...prev.filter(n => n.id !== (payload.new as AppNotification).id)].slice(0, 30)),
      )
      .subscribe()
    // Realtime can miss events while the tab sleeps; refresh when the student comes back.
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [user, load])

  const markAllRead = useCallback(async () => {
    const unread = items.filter(n => !n.read_at).map(n => n.id)
    if (unread.length === 0) return
    const now = new Date().toISOString()
    setItems(prev => prev.map(n => (n.read_at ? n : { ...n, read_at: now })))
    await supabase.from('notifications' as never).update({ read_at: now } as never).in('id', unread)
  }, [items])

  const unreadCount = items.filter(n => !n.read_at).length
  return { items, unreadCount, markAllRead, reload: load }
}

// ─── Group prizes ────────────────────────────────────────────────────────────

export interface PrizePayment {
  payer_id: string
  payer_name: string
  amount_egp: number
  paid_at: string | null
  confirmed_at: string | null
}

export interface GroupPrize {
  id: string
  week_start: string
  title: string
  amount_egp: number
  image_url: string | null
  winner_id: string | null
  winner_name: string | null
  winner_seconds: number | null
  share_egp: number | null
  finalized_at: string | null
  participant_ids: string[]
  payments: PrizePayment[]
}

const nameOf = (p: unknown) => {
  const r = p as { nickname?: string | null; username?: string } | null
  return (r?.nickname?.trim() || r?.username || 'Someone')
}

export function prizeImageUrl(path: string | null): string | null {
  if (!path) return null
  return supabase.storage.from('prize-images').getPublicUrl(path).data.publicUrl
}

export interface PrizeOption {
  id: string
  title: string
  amount_egp: number
  image_url: string | null
  by_id: string | null
  by_name: string | null
  votes: number
  my_vote: boolean
}

export interface PrizeRound {
  this_week: string
  vote_week: string
  vote_closes_at: string
  join_week: string
  join_closes_at: string
  can_vote: boolean
  members: { id: string; name: string; in: boolean }[]
  options: PrizeOption[]
}

export function useGroupPrizes(groupId: string) {
  const [prizes, setPrizes] = useState<GroupPrize[]>([])
  const [round, setRound] = useState<PrizeRound | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    // first: opening the round also fixes a prize whose vote has just closed
    const { data: r, error: roundError } = await rpc('get_prize_round', { p_group: groupId })
    if (!roundError && r) {
      const raw = r as Omit<PrizeRound, 'options'> & { options: (Omit<PrizeOption, 'image_url'> & { image_path: string | null })[] }
      setRound({ ...raw, options: raw.options.map(({ image_path, ...o }) => ({ ...o, image_url: prizeImageUrl(image_path) })) })
    }
    const { data } = await supabase
      .from('group_prizes' as never)
      .select(`id, week_start, title, amount_egp, image_path, winner_id, winner_seconds, share_egp, finalized_at,
               winner:profiles!group_prizes_winner_id_fkey(nickname, username),
               prize_participants(user_id),
               prize_payments(payer_id, amount_egp, paid_at, confirmed_at, payer:profiles!prize_payments_payer_id_fkey(nickname, username))`)
      .eq('group_id', groupId)
      .order('week_start', { ascending: false })
      .limit(4)
    const rows = (data ?? []) as unknown as Record<string, unknown>[]
    setPrizes(rows.map(r => ({
      id: r.id as string,
      week_start: r.week_start as string,
      title: r.title as string,
      amount_egp: Number(r.amount_egp),
      image_url: prizeImageUrl(r.image_path as string | null),
      winner_id: (r.winner_id as string | null) ?? null,
      winner_name: r.winner ? nameOf(r.winner) : null,
      winner_seconds: r.winner_seconds == null ? null : Number(r.winner_seconds),
      share_egp: r.share_egp == null ? null : Number(r.share_egp),
      finalized_at: (r.finalized_at as string | null) ?? null,
      participant_ids: ((r.prize_participants as { user_id: string }[] | null) ?? []).map(p => p.user_id),
      payments: ((r.prize_payments as Record<string, unknown>[] | null) ?? []).map(p => ({
        payer_id: p.payer_id as string,
        payer_name: nameOf(p.payer),
        amount_egp: Number(p.amount_egp),
        paid_at: (p.paid_at as string | null) ?? null,
        confirmed_at: (p.confirmed_at as string | null) ?? null,
      })),
    })))
    setLoading(false)
  }, [groupId])

  useEffect(() => { setLoading(true); load() }, [load])

  const call = useCallback(async (fn: string, args: Record<string, unknown>) => {
    const { error } = await rpc(fn, args)
    if (error) throw error
    await load()
  }, [load])

  return {
    prizes,
    loading,
    reload: load,
    round,
    suggest: (title: string, amount: number, imagePath: string | null) =>
      call('suggest_prize', { p_group: groupId, p_title: title, p_amount: amount, p_image_path: imagePath }),
    vote: (optionId: string) => call('vote_prize', { p_option: optionId }),
    removeOption: (optionId: string) => call('remove_prize_option', { p_option: optionId }),
    setIn: (playing: boolean) => call('set_prize_in', { p_group: groupId, p_in: playing }),
    markPaid: (prizeId: string) => call('mark_prize_paid', { p_prize: prizeId }),
    confirmPaid: (prizeId: string, payerId: string) => call('confirm_prize_payment', { p_prize: prizeId, p_payer: payerId }),
  }
}
