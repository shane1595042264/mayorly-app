import { describe, expect, it } from 'vitest'
import { leadWord, precedents } from './precedent'

const ledgers = [{ id: 'p', code: 'PRO' }, { id: 'c', code: 'CAR' }] as never
const e = (title: string, ledgerId: string | null, createdAt: number) => ({ title, ledgerId, createdAt }) as never

describe('precedents', () => {
  it('reads the first word that names something', () => {
    expect(leadWord('IEM 12/8')).toBe('iem')
    expect(leadWord('report, 11/17')).toBe('report')
    expect(leadWord('12/8 standup')).toBeNull()
    expect(leadWord('a')).toBeNull()
  })

  it('shows where earlier lines with the same first word went, newest first', () => {
    const entries = [e('prep for IEM', 'c', 1), e('IEM 12/6', 'p', 2), e('iem 12/7', 'p', 3), e('IEM 12/8', null, 4), e('gym', 'p', 5)]
    expect(precedents(['IEM 12/8'], entries, ledgers)).toEqual(['"iem 12/7" is in PRO', '"IEM 12/6" is in PRO'])
  })

  it('keeps at most three per word and skips ledgers that are gone', () => {
    const entries = [1, 2, 3, 4].map((n) => e(`report ${n}`, 'p', n)).concat(e('report 9', 'gone', 9))
    expect(precedents(['report 5'], entries, ledgers)).toEqual(['"report 4" is in PRO', '"report 3" is in PRO', '"report 2" is in PRO'])
  })
})
