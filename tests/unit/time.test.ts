import { describe, expect, it } from 'vitest'
import { formatTime } from '../../src/lib/time'

describe('formatTime', () => {
  it('formats minutes, seconds and tenths', () => {
    expect(formatTime(0)).toBe('0:00.0')
    expect(formatTime(5.27)).toBe('0:05.2')
    expect(formatTime(65.99)).toBe('1:05.9')
    expect(formatTime(600)).toBe('10:00.0')
  })
  it('shows a minus for remaining time', () => {
    expect(formatTime(-12.3)).toBe('-0:12.3')
  })
  it('handles non-finite values', () => {
    expect(formatTime(NaN)).toBe('--:--.-')
    expect(formatTime(Infinity)).toBe('--:--.-')
  })
})
