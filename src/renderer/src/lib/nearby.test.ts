import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { meaningBy, nearest, type WordTable } from './nearby'

// The search in Settings by what is meant, with the table the app ships.

const meaning = meaningBy(JSON.parse(readFileSync(join(import.meta.dirname, 'settings-words.json'), 'utf8')) as WordTable)
/** Some of Settings as its page has it: a section with its words, or a control in one. */
const THINGS = ([
  ['Lengths', '', 'Lengths, focus, rest, long rest, pomodoro, minutes, tomato length'], ['Focus', 'Lengths', ''], ['Rest', 'Lengths', ''],
  ['Starting on its own', '', 'Starting on its own, auto start, next block'], ['Chores', '', 'Chores, chore list, housework, cleaning, dishes, laundry'],
  ['Eye break', '', 'Eye break, eyes, 20-20-20, black screen, blackout, look away, eye strain'], ['Narration', '', 'Narration, narrate, talk, speak, ask out loud, shut up, quiet, read aloud'],
  ['Ask AI', '', 'Ask AI, question, answer, model, subscription, screenshot, web search'], ['Send a picture of my screen', 'Ask AI', ''], ['Let it look things up on the web', 'Ask AI', ''],
  ['Microphone', '', 'Microphone, input, device, headset, bluetooth, airpods'], ['Your voice', '', 'Your voice, only my voice, speaker, recognise me, teach'],
  ['Sound cues', '', 'Sound cues, sound, mute, audio'], ['Impact', '', 'Impact, animation, effect, tsunami, wave, flash, shake'], ['Alarms', '', 'Alarms, alarm, sound, tone, bell, chime, ringtone'],
  ['Place and size', '', 'Place and size, side, scale, pet, corner'], ['Text size', '', 'Text size, font, zoom, bigger, smaller'],
  ['Work hours', '', 'Work hours, job, holidays, day off'], ...['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => [d, 'Work hours', '']),
  ['Birthdays', '', 'Birthdays, contacts, address book'], ['Recipes', '', 'Recipes, recurring, daily, every day, automation'], ['Global hotkeys', '', 'Global hotkeys, shortcuts, keys'],
  ['Your data', '', 'Your data, export, import, backup, file'], ['Version', '', 'Version, build, update, release notes'],
] as string[][]).map(([label, section, extra]) => ({ label, section, extra }))
const find = nearest(THINGS, meaning)
const said = (q: string) => find(q, 8).map((h) => (h.section ? `${h.section}: ${h.label}` : h.label))

describe('the search by what is meant', () => {
  it('finds a setting by other words than its own', () => {
    for (const [q, want] of [
      ['font size', 'Text size'], ['make it stop talking', 'Narration'], ['screen goes dark', 'Eye break'], ['rest my eyes', 'Eye break'], ['household tasks', 'Chores'], ['pomodoro duration', 'Lengths'],
      ['which headphones', 'Microphone'], ['recognize only me', 'Your voice'], ['ringtone', 'Alarms'], ['too much shaking', 'Impact'], ['keyboard shortcuts', 'Global hotkeys'], ['repeat every week', 'Recipes'],
      ['restore from a file', 'Your data'], ['which release', 'Version'], ['vacation days', 'Work hours'], ['share my screen', 'Ask AI: Send a picture of my screen'], ['search the internet', 'Ask AI'],
    ]) expect([q, said(q).slice(0, 4)]).toEqual([q, expect.arrayContaining([want])])
  })
  it('finds nothing for nonsense, and nothing for nothing', () => {
    for (const q of ['banana', 'dinosaur', 'mortgage rates', 'zzz', '', '???', '番茄']) expect([q, said(q)]).toEqual([q, []])
  })
  it('does not fill the list with one section', () => {
    expect(said('hours at the job').filter((x) => x.startsWith('Work hours:')).length).toBeLessThanOrEqual(2)
    expect(find('sound', 3)).toHaveLength(3)
  })
})
