import { describe, expect, it } from 'vitest'
import type { VoiceTrigger } from '../core/index'
import { askedAs, asksNothing, asQuestion, believed, byLetters, calledBy, forAnAI, hintsFor, nearly, restOf, shutOut, unfinished, wordsRefused } from './triggers'

const own = (words: string, does: VoiceTrigger['does'] = 'keys'): VoiceTrigger => ({ id: words, words, does, keys: '', enter: true })
const ASK = own('ask AI', 'ask')
const ALL = [ASK, own('mute me'), own('hey computer', 'ask'), own('open the pod bay doors'), own('ask AI twice', 'type'), own('Scene 2'), own('ask Claude', 'type')]
const said = (line: string, all = ALL) => ((c) => c && [c.t.words, c.rest])(calledBy(line, all))

describe('words of the person\'s own', () => {
  it('finds "ask AI" however it is written, and what comes after it', () => {
    for (const [line, rest] of [
      ['Hey, ask AI, how far is the sun from Earth?', 'how far is the sun from Earth?'],
      ['Ask A. I. What\'s the capital of Australia?', 'What\'s the capital of Australia?'],
      ['Hey. Ask AI how long to boil an egg.', 'how long to boil an egg.'],
      ['Ask the AI who wrote Dune.', 'who wrote Dune.'],
      ['asked AI what\'s a good substitute for buttermilk?', 'what\'s a good substitute for buttermilk?'],
      ['Okay, can you ask AI to explain black holes', 'to explain black holes'],
      ['I want to ask AI: is a tomato a fruit', 'is a tomato a fruit'],
      ['Ask Ai', ''], ['Hey ask AI.', ''],
    ]) expect([line, said(line)]).toEqual([line, ['ask AI', rest]])
  })

  it('is not taken in by somebody else who is asked, nor by talk about it', () => {
    for (const line of ['Ask a friend how far it is', 'ask Kai how he is doing', 'ask Aya', 'ask Aiden how far it is', 'ask her how long to boil an egg', 'ask me again', 'ask why', 'I\'ll ask AI later', 'you should ask AI about it', 'just ask AI', 'did you ask AI', 'they asked AI to write it', 'ask', 'AI is everywhere now', 'mask AI', 'ask the AI team how it works', 'ask an AI guy', 'ask a, I don\'t know, a doctor', ''])
      expect([line, said(line)]).toEqual([line, null])
  })

  it('knows other words as they are written, their numbers either way, and the longer of two', () => {
    expect(said('mute me')).toEqual(['mute me', ''])
    expect(said('Hey, Computer: what time is it')).toEqual(['hey computer', 'what time is it'])
    expect([said('scene two'), said('Scene 2, please'), said('scene to')]).toEqual([['Scene 2', ''], ['Scene 2', 'please'], null])
    expect(said('note book closed', [own('notebook')])).toEqual(['notebook', 'closed'])
    expect(said('ask AI twice about it')).toEqual(['ask AI twice', 'about it'])
    // By ear "ask what" is "ask Claude", and "take a night" is "take a note".
    for (const line of ['meet me', 'mute it', 'open the door', 'the computer is slow', 'ask what the doctor said', 'ask cloud', 'hey come pewter']) expect([line, said(line)]).toEqual([line, null])
    expect(said('take a night off', [own('take a note')])).toBeNull()
    expect(said('ask AI how far', [own('')])).toBeNull()
  })

  it('knows when they only say that they want to', () => {
    const wants = (line: string) => calledBy(line, ALL)?.wants ?? false
    expect(['I want to ask AI: is a tomato a fruit', 'so I need to ask Claude about it', "I'd like to ask AI", 'ask AI', 'okay, can you ask AI'].map(wants)).toEqual([true, true, true, false, false])
  })

  it('tells how one asks an AI from how one asks somebody', () => {
    for (const rest of ['how far is the sun?', 'how do I get red wine out of a carpet', 'is a tomato a fruit', 'can cats eat cheese?', 'why is the sky blue', 'what time does it get dark', 'to explain black holes', 'translate good morning into Japanese', "isn't it true that they sleep", 'when did it open'])
      expect([rest, askedAs(rest)]).toEqual([rest, 'ai'])
    for (const rest of ["what's the capital of Australia", 'who wrote Dune', 'how to boil an egg', 'how long to boil an egg', 'who won the world cup in 1990', 'which one is better', "who's the king"])
      expect([rest, askedAs(rest)]).toEqual([rest, 'either'])
    for (const rest of ['what he wants for dinner', 'how far it is', 'how much the rent is', 'whether the plumber is coming', 'if she can come', 'to bring the folder', 'about the party', 'for help', 'nicely', 'what time the store closes', "don't know a doctor", 'why he left', 'is'])
      expect([rest, askedAs(rest)]).toEqual([rest, 'person'])
  })

  it('believes "ask AI" only of what sounds like it, where one asks that way', () => {
    for (const [plain, rest] of [
      ['Ask I, how far is the sun?', 'how far is the sun?'], ['Hey, ask her, how far is the sun?', 'how far is the sun?'], ['Ask the eye who wrote Dune.', 'who wrote Dune.'], ["Ask EI what's the capital of Australia", "what's the capital of Australia"],
      ["Askey, what's the best way to learn Japanese?", "what's the best way to learn Japanese?"], ['asked how do I get there', 'how do I get there'], ["Ask why how many calories are in an egg", 'how many calories are in an egg'], ['Ask the air how long to boil an egg', 'how long to boil an egg'],
      ['As I why is the sky blue', 'why is the sky blue'], ['Askai who won it in nineteen ninety', 'who won it in nineteen ninety'],
    ]) expect([plain, forAnAI(plain, rest)]).toEqual([plain, true])
    for (const [plain, rest] of [
      ['Ask Kai how far is the sun?', 'how far is the sun?'], ['Ask Amy who wrote it', 'who wrote it'], ["Ask her what's wrong with the car", "what's wrong with the car"], ['Ask I how far it is', 'how far it is'],
      ['Ask a friend is it far', 'is it far'], ['Ask Mike can he come', 'can he come'], ['Ask why did he leave', 'did he leave'], ['Tell I how far is it', 'how far is it'], ['', 'how far is it'],
    ]) expect([plain, forAnAI(plain, rest)]).toEqual([plain, false])
  })

  it('believes the hearing that leans toward them for a while only', () => {
    const bent = (plain: string, lean: string, strain: number, bent: number, sure?: 'steady' | 'careful') => believed(calledBy(lean, ALL)!, plain, { strain, bent }, sure)
    expect(bent('Ask I how far is the sun', 'Ask AI how far is the sun', 1.2, 12)).toBe('how far is the sun')
    expect(bent('Ask I how far is the sun', 'Ask AI how far is the sun', 1.3, 13)).toBeNull()
    expect(bent('Ask I how far is the sun', 'Ask AI how far is the sun', 1.2, 12, 'steady')).toBeNull()
    expect(bent('Ask cloud how far it is', 'Ask Claude how far it is', 0.3, 2.9)).toBe('how far it is')
    expect(bent('Ask Clyde if he can fix the fence', 'Ask Claude if he can fix the fence', 0.2, 3.1)).toBeNull()
    expect(bent('Ask cloud how far it is', 'Ask Claude how far it is', 0.3, 2.9, 'steady')).toBeNull()
  })

  it('knows what is only said of asking one, and where a question stops in the middle', () => {
    for (const rest of ['later', 'about it', 'about that', 'for help', 'it knows everything', "they'll know", 'if you want', 'tomorrow', 'or something', 'when you get home']) expect([rest, asksNothing(rest)]).toEqual([rest, true])
    for (const rest of ['about black holes', 'is it far', 'what it is', 'tomorrow what will the weather be', 'if it is safe to eat raw eggs', 'for a recipe with eggs', 'who can come']) expect([rest, asksNothing(rest)]).toEqual([rest, false])
    for (const rest of ['what is', 'how far is', 'how far is the', 'how do I', 'can you', 'what does it', 'explain', 'tell me about', 'what', 'how many', 'is there', 'who won it and', 'why is my', "what's", 'I want to know if', 'what kind of']) expect([rest, unfinished(rest)]).toEqual([rest, true])
    for (const rest of ['how far is the sun', 'what is it', 'who is she', 'what the capital of France is', 'how far it is', 'where is he from', 'what is this for', 'who is that', 'explain gravity', 'what time is it', 'how many people live there', 'later']) expect([rest, unfinished(rest)]).toEqual([rest, false])
  })

  it('knows which lines may have begun with one after all, and what to listen for then', () => {
    const near = (line: string) => nearly(line, ALL).map((t) => t.words)
    for (const line of ['Ask her, how far is the sun?', 'Hey, asked I how long', 'He asked ye, how far is it', 'as the AI who wrote it']) expect([line, near(line)]).toEqual([line, ['ask AI', 'ask AI twice', 'ask Claude']])
    for (const line of ['How far is the sun?', 'she told me to ask', 'pause', '', 'a']) expect([line, near(line)]).toEqual([line, []])
    expect([near('music please'), near('hey, come here'), near('hey, how are you')]).toEqual([['mute me'], ['hey computer'], []])
    expect(hintsFor([ASK])).toEqual(['ask AI', 'hey ask AI', 'okay ask AI', 'ask the AI'])
    expect(hintsFor([own('mute me')])).toEqual(['mute me', 'hey mute me', 'okay mute me'])
    expect([byLetters('Ask AI'), byLetters('mute me')]).toEqual([true, false])
  })

  it('takes what came after them from the line as it was heard without them', () => {
    for (const [plain, rest, is] of [
      ['Hey, ask I, how far is the sun from Earth?', 'how far is the sun from up?', 'how far is the sun from Earth?'],
      ['Hey, ask how do I get red wine out of the carpet?', 'do I get red wine out of a carpet', 'how do I get red wine out of the carpet?'],
      ['Ask me why how long to boil an egg.', 'how long to boil an egg.', 'how long to boil an egg.'],
      ['Ask I was the capital of Australia.', 'what\'s the capital of Australia.', 'what\'s the capital of Australia.'],
      // Nothing like it there.
      ['I was quite why.', 'how long to boil an egg', 'how long to boil an egg'], ['Oscar.', 'what is it', 'what is it'], ['', 'what is it', 'what is it'], ['Ask her head.', '', ''],
    ]) expect([plain, restOf(plain, rest)]).toEqual([plain, is])
  })

  it('writes the question as one', () => {
    expect(asQuestion('to explain black holes')).toBe('Explain black holes')
    expect(asQuestion('about the weather')).toBe('About the weather')
    expect(asQuestion('how far is the sun?')).toBe('How far is the sun?')
    expect(asQuestion('')).toBe('')
  })

  it('says why words will not do', () => {
    const command = (w: string) => w === 'pause'
    const no = (words: string, phrase = '') => wordsRefused(words, ALL, command, phrase)?.why ?? null
    expect(no('lights out')).toBeNull()
    expect(no('  ')).toBe('Say what you will say')
    expect(no('ab')).toBe('Too short to be heard apart from talk')
    // Taken for these, "hey, pause" would go to an AI.
    for (const words of ['hey', 'please', 'can you', 'well okay', 'the', 'also', 'hmm']) expect([words, no(words)]).toEqual([words, 'People say that all the time'])
    expect(no('pause')).toBe('Mayorly does something of its own when you say that')
    expect(no('Hey commuter')).toBe('Too much like "hey computer"')
    expect(no('ask AI')).toBe('Too much like "ask AI"')
    expect(no('scene two')).toBe('Too much like "Scene 2"')
    expect(no('ask Kai')).toBeNull()
    expect([no('hey tomato search', 'hey tomato'), no('tomato search', 'hey tomato')]).toEqual(['You say "hey tomato" before all of them: leave it out here', null])
  })

  it('knows which of them a wake phrase would shut out', () => {
    expect([shutOut('ask AI', ALL), shutOut('ask', ALL), shutOut('hey computer listen', ALL), shutOut('hey tomato', ALL), shutOut('', ALL)].map((t) => t && t.words)).toEqual(['ask AI', 'ask AI', 'hey computer', null, null])
  })
})
