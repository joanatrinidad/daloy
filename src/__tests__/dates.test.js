import { describe, expect, it } from 'vitest'
import { formatFullTime, formatWhen } from '../dates'

// Local times, so the tests read the same in any time zone
const NOW = new Date(2026, 11, 18, 15, 50)
const at = (...parts) => new Date(...parts).toISOString()

describe('formatWhen', () => {
  it('says "ngayon lang" for under a minute, and for a clock a little behind', () => {
    expect(formatWhen(at(2026, 11, 18, 15, 49, 30), NOW)).toBe('ngayon lang')
    expect(formatWhen(at(2026, 11, 18, 15, 50, 20), NOW)).toBe('ngayon lang')
  })

  it('counts minutes for the last hour', () => {
    expect(formatWhen(at(2026, 11, 18, 15, 49), NOW)).toBe('1 minuto ang nakalipas')
    expect(formatWhen(at(2026, 11, 18, 14, 51), NOW)).toBe('59 minuto ang nakalipas')
  })

  it('counts hours for earlier today', () => {
    expect(formatWhen(at(2026, 11, 18, 12, 30), NOW)).toBe('3 oras ang nakalipas')
    expect(formatWhen(at(2026, 11, 18, 0, 5), NOW)).toBe('15 oras ang nakalipas')
  })

  it('says "kahapon" for yesterday, even under a day ago', () => {
    expect(formatWhen(at(2026, 11, 17, 23, 0), NOW)).toBe('kahapon')
    expect(formatWhen(at(2026, 11, 17, 8, 0), NOW)).toBe('kahapon')
  })

  it('gives the date and time before that, with the year only when it is another year', () => {
    expect(formatWhen(at(2026, 11, 10, 15, 5), NOW)).toBe('Dis 10, 3:05 PM')
    expect(formatWhen(at(2025, 11, 31, 9, 0), NOW)).toBe('Dis 31, 2025, 9:00 AM')
  })

  it('counts yesterday across the start of a month', () => {
    expect(formatWhen(at(2026, 10, 30, 20, 0), new Date(2026, 11, 1, 9, 0))).toBe('kahapon')
  })
})

describe('formatFullTime', () => {
  it('gives the full date and time in Filipino', () => {
    expect(formatFullTime(at(2026, 11, 18, 15, 50))).toBe('Disyembre 18, 2026 nang 3:50 PM')
  })
})
