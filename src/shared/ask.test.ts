import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Answered, AnswerBit, Picture, Question } from './ai/answer'
import { planUnknown } from './ai/plans'
import { askSystem, askWords, FOLLOWS_MS, makeAsks, modelName, somebody, type AskView, type AskWho, type By } from './ask'

const WHO: AskWho = { pick: '', with: 'better', plans: [planUnknown('claude'), planUnknown('chatgpt')], keys: [{ id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6' }], screen: 'off', sees: null, place: 'panel', round: [], by: 'order', next: null }
type Tell = (b: AnswerBit | By) => void
type Call = { q: Question; tell: Tell; signal: AbortSignal; end: (r?: Partial<Answered>) => void; fail: (why: string) => void }

function world(how: { web: boolean; screen: boolean } = { web: true, screen: false }, look: () => Promise<Picture | string> = async () => 'not asked') {
  const calls: Call[] = []
  const shown: AskView[] = []
  const done: [string[], boolean][] = []
  const logged: string[] = []
  const asks = makeAsks({
    now: () => Date.now(), tz: () => 'America/New_York', how: () => how, look, about: () => ({ canSay: true, hears: true, who: WHO, text: 1, sound: false }),
    answer: (q, tell, signal) => new Promise((yes, no) => {
      calls.push({ q, tell, signal, end: (r) => yes({ inputTokens: 10, outputTokens: 5, searches: 0, end: 'whole', model: 'claude-sonnet-5-6', ms: 900, ...r }), fail: (why) => no(new Error(why)) })
      signal.addEventListener('abort', () => no(new Error('aborted')))
    }),
    show: (v) => shown.push(v), done: (p, s) => done.push([p, s]), log: (...a) => logged.push(a.join(' ')),
  })
  const text = (t: string): AnswerBit => ({ kind: 'text', text: t })
  const last = () => shown.at(-1)!.turns.at(-1)!
  return { asks, calls, shown, done, logged, text, last }
}
const tick = () => vi.advanceTimersByTimeAsync(60)

beforeEach(() => void vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 15) }))

describe('asking an AI', () => {
  it('shows the question at once and the answer as it is written', async () => {
    const w = world()
    w.asks.ask('how far is the sun?', null, true)
    expect(w.shown).toHaveLength(1)
    expect(w.last()).toMatchObject({ question: 'How far is the sun?', at: 'asks', answer: '', model: null })
    expect(w.calls[0].q).toMatchObject({ question: 'How far is the sun?', before: [], web: true })
    w.calls[0].tell({ kind: 'by', model: 'claude-sonnet-5-6', by: 'your API key' })
    for (const x of ['\n', 'About **150', ' million', ' km**.']) w.calls[0].tell(w.text(x))
    // Not at every word.
    expect(w.shown).toHaveLength(1)
    await tick()
    expect(w.shown).toHaveLength(2)
    expect(w.last()).toMatchObject({ at: 'writes', answer: 'About **150 million km**.', model: 'Claude Sonnet 5.6' })
    w.calls[0].end()
    await tick()
    expect(w.last()).toMatchObject({ at: 'done', why: null })
    expect(w.done).toEqual([[['About 150 million km.'], true]])
    // What was asked is no business of the log.
    expect(w.logged).toEqual(['answered by claude-sonnet-5-6 on your API key in 900 ms, 10 + 5 tokens'])
  })

  it('looks something up, and says where', async () => {
    const w = world()
    w.asks.ask('who won')
    const c = w.calls[0]
    c.tell(w.text('Let me check.'))
    c.tell({ kind: 'anew' })
    c.tell({ kind: 'looks' })
    await tick()
    expect(w.last()).toMatchObject({ at: 'looks', answer: '' })
    c.tell(w.text('They did.'))
    for (let i = 0; i < 9; i++) c.tell({ kind: 'source', url: `https://a.com/${i}`, title: `${i}` })
    c.tell({ kind: 'shown', html: '<b>chips</b>' })
    c.end({ searches: 1, end: 'long' })
    await tick()
    expect(w.last()).toMatchObject({ answer: 'They did.', html: '<b>chips</b>', why: 'It stops here: the answer got too long' })
    expect(w.last().sources).toHaveLength(6)
    expect(w.done[0][1]).toBe(false)
  })

  it('begins anew with the next one that is asked, and says when an answer is not whole', async () => {
    const w = world()
    w.asks.ask('how do I reset a router', null, true)
    const c = w.calls[0]
    // Told by whether it may look things up, which depends on who is asked.
    expect([c.q.system(true), c.q.system(false)].map((x) => x.includes('You cannot look anything up'))).toEqual([false, true])
    c.tell({ kind: 'by', model: 'claude-sonnet-5-6', by: 'your API key' })
    c.tell(w.text('Let me check.'))
    c.tell({ kind: 'source', url: 'https://a.com', title: 'a' })
    c.tell({ kind: 'by', model: 'gemini-3.8-flash', by: 'your API key' })
    await tick()
    expect(w.last()).toMatchObject({ model: 'Gemini 3.8 Flash', answer: '', sources: [], at: 'asks' })
    for (const [end, why] of [['lost', 'It broke off in the middle'], ['refused', 'It stops here: it would not say more'], ['long', 'It stops here: the answer got too long']] as const) {
      const it = w.calls.at(-1)!
      it.tell(w.text('First unplug the'))
      it.end({ end })
      await tick()
      expect(w.last()).toMatchObject({ answer: 'First unplug the', why })
      expect(w.done.at(-1)).toEqual([['First unplug the', `${why.split(':')[0]}.`], true])
      w.asks.again()
    }
  })

  it('sends the screen along where they have said so, and says why it did not', async () => {
    const picture: Picture = { type: 'image/jpeg', data: 'AAAA' }
    const w = world({ web: true, screen: true }, async () => picture)
    w.asks.ask('what does this mean')
    await tick()
    expect(w.calls[0].q.picture).toEqual(picture)
    expect(w.calls[0].q.system(true)).toContain('The picture is their screen')
    w.calls[0].tell(w.text('An error.'))
    w.calls[0].end()
    await tick()
    expect(w.last()).toMatchObject({ saw: true, answer: 'An error.' })
    // It is for that question alone, and no part of what a window shows or a log says.
    expect(JSON.stringify(w.shown)).not.toContain('AAAA')
    const no = world({ web: true, screen: true }, async () => 'macOS has not allowed Mayorly to see the screen')
    no.asks.ask('what does this mean')
    await tick()
    expect([no.calls[0].q.picture, no.calls[0].q.system(true).includes('no screen'), no.last().saw]).toEqual([null, true, 'macOS has not allowed Mayorly to see the screen'])
    // Closed while the picture is taken: nobody is asked.
    const late = world({ web: true, screen: true }, () => new Promise((r) => setTimeout(() => r(picture), 200)))
    late.asks.ask('what does this mean')
    late.asks.clear()
    await vi.advanceTimersByTimeAsync(400)
    expect(late.calls).toHaveLength(0)
  })

  it('knows whether there is anybody to ask', () => {
    const plan = (is: 'ready' | 'out') => [{ ...planUnknown('claude'), is }]
    expect([somebody(WHO), somebody({ ...WHO, keys: [] }), somebody({ ...WHO, keys: [], plans: plan('ready') }), somebody({ ...WHO, keys: [], plans: plan('out') })]).toEqual([true, false, true, false])
  })

  it('is offered to be read out loud only once there is something a voice can say', async () => {
    const w = world()
    w.asks.ask('how do I list files')
    w.calls[0].tell(w.text('```\nls -la\n```'))
    await tick()
    expect(w.shown.at(-1)!.says).toBe('cannot')
    w.calls[0].end()
    await tick()
    expect([w.shown.at(-1)!.says, w.asks.last()!.pieces, w.done]).toEqual(['cannot', [], [[[], false]]])
    w.asks.ask('and in words')
    w.calls[1].tell(w.text('Type l s.'))
    w.calls[1].end()
    await tick()
    expect(w.shown.at(-1)!.says).toBe('can')
  })

  it('goes on from what was asked just before, and not from what was long ago', async () => {
    const w = world()
    w.asks.ask('how far is the sun', 'how far is the son', true)
    w.calls[0].tell(w.text('Far.'))
    w.calls[0].end()
    await tick()
    vi.advanceTimersByTime(FOLLOWS_MS - 1_000)
    w.asks.ask('and the moon')
    expect(w.calls[1].q.before).toEqual([{ question: 'How far is the sun\n\n(It was also heard as: "How far is the son")', answer: 'Far.' }])
    expect(w.shown.at(-1)!.turns.map((t) => t.question)).toEqual(['How far is the sun', 'And the moon'])
    w.calls[1].tell(w.text('Near.'))
    w.calls[1].end()
    await tick()
    vi.advanceTimersByTime(FOLLOWS_MS + 1_000)
    w.asks.ask('who wrote Dune')
    expect([w.calls[2].q.before, w.shown.at(-1)!.turns.length]).toEqual([[], 1])
  })

  it('leaves off what it is at for the next question', async () => {
    const w = world()
    w.asks.ask('how far is the sum')
    w.asks.ask('how far is the sun')
    expect(w.calls[0].signal.aborted).toBe(true)
    // With nothing written yet that one was only said wrong.
    expect(w.shown.at(-1)!.turns.map((t) => t.question)).toEqual(['How far is the sun'])
    w.calls[1].tell(w.text('It is'))
    w.asks.ask('and the moon')
    expect(w.shown.at(-1)!.turns.map((t) => [t.question, t.answer, t.at])).toEqual([['How far is the sun', 'It is', 'done'], ['And the moon', '', 'asks']])
    // Nothing of the one that was left off comes in any more.
    w.calls[1].tell(w.text(' late'))
    await tick()
    expect(w.shown.at(-1)!.turns[0].answer).toBe('It is')
    expect(w.logged).toEqual([])
  })

  it('says why there is no answer, and asks again', async () => {
    const w = world()
    w.asks.ask('how far is the sun')
    w.calls[0].fail('There is no AI key yet')
    await tick()
    expect(w.last()).toMatchObject({ at: 'done', answer: '', why: 'There is no AI key yet' })
    expect(w.done).toEqual([[['There is no answer. The window says why.'], false]])
    w.asks.again()
    expect(w.last()).toMatchObject({ at: 'asks', why: null })
    w.calls[1].tell(w.text('It is'))
    w.calls[1].fail('No answer in time')
    await tick()
    expect(w.last()).toMatchObject({ answer: 'It is', why: 'It broke off: No answer in time' })
    expect(w.done.at(-1)).toEqual([['It is', 'It broke off.'], false])
  })

  it('is over when it is told to stop, and gone when its window is', async () => {
    const w = world()
    w.asks.ask('explain black holes')
    w.calls[0].tell(w.text('They are'))
    w.asks.stop()
    expect(w.last()).toMatchObject({ answer: 'They are', at: 'done', why: null })
    expect(w.asks.last()).toEqual({ text: 'They are', pieces: ['They are'] })
    w.asks.ask('and white ones')
    const n = w.shown.length
    w.asks.clear()
    await tick()
    expect([w.calls[1].signal.aborted, w.shown.length, w.asks.view().turns, w.asks.last(), w.asks.busy()]).toEqual([true, n, [], null, false])
  })

  it('knows a model by the name its maker gives it', () => {
    for (const [id, name] of [['claude-sonnet-5-6', 'Claude Sonnet 5.6'], ['claude-haiku-4-5-20251001', 'Claude Haiku 4.5'], ['claude-opus-5', 'Claude Opus 5'], ['gemini-3.8-flash', 'Gemini 3.8 Flash'], ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash Lite'], ['gpt-6.2-sol', 'GPT-6.2 Sol'], ['gpt-4o-mini', 'GPT-4o Mini'], ['grok-4.7', 'Grok 4.7'], ['grok-4-1-fast', 'Grok 4.1 Fast'], ['o4-mini', 'o4 Mini']]) expect(modelName(id)).toBe(name)
  })
})

describe('what it is told', () => {
  it('is the day where they are, and whether it may look things up', () => {
    const at = Date.UTC(2026, 11, 25, 3, 5)
    const s = askSystem(at, 'America/New_York', true)
    expect(s).toContain('It is Thursday, 2026-12-24, 22:05 (America/New_York).')
    expect(s).toContain('Look it up on the web')
    expect(askSystem(at, 'America/New_York', false)).toContain('You cannot look anything up')
    expect(s).not.toMatch(/[\u2013\u2014]/)
  })

  it('is the question both ways where they were heard apart', () => {
    expect(askWords('how far is the sun', 'how far is the sun')).toBe('how far is the sun')
    expect(askWords('how far is the sun', null)).toBe('how far is the sun')
    expect(askWords('how far is the sun', 'how far is the son')).toBe('how far is the sun\n\n(It was also heard as: "how far is the son")')
  })
})

describe('its shortcut', () => {
  const PIC: Picture = { type: 'image/jpeg', data: 'aGk=' }
  it('opens it empty, and what is asked then goes with the screen as it was, whatever is set', async () => {
    const w = world({ web: true, screen: false }, async () => 'not asked')
    let took: (p: Picture) => void = () => {}
    void w.asks.open(new Promise((yes) => (took = yes)))
    expect(w.shown.at(-1)).toMatchObject({ turns: [], opened: 1, shot: 'takes', hears: true })
    took(PIC)
    await tick()
    expect(w.shown.at(-1)!.shot).toBe(true)
    w.asks.ask('what does this mean')
    await tick()
    expect(w.calls[0].q.picture).toEqual(PIC)
    expect(w.last().saw).toBe(true)
    expect(w.shown.at(-1)!.shot).toBeNull()
    // Asked again it is of the same picture; the next question has none, as it is set.
    w.calls[0].fail('busy')
    await tick()
    w.asks.again()
    await tick()
    expect(w.calls[1].q.picture).toEqual(PIC)
    w.calls[1].tell(w.text('A warning.'))
    w.calls[1].end()
    await tick()
    w.asks.ask('and what then')
    await tick()
    expect(w.calls[2].q.picture).toBeNull()
  })
  it('waits for the picture when they are quicker, says why there is none, and leaves it out when told to', async () => {
    const w = world()
    let took: (p: Picture | string) => void = () => {}
    void w.asks.open(new Promise((yes) => (took = yes)))
    w.asks.ask('what is this')
    await tick()
    expect(w.calls).toHaveLength(0)
    took('macOS has not allowed Mayorly to see the screen')
    await tick()
    expect(w.calls[0].q.picture).toBeNull()
    expect(w.last().saw).toBe('macOS has not allowed Mayorly to see the screen')
    void w.asks.open(Promise.reject(new Error('no screen')))
    await tick()
    expect(w.shown.at(-1)!.shot).toEqual({ not: 'no screen' })
    void w.asks.open(Promise.resolve(PIC))
    await tick()
    w.asks.leave()
    w.asks.ask('how far is the moon')
    await tick()
    expect(w.calls[1].q.picture).toBeNull()
    w.asks.clear()
    expect(w.asks.view()).toMatchObject({ opened: 0, shot: null, turns: [] })
  })
})
