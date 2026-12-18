/**
 * Beat sync maths: match one deck's tempo to the other and line up the beats.
 * Pure functions, so they are unit tested directly.
 */
export interface BeatGrid {
  bpm: number
  firstBeat: number
}

/** Tempo ranges (±%) the tempo slider offers, smallest first. */
export const TEMPO_RANGES = [4, 8, 16, 50]

/**
 * Tempo change (%) that makes the slave's BPM equal the master's playing BPM.
 * Half and double time are allowed (a 70 BPM track syncs to 140 at 2x), and
 * the smallest change wins. `multiple` is how many slave beats fit one master beat.
 */
export function syncTempo(slaveBpm: number, masterPlayingBpm: number): { pct: number; multiple: number } {
  let best = { pct: Infinity, multiple: 1 }
  for (const multiple of [1, 0.5, 2]) {
    const pct = ((masterPlayingBpm * multiple) / slaveBpm - 1) * 100
    if (Math.abs(pct) < Math.abs(best.pct) - 1e-9) best = { pct, multiple }
  }
  return best
}

/** Smallest slider range that can reach `pct`, keeping the current one if it fits; null if none can. */
export function rangeFor(pct: number, current: number): number | null {
  if (Math.abs(pct) <= current) return current
  return TEMPO_RANGES.find((r) => Math.abs(pct) <= r) ?? null
}

/** Position in beats since the grid's first beat (fractional). */
export function beatsAt(pos: number, grid: BeatGrid): number {
  return (pos - grid.firstBeat) / (60 / grid.bpm)
}

const frac = (x: number) => x - Math.floor(x)

/**
 * Seconds of slave track time to jump so its beats land on the master's beats,
 * always the shorter way (less than half a beat either side).
 */
export function phaseCorrection(masterPos: number, master: BeatGrid, slavePos: number, slave: BeatGrid, multiple = 1): number {
  const target = frac(beatsAt(masterPos, master) * multiple)
  let delta = target - frac(beatsAt(slavePos, slave))
  if (delta >= 0.5) delta -= 1
  if (delta < -0.5) delta += 1
  return delta * (60 / slave.bpm)
}

/** Phase difference in milliseconds of master time (positive: slave is ahead). */
export function phaseErrorMs(masterPos: number, master: BeatGrid, masterRate: number, slavePos: number, slave: BeatGrid, multiple = 1): number {
  const corr = phaseCorrection(masterPos, master, slavePos, slave, multiple)
  const slaveBeatsSec = 60 / slave.bpm
  const masterBeatReal = 60 / master.bpm / masterRate
  return (-corr / slaveBeatsSec) * (masterBeatReal / multiple) * 1000
}

/** The deck operations alignment needs (DeckPlayer satisfies this). */
export interface Seekable {
  readonly position: number
  /** Position at a given audio-clock time, so two decks can be read at the same instant. */
  positionAt?(ctxTime: number): number
  readonly duration: number
  seek(seconds: number): void
}

/** Jumps the slave by less than half a beat so its beats line up with the master's. Returns the jump in seconds. */
export function alignBeats(master: Seekable, masterGrid: BeatGrid, slave: Seekable, slaveGrid: BeatGrid, multiple = 1, now?: number): number {
  const at = (d: Seekable) => (now !== undefined && d.positionAt ? d.positionAt(now) : d.position)
  const pos = at(slave)
  let corr = phaseCorrection(at(master), masterGrid, pos, slaveGrid, multiple)
  const beat = 60 / slaveGrid.bpm
  if (pos + corr < 0) corr += beat
  if (pos + corr >= slave.duration) return 0
  // The offset between the decks does not change while both play, so apply the jump to the latest position.
  if (Math.abs(corr) > 1e-5) slave.seek(slave.position + corr)
  return corr
}
