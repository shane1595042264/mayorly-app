import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, firstRunState, reduce, sampleState, SCOPES, type Action, type Ctx, type MayorlyState } from '../core/index'
import { askedOf, commandOf, commandsOf, DEEDS, keyOfCommand, keyTaken, KNOBS, NOT_HERE, ownKeysOf, patchOf, saidOf, searchCommands, stepOf, stepped, valueOf, withKey, type On } from './commands'
import { readFileSync, readdirSync } from 'node:fs'

const MAC: On = { mac: true, app: true }
const NOW = new Date(2026, 11, 28, 10).getTime()
let n = 0
const id = () => `id${++n}`
const ctx = (now = NOW): Ctx => ({ now, newId: id, random: () => 0.5, device: 'mac' }) as Ctx
const state = (): MayorlyState => sampleState(NOW, id)
const act = (s: MayorlyState, a: Action) => reduce(s, a, ctx()).state
const top = (typed: string, s = state()) => searchCommands(commandsOf(s, MAC), typed)[0]

describe('everything there is', () => {
  it('holds every setting, or says why it does not', () => {
    const leaves: string[] = []
    const walk = (o: object, p: string) => {
      for (const [k, v] of Object.entries(o)) {
        const path = p ? `${p}.${k}` : k
        if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length && !(path in KNOBS) && !(path in NOT_HERE)) walk(v, path)
        else leaves.push(path)
      }
    }
    walk(DEFAULT_SETTINGS, '')
    expect(leaves.filter((x) => !(x in KNOBS) && !(x in NOT_HERE))).toEqual([])
    // Nor anything that is no setting any more.
    const known = new Set(leaves)
    expect(Object.keys(KNOBS).filter((x) => !known.has(x))).toEqual([])
    // Whatever has a word for whose it is can be found here.
    expect(Object.keys(SCOPES).filter((k) => ![...Object.keys(KNOBS), ...Object.keys(NOT_HERE)].some((x) => x === k || x.startsWith(`${k}.`)))).toEqual([])
  })

  it('sets each of them to what it can be, and the settings keep it', () => {
    const s = state()
    for (const [path, k] of Object.entries(KNOBS)) {
      const values = k.is.kind === 'on' ? [true, false] : k.is.kind === 'one' ? k.is.of.map(([v]) => v) : [k.is.min, k.is.max]
      for (const v of values) {
        const step = stepOf(s, `set:${path}`, MAC, NOW, v)
        if (path === 'hudSide') {
          expect(step?.do).toBe('shell')
          continue
        }
        expect(step?.do, `${path} ${v}`).toBe('act')
        if (step?.do !== 'act') continue
        const next = act(s, step.action)
        // Off for an hour is off.
        const want = path === 'webOff' ? (v === 0 ? 0 : -1) : v
        expect(valueOf(next.settings, path, MAC), path).toBe(want)
        expect(step.says).toContain(k.title)
      }
    }
  })

  it('turns one round with no value, takes the next of a choice, and asks for a number', () => {
    const s = state()
    const sound = stepOf(s, 'set:sound', MAC, NOW)
    expect(sound).toMatchObject({ do: 'act', action: { patch: { sound: false } }, says: 'Sound cues: off' })
    expect(stepOf(s, 'set:chores.pick', MAC, NOW)).toMatchObject({ do: 'act', action: { patch: { chores: { pick: 'random', on: true } } }, says: 'Which chore a rest asks for: Random' })
    expect(stepOf(s, 'set:focusMin', MAC, NOW)).toEqual({ do: 'ask', id: 'set:focusMin' })
    expect(stepOf(s, 'set:nothing', MAC, NOW)).toBeNull()
    expect(stepOf(s, 'set:sound', MAC, NOW, 45)).toBeNull()
  })

  it('steps a number along its own grid and never past its ends', () => {
    const { is } = KNOBS.focusMin
    expect(stepped(is, 25, 1)).toBe(30)
    expect(stepped(is, 27, 1)).toBe(30)
    expect(stepped(is, 27, -1)).toBe(25)
    expect(stepped(is, 180, 1)).toBe(180)
    expect(stepped(is, 3, -1)).toBe(1)
    expect(saidOf(KNOBS.hudScale.is, valueOf(DEFAULT_SETTINGS, 'hudScale', MAC))).toBe('100%')
    expect(patchOf(DEFAULT_SETTINGS, 'hudScale', 120, NOW)).toEqual({ hudScale: 1.2 })
    expect(patchOf(DEFAULT_SETTINGS, 'text.deck', 110, NOW)).toEqual({ text: { pet: 1, deck: 1.1, plus: 1 } })
  })

  it('has one id and one name for each, and no em dash', () => {
    const all = commandsOf(state(), MAC)
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
    const twice = all.map((c) => c.title).filter((t, i, a) => a.indexOf(t) !== i)
    expect(twice).toEqual([])
    for (const c of all) expect(`${c.title} ${c.words} ${c.group} ${c.sure ?? ''}`).not.toMatch(/\u2014/)
  })

  it('leaves out what a computer has not', () => {
    const ids = (o: On) => commandsOf(state(), o).map((c) => c.id)
    expect(ids(MAC)).toContain('set:trayTimer')
    expect(ids({ mac: false, app: true })).not.toContain('set:trayTimer')
    expect(ids({ mac: true, app: false })).not.toContain('set:voice.on')
    expect(ids({ mac: true, app: false })).not.toContain('do:quit')
  })

  it('names sections of Settings that are there', () => {
    const deck = new URL('../renderer/src/deck/', import.meta.url)
    const pages = readdirSync(deck).filter((f) => f.endsWith('.tsx')).map((f) => readFileSync(new URL(f, deck), 'utf8')).join('\n')
    for (const d of Object.values(DEEDS)) if (d.page?.title) expect(pages, d.page.title).toContain(`title="${d.page.title}"`)
  })
})

describe('doing it', () => {
  it('starts what is there and says so when it is gone', () => {
    const s = state()
    const [ledger] = s.ledgers
    expect(stepOf(s, `start:l:${ledger.id}`, MAC, NOW)).toMatchObject({ do: 'act', action: { type: 'desk/select', ledgerId: ledger.id } })
    expect(stepOf(s, `start:s:${s.supersets[0].id}`, MAC, NOW)).toMatchObject({ do: 'act', action: { type: 'desk/deploy', mode: 'superset' } })
    expect(stepOf(s, 'start:l:gone', MAC, NOW)).toEqual({ do: 'no', why: 'That ledger is gone' })
    // A recipe at any time, whatever its days are; one a day, and one thrown away that day stays away.
    const packed = act(s, { type: 'recipe/add', recipe: { id: 'pack', name: 'Pack for a trip', when: { kind: 'repeat', repeat: { every: 'month', n: 1, day: 1 }, from: '2026-01-01', at: 540 }, line: 'Pack for a trip', estimateMin: 20, start: false, enabled: true, createdAt: NOW, steps: ['charger', 'towel'] } })
    expect(commandOf(packed, 'make:pack', MAC)?.title).toBe('Make: Pack for a trip')
    const step = stepOf(packed, 'make:pack', MAC, NOW)
    expect(step).toMatchObject({ do: 'act', says: 'Made: Pack for a trip' })
    const made = act(packed, (step as { action: Action }).action)
    const pack = made.entries.find((x) => x.title === 'Pack for a trip')!
    expect([pack.estimateMin, pack.subtasks?.map((x) => x.text)]).toEqual([20, ['charger', 'towel']])
    expect(stepOf(made, 'make:pack', MAC, NOW)).toEqual({ do: 'no', why: "Today's one is there already" })
    expect(stepOf(act(made, { type: 'entry/delete', id: pack.id }), 'make:pack', MAC, NOW)?.do).toBe('no')
    expect(stepOf(s, 'make:pack', MAC, NOW)).toEqual({ do: 'no', why: 'That recipe is gone' })
    // A view of the flow that was kept is a line of its own, and can have a key.
    const kept = act(s, { type: 'settings/update', patch: { views: [{ name: 'Quick ones', words: '~15', view: 'all', order: 'short' }] } })
    expect(commandOf(kept, 'look:Quick ones', MAC)).toMatchObject({ title: 'Flow: Quick ones', group: 'View' })
    expect([stepOf(kept, 'look:Quick ones', MAC, NOW), stepOf(s, 'look:Quick ones', MAC, NOW)]).toEqual([{ do: 'view', name: 'Quick ones' }, { do: 'no', why: 'That view is gone' }])
    const with1 = act(s, { type: 'entry/capture', text: 'water the ferns' })
    const e = with1.entries[0]
    expect(commandOf(with1, `start:e:${e.id}`, MAC)?.title).toBe('Switch to water the ferns')
    expect(stepOf(with1, `start:e:${e.id}`, MAC, NOW)).toEqual({ do: 'task', kind: 'e', id: e.id })
    expect(stepOf(act(with1, { type: 'entry/complete', id: e.id }), `start:e:${e.id}`, MAC, NOW)?.do).toBe('no')
  })

  it('says why where there is nothing to do', () => {
    const s = state()
    expect(stepOf(s, 'do:skip', MAC, NOW)?.do).toBe('no')
    expect(stepOf(s, 'do:trash', MAC, NOW)).toEqual({ do: 'no', why: 'The trash is empty' })
    expect(stepOf(s, 'do:flow', MAC, NOW)?.do).toBe('act')
    expect(commandOf(s, 'do:trash', MAC)?.sure).toBeTruthy()
  })
})

describe('finding it', () => {
  it('takes a value out of the line', () => {
    expect(askedOf('focus 45')).toEqual({ words: 'focus 45', n: 45 })
    expect(askedOf('set the pet size to 120%')).toMatchObject({ n: 120 })
    expect(askedOf('turn off sound')).toEqual({ words: 'sound', on: false })
    expect(askedOf('eye break on')).toEqual({ words: 'eye break', on: true })
    expect(askedOf('narration')).toEqual({ words: 'narration' })
  })

  it.each([
    ['focus 45', 'set:focusMin', 45],
    ['set focus length to 50', 'set:focusMin', 50],
    ['pet size 120%', 'set:hudScale', 120],
    ['rest 10', 'set:shortRestMin', 10],
    ['turn off sound', 'set:sound', false],
    ['sound off', 'set:sound', false],
    ['turn on eye break', 'set:eyes.on', true],
    ['narration off', 'set:voice.talk', false],
    ['open at login on', 'set:openAtLogin', true],
  ])('%s sets %s', (typed, command, value) => {
    expect(top(typed)).toMatchObject({ command: { id: command }, value })
  })

  it.each([
    ['calendar', 'go:Calendar'],
    ['trash', 'do:trash'],
    ['gaming', 'set:gaming'],
    ['capture', 'key:capture'],
    ['stand down', 'do:stand'],
    ['work hours', 'spot:work'],
    ['mute', 'set:sound'],
    ['whats new', 'go:news'],
    ['imersive', 'key:immersive'],
    ['quit', 'do:quit'],
    ['legal', null],
    ['20 20 20', 'set:eyes.on'],
  ])('%s finds %s', (typed, command) => {
    const s = state()
    if (command) expect(top(typed, s)?.command.id).toBe(command)
    else expect(top(typed, s)?.command.title).toMatch(/Legal/)
  })

  it('finds nothing in nonsense', () => {
    expect(searchCommands(commandsOf(state(), MAC), 'qqzx vbnk')).toEqual([])
  })

  it('puts what is done often first among equals', () => {
    const uses = (x: string) => (x === 'set:text.plus' ? 20 : 0)
    expect(searchCommands(commandsOf(state(), MAC), 'text size', uses)[0].command.id).toBe('set:text.plus')
  })
})

describe('a shortcut of its own', () => {
  const o = { mac: true, app: true }
  const base = firstRunState(1_800_000_000_000, ((n) => () => `k${++n}`)(0))
  const having = (own: Record<string, string>) => ({ ...base, settings: { ...base.settings, ownKeys: own } })
  it('goes where it belongs: with the shortcuts there are, or beside them', () => {
    const eyes = commandOf(base, 'set:eyes.on', o)!
    expect(withKey(base.settings, eyes, 'Alt+9')).toEqual({ hotkeys: { ...base.settings.hotkeys, eyes: 'Alt+9' } })
    const s = having({ 'set:sound': 'Alt+Shift+M' })
    const sound = commandOf(s, 'set:sound', o)!
    expect(keyOfCommand(s.settings, sound)).toBe('Alt+Shift+M')
    expect(withKey(s.settings, sound, '')).toEqual({ ownKeys: {} })
  })
  it('is told who has it already, a gone one apart', () => {
    const s = having({ 'set:sound': 'Alt+Shift+M', 'start:e:gone': 'Alt+Shift+J' })
    expect(keyTaken(s, 'alt+shift+m', { id: 'set:tips.on' }, o)).toBe('Sound cues')
    expect(keyTaken(s, 'Alt+Shift+M', { id: 'set:sound' }, o)).toBeNull()
    expect(keyTaken(s, base.settings.hotkeys.capture, { id: 'set:sound' }, o)).toMatch(/Capture/)
    expect(keyTaken(s, 'Alt+Shift+J', { id: 'set:sound' }, o)).toBeNull()
    expect(ownKeysOf(s, o).map((x) => x.id)).toEqual(['set:sound'])
  })
  it('a number that a setting cannot be is none of its values', () => {
    const hits = searchCommands(commandsOf(base, o), 'focus 45')
    expect(hits[0]).toMatchObject({ command: { id: 'set:focusMin' }, value: 45 })
    expect(hits.some((h) => h.command.id === 'set:longRestEvery' && h.value !== undefined)).toBe(false)
  })
})
