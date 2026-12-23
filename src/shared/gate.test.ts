import { describe, expect, it } from 'vitest'
import { CROWDED, forUs, kindsOf, LIKELY, LINE } from './gate'
import MODEL from './gate-model.json'
import { soundingLike } from './sounds'

// What keeps a room's talk on this computer. The lines here are not among those it learned from (scripts/voice-gate).

const worth = (line: string, names: string[], least = LINE) => forUs(line, names) >= least
const NAMES = ['dishes', 'shanbay', 'vocab', 'leetcode', 'lease', 'baldurs', 'gate', 'footwork', 'groceries', 'resume', 'autocad', 'workout', 'dad']

describe('what may be meant for Mayorly', () => {
  it('lets a request through in whatever words it comes', () => {
    for (const line of [
      'swap', 'swap the task', 'switch the task', 'change it up', 'the other one', 'take me back to what I had before', 'flip to my last thing',
      'learning shanbay', 'go to shanbay', 'okay dishes', "I'm gonna do the dishes now", 'time for some leetcode', "let's knock out the lease", 'alright, workout time',
      'hold the clock', 'freeze it for a minute', "I'm back, keep going", 'I need a breather', "that's enough rest, back at it",
      'this one is finished', 'you can tick that off', 'how much longer do I have', 'what was I working on', 'wrong one, take that back',
      'put buy eggs on my list', "that's it for today, shut the timer off", 'stop listening for a while',
    ]) expect([line, worth(line, NAMES)]).toEqual([line, true])
  })

  it('leaves nearly all talk where it was said', () => {
    const talk = [
      'did you see the game last night', 'she said the rent went up again', 'what do you want for dinner', 'yeah no I totally agree with that', 'the weather is supposed to be awful tomorrow',
      'I think he left his jacket at our place', 'can everybody see my slides', 'mom says hi by the way', 'where did you put the scissors', 'it was twenty dollars and it broke in a week',
      'who ate the last yogurt', 'they moved the meeting to Thursday because of the holiday', 'my sister is flying in on Friday', 'that movie was way too long',
    ]
    // It is no judge: what it lets through an AI reads, and finds to be talk. With people talking it wants more.
    expect(talk.filter((line) => worth(line, NAMES)).length).toBeLessThanOrEqual(5)
    expect(talk.filter((line) => worth(line, NAMES, CROWDED)).length).toBeLessThanOrEqual(1)
  })

  it('knows a task by the sound of its name, which a recognizer writes as words it knows', () => {
    const near = 'let me do some sham bay'
    expect([...soundingLike(near, NAMES)]).toEqual(['sham', 'bay'])
    expect(forUs(near, NAMES)).toBeGreaterThan(forUs(near))
    expect([...soundingLike('open the auto cat thing', NAMES)]).toEqual(['auto', 'cat'])
    expect([...soundingLike('boulders gate it is', NAMES)]).toEqual(expect.arrayContaining(['boulders', 'gate']))
    // A name of two sounds is like a word in every other sentence, so only the word itself is it.
    expect([...soundingLike('did I tell you', NAMES)]).toEqual([])
    expect([...soundingLike('call my dad', NAMES)]).toEqual(['dad'])
  })

  it('says how likely a line is each thing, all together one, and of nothing nothing', () => {
    const kinds = kindsOf('pause the timer please')
    expect(Object.values(kinds).reduce((a, b) => a + b, 0)).toBeCloseTo(1)
    expect(Object.entries(kinds).sort((a, b) => b[1] - a[1])[0][0]).toBe('pause')
    expect(forUs('pause the timer please')).toBeGreaterThan(LIKELY)
    expect([LINE < CROWDED, CROWDED < LIKELY]).toEqual([true, true])
    for (const odd of ['', '   ', '???', '写周报', 'x'.repeat(5000)]) expect(forUs(odd)).toBeGreaterThanOrEqual(0)
  })

  it('is small: it is in the app, and nobody waits for it', () => {
    expect(JSON.stringify(MODEL).length).toBeLessThan(600_000)
  })
})
