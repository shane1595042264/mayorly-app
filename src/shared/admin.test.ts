import { describe, expect, it } from 'vitest'
import { dayLine, dollars, figure, fillDays, HOUSE_BILLING_URL, keyCostOf, keyCostWords, sampleAdminCosts, shortDay, type KeyCost } from './admin'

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

  it('has a number short enough to stand under the tomato, to the cent', () => {
    expect([0, 1, 4_999, 5_000, 30_000, 12_400_000, 999_990_000].map(figure)).toEqual(['$0.00', '<$0.01', '<$0.01', '$0.01', '$0.03', '$12.40', '$999.99'])
    expect([999_995_000, 1_204_500_000, 99_999_995_000].map(figure)).toEqual(['$1,000', '$1,205', '$100,000'])
  })

  it('says what the key has cost, and of that what is new, each only where it says something', () => {
    const k = (total: number, month: number, today: number, more: Partial<KeyCost> = {}): KeyCost =>
      ({ total: { micro: total, uses: 326 }, month: { micro: month, uses: 1 }, today: { micro: today, uses: 1 }, since: '2026-12-01', wrong: null, ...more })
    expect(keyCostWords(k(130_000, 20_000, 1_000))).toBe("Mayorly's AI key: $0.13 so far, 326 answers since Dec 1. Of that, $0.02 this month and under $0.01 today.")
    expect(keyCostWords(k(130_000, 20_000, 0))).toBe("Mayorly's AI key: $0.13 so far, 326 answers since Dec 1. Of that, $0.02 this month.")
    // The first month is all there is, and on the first of a month today is.
    expect(keyCostWords(k(130_000, 130_000, 10_000))).toBe("Mayorly's AI key: $0.13 so far, 326 answers since Dec 1. Of that, $0.01 today.")
    expect(keyCostWords(k(130_000, 10_000, 10_000))).toBe("Mayorly's AI key: $0.13 so far, 326 answers since Dec 1. Of that, $0.01 today.")
    expect(keyCostWords(k(130_000, 0, 0))).toBe("Mayorly's AI key: $0.13 so far, 326 answers since Dec 1.")
    expect(keyCostWords(k(0, 0, 0, { total: { micro: 0, uses: 0 }, since: null }))).toBe("Mayorly's AI key: $0.00 so far, 0 answers.")
    expect(keyCostWords(k(130_000, 0, 0, { wrong: 'The key is at a limit just now.' }))).toBe('The key is at a limit just now. It has cost $0.13 so far.')
  })

  it('hands the page under the tomato sums alone, and nothing where there is no key', () => {
    const all = sampleAdminCosts(Date.UTC(2026, 11, 31, 18, 0, 0), 'on', 'refused')
    const k = keyCostOf(all)!
    expect(JSON.stringify(k)).not.toMatch(/@|gemini-/)
    expect([k.total, k.month, k.today]).toEqual([all.total, all.month, all.today])
    expect(k.wrong).toMatch(/refuses this key/)
    expect(keyCostOf({ ...all, key: { is: 'in', said: null } })!.wrong).toBeNull()
    expect(keyCostOf({ ...all, provider: null })).toBeNull()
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
