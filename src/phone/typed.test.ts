import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => {
  const m = new Map<string, string>()
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
  Object.assign(globalThis, { localStorage: s })
  return m
})
vi.mock('./platform', () => ({ native: true }))
beforeEach(() => { store.clear(); vi.resetModules() })

/** Mayorly started again: the same phone, a new page. */
const again = async () => { vi.resetModules(); return { ...(await import('./typed')), ...(await import('../renderer/src/lib/useDraft')) } }

describe('a line that is not in the account yet', () => {
  it('is there after iOS has ended the page, and only once', async () => {
    const one = await again()
    const ferns = one.reading('water the ferns')
    one.reading('book the dentist')
    ferns()
    const two = await again()
    expect(two.leftOver().map((l) => l.text)).toEqual(['book the dentist'])
    expect(two.leftOver()).toEqual([])
    expect(store.size).toBe(0)
  })
  it('half written comes back into its box for an hour', async () => {
    const one = await again()
    one.keepTyped('call the plum')
    const two = await again()
    expect([two.leftOver(), two.draftOf('capture')]).toEqual([[], 'call the plum'])
    const three = await again()
    three.leftOver(Date.now() + 61 * 60_000)
    expect([three.draftOf('capture'), store.size]).toEqual([null, 0])
  })
  it('keeps which words of it are meant as they are written', async () => {
    const one = await again()
    one.reading('finish the friday report', ['friday'])
    expect((await again()).leftOver()).toMatchObject([{ text: 'finish the friday report', asIs: ['friday'] }])
  })
  it('added leaves nothing behind', async () => {
    const one = await again()
    one.keepTyped('call the plumber')
    one.keepTyped('')
    expect(store.size).toBe(0)
  })
  it('spoiled on the phone is no line, and no failure', async () => {
    store.set('mayorly.typed', '{"draft":7,"lines":[{"id":1},{"text":"  "},{"id":3,"text":"mend the fence"}]}')
    expect((await again()).leftOver().map((l) => l.text)).toEqual(['mend the fence'])
    store.set('mayorly.typed', 'not json')
    expect((await again()).leftOver()).toEqual([])
  })
})
