import { describe, expect, it, vi } from 'vitest'
import { addressOf, limited, type Counts } from './limits.js'

const from = (headers: Record<string, string>) => addressOf({ req: { header: (n) => headers[n] } })

describe('where a request is from', () => {
  it('is what Railway saw, and what the client wrote only where nothing else is known', () => {
    expect(from({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1, 203.0.113.7' })).toBe('203.0.113.7')
    expect(from({ 'x-forwarded-for': '198.51.100.1, 100.64.0.3' })).toBe('198.51.100.1')
    expect(from({})).toBe('local')
  })

  it('is never one of the hops on the way, which everybody comes through', () => {
    for (const hop of ['100.64.0.3', '100.127.9.9', '10.1.2.3', '172.20.0.1', '192.168.1.1', '127.0.0.1', '::1', 'fd12::1']) expect(from({ 'x-real-ip': hop, 'x-forwarded-for': '198.51.100.1' })).toBe('198.51.100.1')
    // These only look like one.
    for (const real of ['100.63.0.1', '100.128.0.1', '172.32.0.1', '11.0.0.1']) expect(from({ 'x-real-ip': real, 'x-forwarded-for': '198.51.100.1' })).toBe(real)
  })

  it('is the home and not the address, of which it has more than anybody can count', () => {
    const one = from({ 'x-real-ip': '2001:db8:1:2:3:4:5:6' })
    expect(one).toBe('2001:db8:1:2::')
    expect([from({ 'x-real-ip': '2001:0DB8:0001:0002::9' }), from({ 'x-real-ip': '2001:db8:1:2:ffff::' })]).toEqual([one, one])
    expect(from({ 'x-real-ip': '2001:db8:1:3::9' })).not.toBe(one)
    expect(from({ 'x-real-ip': '2001:db8::9' })).toBe('2001:db8:0:0::')
    expect(from({ 'x-real-ip': '::ffff:203.0.113.7' })).toBe('::ffff:203.0.113.7')
  })
})

describe('how often one may knock', () => {
  it('is so many times in a while, and again after it', () => {
    vi.useFakeTimers({ now: 1_000 })
    const table: Counts = new Map()
    expect([1, 2, 3].map(() => limited('a', table, 2, 1_000))).toEqual([false, false, true])
    expect(limited('b', table, 2, 1_000)).toBe(false)
    vi.setSystemTime(2_001)
    expect(limited('a', table, 2, 1_000)).toBe(false)
    vi.useRealTimers()
  })
})
