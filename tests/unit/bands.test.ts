import { describe, expect, it } from 'vitest'
import { bandWaveform } from '../../src/analysis/bands'
import { SR } from './synth'

const tone = (hz: number, s = 1) => Float32Array.from({ length: SR * s }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / SR))
const mean = (a: Float32Array) => a.reduce((x, y) => x + y, 0) / a.length
const concat = (...xs: Float32Array[]) => { const o = new Float32Array(xs.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of xs) { o.set(x, p); p += x.length } return o }

describe('bandWaveform', () => {
  it('produces buckets at the requested rate', () => {
    const b = bandWaveform(tone(100, 2), SR, 100)
    expect(b.low.length).toBe(200)
  })
  it('puts a bass tone in the low band and a hiss tone in the high band', () => {
    const b = bandWaveform(concat(tone(60), tone(8000)), SR, 100)
    const first = (a: Float32Array) => mean(a.slice(20, 90))
    const second = (a: Float32Array) => mean(a.slice(120, 190))
    expect(first(b.low)).toBeGreaterThan(5 * first(b.high))
    expect(second(b.high)).toBeGreaterThan(5 * second(b.low))
  })
})
