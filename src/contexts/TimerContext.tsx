import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import type { TimerState, BreakType } from '../types'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface LastSession {
  id: string
  durationSeconds: number
  subjectId: string
}

interface TimerContextValue {
  timerState: TimerState
  elapsed: number
  breakElapsed: number
  lastSession: LastSession | null
  startSession: (subjectId: string) => Promise<void>
  startBreak: (type: BreakType) => Promise<void>
  endBreak: () => Promise<void>
  /** true when the session was saved */
  stopSession: () => Promise<boolean>
  discardSession: () => Promise<void>
  updateLastSession: (changes: Partial<LastSession>) => void
  clearLastSession: () => void
  timerError: string | null
}

const TimerContext = createContext<TimerContextValue | undefined>(undefined)

// ─── Persistence helpers ──────────────────────────────────────────────────────

const STORAGE_KEY = 'zaker-timer-state'

const DEFAULT_STATE: TimerState = {
  sessionId: null,
  subjectId: null,
  startedAt: null,
  status: 'idle',
  pausedAt: null,
  totalBreakSeconds: 0,
  activeBreakId: null,
  activeBreakType: null,
  breakStartedAt: null,
}

function loadState(): TimerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return { ...DEFAULT_STATE, ...JSON.parse(raw) }
  } catch {}
  return DEFAULT_STATE
}

function save(state: TimerState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

function clear() {
  localStorage.removeItem(STORAGE_KEY)
}

// ─── The open timer on the server ─────────────────────────────────────────────
// The database is the source of truth, so a timer started on one device shows on all of them.
// localStorage only fills the screen until the server answers (or while offline).

const MAX_SESSION_MS = 16 * 3600 * 1000   // an open session older than this was forgotten: not shown on any device
const POLL_MS = 30_000                    // safety net for missed live updates
const RETRY_MS = 5_000                    // after a failed check
const TIMEOUT_MS = 12_000                 // phones can leave a request hanging after waking up
const FORGOTTEN = 'Your timer was left open for more than 16 hours, so it was closed. Use "Log session" to add the time you studied.'
const OFFLINE = 'Could not reach the server. Check your connection and try again.'

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let t: ReturnType<typeof setTimeout>
  return Promise.race([
    work,
    new Promise<never>((_, reject) => { t = setTimeout(() => reject(new Error(OFFLINE)), TIMEOUT_MS) }),
  ]).finally(() => clearTimeout(t))
}

let channelNumber = 0   // a fresh channel name each time, so a closing channel is never reused

interface OpenRow {
  id: string
  subject_id: string
  started_at: string
  breaks: { id: string; break_type: string; started_at: string; ended_at: string | null; duration_seconds: number | null }[] | null
}

function toState(row: OpenRow): TimerState {
  const breaks = row.breaks ?? []
  const open = breaks.find(b => !b.ended_at)
  return {
    ...DEFAULT_STATE,
    sessionId: row.id,
    subjectId: row.subject_id,
    startedAt: row.started_at,
    status: open ? 'on_break' : 'running',
    totalBreakSeconds: breaks.reduce((sum, b) => sum + (b.ended_at ? b.duration_seconds ?? 0 : 0), 0),
    activeBreakId: open?.id ?? null,
    activeBreakType: (open?.break_type as BreakType | undefined) ?? null,
    breakStartedAt: open?.started_at ?? null,
  }
}

const secondsBetween = (from: string, toMs: number) => Math.max(0, Math.floor((toMs - new Date(from).getTime()) / 1000))

// ─── Provider ─────────────────────────────────────────────────────────────────

export function TimerProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id
  const [timerState, setTimerState] = useState<TimerState>(loadState)
  const [elapsed, setElapsed] = useState(0)
  const [breakElapsed, setBreakElapsed] = useState(0)
  const [lastSession, setLastSession] = useState<LastSession | null>(null)
  const [timerError, setTimerError] = useState<string | null>(null)
  const stateRef = useRef<TimerState>(timerState)
  const clockOffset = useRef(0)   // server clock minus this device's clock, in ms
  const busy = useRef(false)      // an action is running on this device
  const checkedAt = useRef(0)     // last successful check with the server
  const signal = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const version = useRef(0)       // goes up with every action, so an older sync answer is dropped

  const nowMs = useCallback(() => Date.now() + clockOffset.current, [])

  // ─── Clock on screen ───────────────────────────────────────────────────────
  const tick = useCallback(() => {
    const s = stateRef.current
    const onBreak = s.status === 'on_break' && s.breakStartedAt
    // study time stands still during a break
    const until = onBreak ? new Date(s.breakStartedAt!).getTime() : nowMs()
    setElapsed(s.status === 'idle' || !s.startedAt ? 0 : Math.max(0, secondsBetween(s.startedAt, until) - s.totalBreakSeconds))
    setBreakElapsed(onBreak ? secondsBetween(s.breakStartedAt!, nowMs()) : 0)
  }, [nowMs])

  useEffect(() => {
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [tick])

  const apply = useCallback((next: TimerState) => {
    stateRef.current = next
    setTimerState(next)
    if (next.status === 'idle') clear()
    else save(next)
    tick()
  }, [tick])

  // ─── Sync with the other devices ───────────────────────────────────────────
  /** The student's open timer on the server, or the idle state. Throws when offline. */
  const fetchOpen = useCallback(async (): Promise<TimerState> => {
    const { data, error } = await supabase
      .from('sessions')
      .select('id, subject_id, started_at, breaks(id, break_type, started_at, ended_at, duration_seconds)')
      .eq('user_id', userId!)
      .in('status', ['active', 'paused'])
      .order('started_at', { ascending: false })
      .limit(1)
    if (error) throw error
    const row = (data as unknown as OpenRow[] | null)?.[0]
    if (!row) return DEFAULT_STATE
    const forgotten = nowMs() - new Date(row.started_at).getTime() > MAX_SESSION_MS
    if (!forgotten) return toState(row)
    if (row.id === stateRef.current.sessionId) setTimerError(FORGOTTEN)
    return DEFAULT_STATE
  }, [userId, nowMs])

  const sync = useCallback(async () => {
    if (!userId || busy.current) return
    const v = version.current
    try {
      const next = await withTimeout(fetchOpen())
      checkedAt.current = Date.now()
      if (busy.current || v !== version.current) return
      if (JSON.stringify(next) !== JSON.stringify(stateRef.current)) apply(next)
    } catch { /* offline: keep what this device knows */ }
  }, [userId, fetchOpen, apply])

  useEffect(() => {
    if (!userId) return
    // Devices with a wrong clock would show a wrong time, so measure the difference once.
    const t0 = Date.now()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(supabase as any).rpc('server_now').then(({ data }: { data: string | null }) => {
      if (typeof data === 'string') clockOffset.current = new Date(data).getTime() - (t0 + Date.now()) / 2
      tick()
    })
    checkedAt.current = 0
    sync()
    const channel = supabase
      .channel(`timer-${userId}-${++channelNumber}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions', filter: `user_id=eq.${userId}` }, () => { sync() })
      // also after a dropped connection comes back, when updates may have been missed
      .subscribe(status => { if (status === 'SUBSCRIBED') sync() })
    // The database does not announce deleted rows, so a discarded timer needs this direct signal
    // between the student's own devices. It carries no data: the receiver just checks the server.
    const direct = supabase
      .channel(`timer-signal-${userId}`)
      .on('broadcast', { event: 'changed' }, () => { sync() })
      .subscribe()
    signal.current = direct
    const onWake = () => { if (document.visibilityState === 'visible') sync() }
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('online', onWake)
    window.addEventListener('focus', onWake)
    window.addEventListener('pageshow', onWake)
    let triedAt = Date.now()
    const poll = setInterval(() => {
      const failing = checkedAt.current < triedAt
      if (!failing && Date.now() - checkedAt.current < POLL_MS) return
      triedAt = Date.now()
      onWake()
    }, RETRY_MS)
    return () => {
      supabase.removeChannel(channel)
      supabase.removeChannel(direct)
      signal.current = null
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('online', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('pageshow', onWake)
      clearInterval(poll)
    }
  }, [userId, sync, tick])

  // Signing out: the next student on this device must not see this timer.
  const signedIn = useRef(false)
  useEffect(() => {
    if (userId) signedIn.current = true
    else if (signedIn.current) {
      signedIn.current = false
      version.current++
      apply(DEFAULT_STATE)
      setLastSession(null)
    }
  }, [userId, apply])

  useEffect(() => {
    if (!timerError) return
    const t = setTimeout(() => setTimerError(null), 8000)
    return () => clearTimeout(t)
  }, [timerError])

  /** Runs one action at a time, starting from what the server says now (another device may have changed it). */
  const act = useCallback(async (fn: (latest: TimerState) => Promise<void>) => {
    if (!userId || busy.current) return
    busy.current = true
    version.current++
    let over = false
    try {
      // an answer that arrives after the time limit must not start the action late
      await withTimeout(fetchOpen().then(latest => (over ? undefined : fn(latest))))
    } finally {
      over = true
      version.current++
      busy.current = false
      signal.current?.send({ type: 'broadcast', event: 'changed', payload: {} }).catch(() => {})
    }
  }, [userId, fetchOpen])

  const actQuietly = useCallback(async (fn: (latest: TimerState) => Promise<void>) => {
    try { await act(fn) } catch { setTimerError(OFFLINE) }
  }, [act])

  // ─── Start ─────────────────────────────────────────────────────────────────
  const startSession = useCallback((subjectId: string) => act(async latest => {
    if (latest.status !== 'idle') { apply(latest); return }   // already running on another device: show that one
    const t0 = Date.now()
    const { data, error } = await supabase
      .from('sessions')
      .insert({ user_id: userId!, subject_id: subjectId, started_at: new Date(nowMs()).toISOString(), status: 'active' })
      .select().single()
    if (error) throw error
    // The server sets the start time, which also tells us how far this device's clock is off.
    clockOffset.current = new Date(data.started_at).getTime() - (t0 + Date.now()) / 2
    apply({ ...DEFAULT_STATE, sessionId: data.id, subjectId, startedAt: data.started_at, status: 'running' })
  }), [act, apply, userId, nowMs])

  // ─── Break ─────────────────────────────────────────────────────────────────
  const startBreak = useCallback((breakType: BreakType) => actQuietly(async s => {
    if (s.status !== 'running') { apply(s); return }
    const now = new Date(nowMs()).toISOString()
    const { data, error } = await supabase
      .from('breaks')
      .insert({ session_id: s.sessionId!, user_id: userId!, break_type: breakType, started_at: now })
      .select().single()
    if (error) throw error
    apply({ ...s, status: 'on_break', activeBreakId: data.id, activeBreakType: breakType, breakStartedAt: now })
    // this change to the session is also what tells the other devices
    await supabase.from('sessions').update({ status: 'paused' }).eq('id', s.sessionId!).eq('status', 'active')
  }), [actQuietly, apply, userId, nowMs])

  const closeBreak = useCallback(async (s: TimerState) => {
    const seconds = secondsBetween(s.breakStartedAt!, nowMs())
    const { error } = await supabase.from('breaks')
      .update({ ended_at: new Date(nowMs()).toISOString(), duration_seconds: seconds }).eq('id', s.activeBreakId!)
    if (error) throw error
    return seconds
  }, [nowMs])

  const endBreak = useCallback(() => actQuietly(async s => {
    if (s.status !== 'on_break') { apply(s); return }
    const seconds = await closeBreak(s)
    apply({ ...s, status: 'running', activeBreakId: null, activeBreakType: null,
            breakStartedAt: null, totalBreakSeconds: s.totalBreakSeconds + seconds })
    await supabase.from('sessions').update({ status: 'active' }).eq('id', s.sessionId!).eq('status', 'paused')
  }), [actQuietly, apply, closeBreak])

  // ─── Stop ──────────────────────────────────────────────────────────────────
  const stopSession = useCallback(async () => {
    let saved = false
    await actQuietly(async s => {
      if (s.status === 'idle') { apply(s); return }           // already stopped on another device
      const totalBreak = s.totalBreakSeconds + (s.status === 'on_break' ? await closeBreak(s) : 0)
      const studySeconds = Math.max(0, secondsBetween(s.startedAt!, nowMs()) - totalBreak)
      const { data, error } = await supabase.from('sessions')
        .update({ ended_at: new Date(nowMs()).toISOString(), duration_seconds: studySeconds, status: 'completed' })
        .eq('id', s.sessionId!).in('status', ['active', 'paused'])
        .select('duration_seconds')
      if (error) throw error
      if (data?.length) {
        setLastSession({ id: s.sessionId!, durationSeconds: data[0].duration_seconds, subjectId: s.subjectId! })
        saved = true
      }
      apply(DEFAULT_STATE)
    })
    return saved
  }, [actQuietly, apply, closeBreak, nowMs])

  const updateLastSession = useCallback((changes: Partial<LastSession>) => {
    setLastSession(prev => prev && { ...prev, ...changes })
  }, [])
  const clearLastSession = useCallback(() => setLastSession(null), [])

  // ─── Discard ───────────────────────────────────────────────────────────────
  const discardSession = useCallback(() => actQuietly(async s => {
    if (s.status !== 'idle') {
      // never deletes a session that was just finished on another device
      const { error } = await supabase.from('sessions').delete().eq('id', s.sessionId!).in('status', ['active', 'paused'])
      if (error) throw error
    }
    apply(DEFAULT_STATE)
  }), [actQuietly, apply])

  return (
    <TimerContext.Provider value={{
      timerState, elapsed, breakElapsed, lastSession,
      startSession, startBreak, endBreak, stopSession, discardSession,
      updateLastSession, clearLastSession, timerError,
    }}>
      {children}
    </TimerContext.Provider>
  )
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useTimerContext() {
  const ctx = useContext(TimerContext)
  if (!ctx) throw new Error('useTimerContext must be used within TimerProvider')
  return ctx
}
