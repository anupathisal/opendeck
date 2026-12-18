/**
 * Keeps sound going on phones. iOS pauses web audio during phone calls, Siri,
 * alarms or when another app takes the audio, and the AudioContext then sits
 * in "interrupted" or "suspended". We watch for that, try to resume as soon as
 * the page is visible again, and otherwise ask for one tap (iOS only lets a tap
 * restart audio).
 */
import { useEffect, useSyncExternalStore } from 'react'

export type AudioRunState = 'running' | 'suspended' | 'interrupted' | 'closed' | 'none'

let ctxRef: AudioContext | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Called once by the engine when the real-time AudioContext is created. */
export function watchAudioContext(ctx: AudioContext): void {
  ctxRef = ctx
  ctx.addEventListener('statechange', () => {
    emit()
    if (ctx.state !== 'running') void tryResume()
  })
  const onVisible = () => {
    if (document.visibilityState === 'visible') void tryResume()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  window.addEventListener('focus', onVisible)
  emit()
}

export async function tryResume(): Promise<boolean> {
  const ctx = ctxRef
  if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return ctx?.state === 'running'
  try {
    await ctx.resume()
  } catch {
    /* needs a tap */
  }
  emit()
  return (ctx.state as string) === 'running'
}

const getState = (): AudioRunState => (ctxRef ? (ctxRef.state as AudioRunState) : 'none')
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useAudioRunState(): AudioRunState {
  return useSyncExternalStore(subscribe, getState, getState)
}

/**
 * Keeps the screen on while music plays, so the phone does not lock and stop
 * the set (iOS pauses web audio when the screen locks). Uses the Screen Wake
 * Lock API where the browser has it (Safari 16.4+, Chrome, Edge).
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockSentinel> } }).wakeLock
    if (!active || !wl) return
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false
    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return
      try {
        const s = await wl.request('screen')
        if (cancelled) void s.release()
        else sentinel = s
      } catch {
        /* refused (low battery mode, or not allowed): the app still works */
      }
    }
    // The browser drops the lock when the page is hidden; take it again on return.
    const onVisible = () => void acquire()
    document.addEventListener('visibilitychange', onVisible)
    void acquire()
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      void sentinel?.release()
      sentinel = null
    }
  }, [active])
}

interface WakeLockSentinel {
  released: boolean
  release: () => Promise<void>
}
