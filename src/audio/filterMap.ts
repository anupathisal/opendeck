/**
 * One-knob filter: -1..0 sweeps a low-pass down, 0..1 sweeps a high-pass up.
 * Within +/-0.02 of centre the filter is off.
 */
export interface FilterSetting {
  type: 'off' | 'lowpass' | 'highpass'
  frequency: number
}

const MIN_HZ = 40
const MAX_HZ = 20000

export function mapFilterKnob(v: number): FilterSetting {
  const x = Math.min(1, Math.max(-1, v))
  if (Math.abs(x) < 0.02) return { type: 'off', frequency: MAX_HZ }
  const ratio = MAX_HZ / MIN_HZ
  if (x < 0) {
    // -0.02 -> 20 kHz, -1 -> 40 Hz (exponential)
    const t = (Math.abs(x) - 0.02) / 0.98
    return { type: 'lowpass', frequency: MAX_HZ / Math.pow(ratio, t) }
  }
  const t = (x - 0.02) / 0.98
  return { type: 'highpass', frequency: MIN_HZ * Math.pow(ratio, t) }
}
