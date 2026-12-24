import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** An AudioContext that only says what was asked of it. Its state follows a moment later, as a real one's does. */
class Ctx {
  static made: Ctx[] = []
  state = 'running'
  asked: string[] = []
  currentTime = 0
  sampleRate = 48_000
  destination = {}
  constructor() {
    Ctx.made.push(this)
  }
  suspend() {
    this.asked.push('suspend')
    return Promise.resolve().then(() => void (this.state = 'suspended'))
  }
  resume() {
    this.asked.push('resume')
    return Promise.resolve().then(() => void (this.state = 'running'))
  }
}

describe('the sound rests while nothing plays', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetModules()
    Ctx.made = []
    vi.stubGlobal('AudioContext', Ctx)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const load = () => import('./sfx')

  it('half a minute after the last cue, and the next one wakes it', async () => {
    const { ac } = await load()
    const a = ac() as unknown as Ctx
    await vi.advanceTimersByTimeAsync(20_000)
    ac()
    await vi.advanceTimersByTimeAsync(29_000)
    expect(a.asked).toEqual([])
    await vi.advanceTimersByTimeAsync(1_000)
    expect([a.asked, a.state]).toEqual([['suspend'], 'suspended'])
    ac()
    await vi.advanceTimersByTimeAsync(0)
    expect([a.asked, a.state]).toEqual([['suspend', 'resume'], 'running'])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(a.state).toBe('suspended')
    expect(Ctx.made).toHaveLength(1)
  })

  it('a cue that comes as it is going to rest is heard', async () => {
    const { ac } = await load()
    const a = ac() as unknown as Ctx
    vi.advanceTimersByTime(30_000)
    expect([a.asked, a.state]).toEqual([['suspend'], 'running'])
    ac()
    await vi.advanceTimersByTimeAsync(0)
    expect([a.asked, a.state]).toEqual([['suspend', 'resume'], 'running'])
  })

  it('one made ahead of the first cue rests too', async () => {
    const { warmAudio } = await load()
    warmAudio()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(Ctx.made).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(Ctx.made[0].state).toBe('suspended')
  })
})
