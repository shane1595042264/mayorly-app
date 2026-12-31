import { describe, expect, it } from 'vitest'
import { dayLine, dollars, fillDays, HOUSE_BILLING_URL, sampleAdminCosts, shortDay } from './admin'

describe('admin cost helpers', () => {
  it('formats millionths of a dollar cleanly', () => {
    expect(dollars(0)).toBe('$0.00')
    expect(dollars(-500)).toBe('$0.00')
    expect(dollars(Number.NaN)).toBe('$0.00')
    expect(dollars(1)).toBe('under $0.01')
    expect(dollars(4_999)).toBe('under $0.01')
    expect(dollars(5_000)).toBe('$0.01')
    expect(dollars(30_000)).toBe('$0.03')
    expect(dollars(12_400_000)).toBe('$12.40')
    expect(dollars(1_204_500_000)).toBe('$1,204.50')
    expect(dollars(99_999_995_000)).toBe('$100,000.00')
  })

  it('formats UTC dates without local time zone shift', () => {
    expect(shortDay('2026-12-30')).toBe('Dec 30')
    expect(shortDay('2026-01-05')).toBe('Jan 5')
    expect(dayLine({ day: '2026-12-30', micro: 20_000, uses: 14 })).toBe('Dec 30: $0.02, 14 answers')
    expect(dayLine({ day: '2026-12-31', micro: 3_000, uses: 1 })).toBe('Dec 31: under $0.01, 1 answer')
    expect(dayLine({ day: '2026-12-02', micro: 0, uses: 0 })).toBe('Dec 2: $0.00, 0 answers')
  })

  it('fills missing UTC days up to today, oldest first', () => {
    const now = Date.UTC(2026, 11, 31, 23, 30, 0)
    const filled = fillDays([
      { day: '2026-12-30', micro: 20_000, uses: 14 },
      { day: '2026-12-02', micro: 10_000, uses: 5 },
      { day: '2026-11-30', micro: 99_000, uses: 50 },
    ], 30, now)
    expect(filled).toHaveLength(30)
    expect(filled[0]).toEqual({ day: '2026-12-02', micro: 10_000, uses: 5 })
    expect(filled[28]).toEqual({ day: '2026-12-30', micro: 20_000, uses: 14 })
    expect(filled[29]).toEqual({ day: '2026-12-31', micro: 0, uses: 0 })
    expect(filled.filter((d) => d.uses === 0)).toHaveLength(28)
    expect(fillDays([], 14, now).map((d) => d.day)).toEqual([
      '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24',
      '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
    ])
  })

  it('has billing pages for all four providers and consistent sample data', () => {
    expect(HOUSE_BILLING_URL).toEqual({
      gemini: 'https://aistudio.google.com/usage',
      openai: 'https://platform.openai.com/usage',
      anthropic: 'https://platform.claude.com/usage',
      xai: 'https://console.x.ai',
    })
    const sample = sampleAdminCosts(Date.UTC(2026, 11, 31, 18, 0, 0))
    expect(sample.provider).toBe('gemini')
    expect(sample.premium.paying).toBe(3)
    expect(sample.days.at(-1)?.day).toBe('2026-12-31')
    expect(sample.by.reduce((n, r) => n + r.micro, 0)).toBe(sample.month.micro)
    expect(sample.who.reduce((n, r) => n + r.micro, 0)).toBe(sample.month.micro)
  })
})
