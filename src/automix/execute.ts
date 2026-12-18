/**
 * Schedules a planned transition on the engine, sample-accurately: the
 * incoming deck starts at an exact audio-clock time on the outgoing deck's
 * beat, the crossfader and the bass swap are automated on the audio thread,
 * so the mix stays tight even if the page is busy.
 */
import type { AudioEngine, DeckId } from '../audio/engine'
import type { TransitionPlan } from './plan'

export interface ScheduledMix {
  outId: DeckId
  inId: DeckId
  /** Context times of the mix. */
  start: number
  end: number
  plan: TransitionPlan
}

export interface ScheduleOptions {
  /** Outgoing BPM grid, used to land a late start on the next beat. */
  outGrid?: { bpm: number; firstBeat: number }
  /** User's low EQ (dB) per deck, restored by the swap. */
  userLow?: Record<DeckId, number>
  /** Minimum time from now before anything starts. */
  lead?: number
}

export function scheduleTransition(engine: AudioEngine, outId: DeckId, inId: DeckId, plan: TransitionPlan, opt: ScheduleOptions = {}): ScheduledMix {
  const ctx = engine.ctx
  const out = engine.decks[outId]
  const inc = engine.decks[inId]
  // Read the clock once: it can step between reads, which would shift the start.
  const now = ctx.currentTime
  const outPos = out.positionAt(now)
  const lead = opt.lead ?? 0.06
  const rate = out.rate > 0 ? out.rate : 1

  // Outgoing track time at which to start: the plan's point, or the next beat if we are late.
  let at = plan.outStart
  const earliest = outPos + lead * rate
  if (at < earliest) {
    const g = opt.outGrid
    if (g && g.bpm > 0 && plan.beats > 0) {
      const p = 60 / g.bpm
      at = g.firstBeat + Math.ceil((earliest - g.firstBeat) / p) * p
    } else {
      at = earliest
    }
  }
  const start = now + (at - outPos) / rate
  const duration = Math.max(0.05, (plan.outEnd - plan.outStart) / rate)

  inc.seek(plan.inStart)
  inc.play(start)

  const from = outId === 'A' ? 0 : 1
  engine.automateCrossfader(from, 1 - from, start, duration)

  if (plan.bassSwap) {
    const low = opt.userLow ?? { A: 0, B: 0 }
    const sOut = engine.channels[outId]
    const sIn = engine.channels[inId]
    sIn.scheduleEq('low', -40, now, 0.005)
    const mid = start + duration / 2
    sOut.scheduleEq('low', -40, mid, 0.08)
    sIn.scheduleEq('low', low[inId], mid, 0.08)
  }
  return { outId, inId, start, end: start + duration, plan }
}
