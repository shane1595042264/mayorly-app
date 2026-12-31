import { describe, expect, it, vi } from 'vitest'
vi.mock('./account', () => ({ onSessionToken: vi.fn(), sessionToken: () => null }))
vi.mock('./platform', () => ({ API_URL: '', native: false, platformName: 'web' }))
import { watchInstalled, watchLink } from './watch'

describe('a watch sign-in', () => {
  it('sends a code only to an installed watch asking for one', async () => {
    const port = { status: vi.fn(async () => ({ installed: true, needsSignIn: true })), deliver: vi.fn(async () => {}), forget: vi.fn(async () => {}) }
    const make = vi.fn(async () => 'ABCD1234')
    const link = watchLink(port, () => 'phone-token', make)
    await link.ask()
    expect(make).toHaveBeenCalledWith('phone-token')
    expect(port.deliver).toHaveBeenCalledWith({ code: 'ABCD1234' })
    port.status.mockResolvedValue({ installed: false, needsSignIn: true })
    await link.ask()
    expect(make).toHaveBeenCalledTimes(1)
  })
  it('never delivers a code after sign-out, nor asks twice while one is coming', async () => {
    let token: string | null = 'old'
    let resolve!: (s: string) => void
    const port = { status: async () => ({ installed: true, needsSignIn: true }), deliver: vi.fn(async () => {}), forget: vi.fn(async () => {}) }
    const make = vi.fn(() => new Promise<string>((r) => { resolve = r }))
    const link = watchLink(port, () => token, make)
    const pending = link.ask()
    await Promise.resolve()
    await link.ask()
    token = null
    await link.forget()
    resolve('ABCD1234')
    await pending
    expect(make).toHaveBeenCalledTimes(1)
    expect(port.deliver).not.toHaveBeenCalled()
    expect(port.forget).toHaveBeenCalledOnce()
  })
})

it('requires a positive installation status for watch news, regardless of sign-in', async () => {
  for (const installed of [true, false]) {
    expect(await watchInstalled({ status: async () => ({ installed, needsSignIn: true }) })).toBe(installed)
  }
  expect(await watchInstalled({ status: async () => { throw new Error('Unavailable') } })).toBe(false)
})
