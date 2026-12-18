import { describe, expect, it } from 'vitest'
import { camelot, compatibleCamelot, estimateKey, MIN_KEY_CONFIDENCE, shortKeyName } from '../../src/analysis/key'
import { chords, drumLoop, rng, SR, triad } from './synth'

describe('estimateKey', () => {
  it.each([
    ['C major', '8B', [triad('C'), triad('F'), triad('G'), triad('C')]],
    ['G major', '9B', [triad('G'), triad('C'), triad('D'), triad('G')]],
    ['Eb major', '5B', [triad('D#'), triad('G#'), triad('A#'), triad('D#')]],
    ['A minor', '8A', [triad('A', true), triad('D', true), triad('E'), triad('A', true)]],
    ['D minor', '7A', [triad('D', true), triad('G', true), triad('A'), triad('D', true)]],
    ['F# minor', '11A', [triad('F#', true), triad('B', true), triad('C#'), triad('F#', true)]],
  ])('%s progression is detected as %s', (name, code, prog) => {
    const k = estimateKey(chords(prog as number[][], 1.5, 3), SR)
    expect(k?.name).toBe(name)
    expect(k?.camelot).toBe(code)
  })
  it('finds the key under a drum loop', () => {
    const d = drumLoop(126, 20, 0.1)
    const c = chords([triad('A', true), triad('D', true), triad('E'), triad('A', true)], 1.9, 3)
    for (let i = 0; i < Math.min(d.length, c.length); i++) d[i] = 0.7 * d[i] + 0.8 * c[i]
    const k = estimateKey(d, SR)!
    expect(k.name).toBe('A minor')
    expect(k.confidence).toBeGreaterThan(MIN_KEY_CONFIDENCE)
  })
  it('reports no clear key for drums alone or noise', () => {
    expect(estimateKey(drumLoop(124, 20), SR)!.confidence).toBeLessThan(MIN_KEY_CONFIDENCE)
    const r = rng(3)
    expect(estimateKey(new Float32Array(SR * 10).map(() => r() * 2 - 1), SR)!.confidence).toBeLessThan(MIN_KEY_CONFIDENCE)
  })
  it('returns null for silence', () => {
    expect(estimateKey(new Float32Array(SR * 3), SR)).toBeNull()
  })
})

describe('Camelot codes', () => {
  it('maps the whole wheel', () => {
    expect(camelot(0, 'major')).toBe('8B')
    expect(camelot(7, 'major')).toBe('9B')
    expect(camelot(5, 'major')).toBe('7B')
    expect(camelot(11, 'major')).toBe('1B')
    expect(camelot(9, 'minor')).toBe('8A')
    expect(camelot(8, 'minor')).toBe('1A')
    expect(camelot(4, 'minor')).toBe('9A')
    const all = new Set<string>()
    for (let t = 0; t < 12; t++) { all.add(camelot(t, 'major')); all.add(camelot(t, 'minor')) }
    expect(all.size).toBe(24)
  })
  it('lists compatible keys, wrapping 12 to 1', () => {
    expect(compatibleCamelot('12A').sort()).toEqual(['11A', '12A', '12B', '1A'].sort())
    expect(compatibleCamelot('bad')).toEqual([])
  })
  it('short names', () => {
    expect(shortKeyName(9, 'minor')).toBe('Am')
    expect(shortKeyName(3, 'major')).toBe('Eb')
  })
})
