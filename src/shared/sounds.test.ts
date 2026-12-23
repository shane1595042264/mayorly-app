import { describe, expect, it } from 'vitest'
import { samePhrase, soundOf, soundsApart, soundsLike } from './sounds'

describe('names by how they sound', () => {
  // Voice takes a name of five sounds or more for a task's up to 0.28 apart.
  it('what a recognizer writes for a name it never met is near it', () => {
    for (const [heard, name] of [
      ['boulders gate three', "Baldur's Gate three"], ['strain wash', 'Stream watch'], ['get to work', 'Get to work'], ['the resumed', 'The resume'],
      ['hay deez', 'Hades'], ['review least renewal', 'Review lease renewal'], ['leak code', 'Leetcode'],
    ]) expect(soundsApart(heard, name), `${heard} / ${name}`).toBeLessThan(0.28)
  })

  it('and names that are not it are not', () => {
    for (const [heard, name] of [
      ['the dishes', 'Stream watch'], ['pause', 'Report'], ['laundry', 'Leetcode'], ['hades', 'Dentist'], ['switch', 'Groceries'],
    ]) expect(soundsApart(heard, name), `${heard} / ${name}`).toBeGreaterThan(0.36)
  })

  it('some words of a name are a little dearer than all of it, and only all of it counts where that is asked', () => {
    expect(soundsLike('stream watch', 'Stream watch')).toBe(0)
    expect(soundsLike('the stream', 'Stream watch xQc')).toBeGreaterThan(0)
    expect(soundsLike('the stream', 'Stream watch xQc', true)).toBeNull()
    expect(soundsLike('boulders gate', "Baldur's Gate three")).toBeLessThan(0.28)
  })

  it('a short name has to be all but the same, since it is like a word in every other title', () => {
    for (const [said, title] of [['a', 'Write a letter'], ['me', 'IEM twelve eight'], ['him', 'Workout'], ['zoom', 'Update the resume'], ['the train', 'Tax return'], ['the kitchen', 'Grocery run'], ['Spanish', 'Japanese lesson'], ['Astarion', 'Stream watch'], ['the other hand', 'Fix the front door']])
      expect(soundsLike(said, title), `${said} / ${title}`).toBeNull()
    for (const [said, title] of [['hay deez', 'Hades'], ['leak code', 'Leetcode'], ['work out', 'Workout'], ['GA six', 'GTA six'], ['a stream watch', 'Stream watch']])
      expect(soundsLike(said, title), `${said} / ${title}`).not.toBeNull()
  })

  it('a wake phrase is known by its vowels too, and is no word that only has its consonants', () => {
    for (const [said, phrase] of [['hey tomatoe', 'hey tomato'], ['hey to mato', 'hey tomato'], ['hey to mate oh', 'hey tomato'], ['merely', 'Mayorly'], ['mayor lee', 'Mayorly'], ['hey marley', 'hey Mayorly'], ['hey clark', 'hey clerk']])
      expect(samePhrase(said, phrase), `${said} / ${phrase}`).toBe(true)
    for (const [said, phrase] of [['time to', 'hey tomato'], ['hey mate', 'hey tomato'], ['time out', 'tomato'], ['done yet', 'hey tomato'], ['add tomato', 'tomato'], ['nearly', 'Mayorly'], ['early', 'Mayorly'], ['really', 'Mayorly'], ['family', 'Mayorly'], ['service', 'Jarvis'], ['a tomato', 'hey tomato']])
      expect(samePhrase(said, phrase), `${said} / ${phrase}`).toBe(false)
  })

  it('nothing but vowels, or nothing in English, sounds like nothing', () => {
    expect(soundOf('写周报')).toBe('')
    expect(soundsApart('写周报', '写周报')).toBe(1)
    expect(soundsApart('', 'pause')).toBe(1)
  })
})
