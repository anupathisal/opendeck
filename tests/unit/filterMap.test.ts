import { describe, expect, it } from 'vitest'
import { mapFilterKnob } from '../../src/audio/filterMap'

describe('mapFilterKnob', () => {
  it('is off around the centre', () => {
    expect(mapFilterKnob(0).type).toBe('off')
    expect(mapFilterKnob(0.01).type).toBe('off')
  })
  it('turning left is a low-pass that closes towards 40 Hz', () => {
    expect(mapFilterKnob(-0.03).type).toBe('lowpass')
    expect(mapFilterKnob(-0.03).frequency).toBeGreaterThan(15000)
    expect(mapFilterKnob(-1).frequency).toBeCloseTo(40)
    expect(mapFilterKnob(-0.5).frequency).toBeLessThan(mapFilterKnob(-0.2).frequency)
  })
  it('turning right is a high-pass that opens towards 20 kHz', () => {
    expect(mapFilterKnob(0.03).type).toBe('highpass')
    expect(mapFilterKnob(0.03).frequency).toBeLessThan(60)
    expect(mapFilterKnob(1).frequency).toBeCloseTo(20000)
  })
})
