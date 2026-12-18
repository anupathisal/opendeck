/** Beat-grid maths shared by the waveform, sync and Automix. */
export interface BeatGrid {
  bpm: number
  firstBeat: number
}

export const beatPeriod = (g: BeatGrid) => 60 / g.bpm

/** Beat index (fractional) at a track time. Beat 0 is the grid's first beat. */
export function beatAt(g: BeatGrid, t: number): number {
  return (t - g.firstBeat) / beatPeriod(g)
}

export function timeOfBeat(g: BeatGrid, beat: number): number {
  return g.firstBeat + beat * beatPeriod(g)
}

/** Beat times inside [from, to]. */
export function beatsInRange(g: BeatGrid, from: number, to: number): { beat: number; time: number }[] {
  if (!(g.bpm > 0)) return []
  const out: { beat: number; time: number }[] = []
  for (let b = Math.ceil(beatAt(g, from)) || 0; ; b++) {
    const t = timeOfBeat(g, b)
    if (t > to) break
    out.push({ beat: b, time: t })
  }
  return out
}

/** Grid whose beat lands exactly on time t, keeping the BPM. firstBeat stays within one period. */
export function anchorGridAt(g: BeatGrid, t: number): BeatGrid {
  const p = beatPeriod(g)
  return { bpm: g.bpm, firstBeat: ((t % p) + p) % p }
}

/** Shifts the grid by `seconds`, wrapped into one period. */
export function nudgeGrid(g: BeatGrid, seconds: number): BeatGrid {
  const p = beatPeriod(g)
  return { bpm: g.bpm, firstBeat: (((g.firstBeat + seconds) % p) + p) % p }
}

/** Changes the BPM while keeping the beat nearest to `pivot` in place. */
export function rescaleGrid(g: BeatGrid, bpm: number, pivot: number): BeatGrid {
  const beat = Math.round(beatAt(g, pivot))
  const anchor = timeOfBeat(g, beat)
  return anchorGridAt({ bpm, firstBeat: 0 }, anchor)
}
