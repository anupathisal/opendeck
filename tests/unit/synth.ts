/** Deterministic synthetic music for analysis tests. */
export const SR = 44100

export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Kick on every beat, hat on off-beats, quiet noise bed. */
export function drumLoop(bpm: number, seconds: number, firstBeat = 0, seed = 1): Float32Array {
  const n = Math.round(seconds * SR)
  const out = new Float32Array(n)
  const r = rng(seed)
  for (let i = 0; i < n; i++) out[i] = (r() * 2 - 1) * 0.02
  const period = 60 / bpm
  for (let k = 0; ; k++) {
    const t = firstBeat + k * period
    if (t >= seconds) break
    const s0 = Math.round(t * SR)
    // Kick: pitch-dropping sine with fast decay.
    for (let i = 0; i < 0.25 * SR && s0 + i < n; i++) {
      const tt = i / SR
      const f = 50 + 100 * Math.exp(-tt * 30)
      out[s0 + i] += 0.8 * Math.exp(-tt * 12) * Math.sin(2 * Math.PI * f * tt)
    }
    // Hat on the off-beat.
    const h0 = Math.round((t + period / 2) * SR)
    for (let i = 0; i < 0.04 * SR && h0 + i < n; i++) out[h0 + i] += 0.15 * Math.exp(-(i / SR) * 120) * (r() * 2 - 1)
  }
  return out
}

/** Single-sample clicks every beat. */
export function clickTrack(bpm: number, seconds: number, firstBeat = 0): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR))
  for (let k = 0; ; k++) {
    const t = firstBeat + (k * 60) / bpm
    const i = Math.round(t * SR)
    if (i >= out.length) break
    for (let j = 0; j < 40 && i + j < out.length; j++) out[i + j] = Math.exp(-j / 8) * (j % 2 ? -1 : 1)
  }
  return out
}

const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 } as const
const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

/** Plays chords (each a list of MIDI notes) for `each` seconds, with harmonics. */
export function chords(progression: number[][], each: number, repeats = 4): Float32Array {
  const total = progression.length * each * repeats
  const out = new Float32Array(Math.round(total * SR))
  let t0 = 0
  for (let r = 0; r < repeats; r++) {
    for (const chord of progression) {
      const s0 = Math.round(t0 * SR), len = Math.round(each * SR)
      for (const m of chord) {
        const f = midiHz(m)
        for (let h = 1; h <= 4; h++) {
          const a = 0.12 / h
          for (let i = 0; i < len && s0 + i < out.length; i++) {
            const env = Math.min(1, i / 400) * Math.min(1, (len - i) / 400)
            out[s0 + i] += a * env * Math.sin((2 * Math.PI * f * h * i) / SR)
          }
        }
      }
      t0 += each
    }
  }
  return out
}

/** Triad on a root note name; minor if `minor`. Octave 4 (C4 = 60). */
export function triad(root: keyof typeof NOTE, minor = false, octave = 4): number[] {
  const r = 12 * (octave + 1) + NOTE[root]
  return [r - 12, r, r + (minor ? 3 : 4), r + 7]
}
