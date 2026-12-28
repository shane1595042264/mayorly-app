import { describe, expect, it } from 'vitest'
import { following, leading, piecesOf, type Led, type Look } from './pressing'

// Where a shortcut led, on a made-up desk: windows of apps, one of which has the keyboard, and what is written where.

interface Win { id: string; app: string; is: Look['is']; el: string | null; text: string }
const win = (id: string, app: string, is: Look['is'] = 'text', el: string | null = `${id}.box`): Win => ({ id, app, is, el, text: '' })

function desk(front: Win, others: Win[] = []) {
  /** Front first. */
  let up = [front, ...others]
  let now = 0
  const later: { at: number; do: () => void }[] = []
  const d = {
    get up() { return up },
    now: () => now,
    open: (w: Win) => void (up = [w, ...up.filter((x) => x !== w)]),
    close: (w: Win) => void (up = up.filter((x) => x !== w)),
    after: (ms: number, f: () => void) => void later.push({ at: now + ms, do: f }),
    /** What the app says of itself: something else than what is there. */
    says: (_l: Look): Look => _l,
    /** Windows one could write in that never have the keyboard. */
    cards: [] as [string, string][],
    /** Windows that came up and left the keyboard where it was: a click gives it to them. */
    shy: [] as Win[],
    /** What a click finds there is no box yet. */
    bare: false,
    clicks: 0,
    click(window: string) {
      const w = [...d.shy, ...up].find((x) => x.id === window)
      if (!w || d.bare || w.is !== 'text') return false
      d.clicks++
      d.shy = d.shy.filter((x) => x !== w)
      d.open(w)
      return true
    },
    pass(ms: number) {
      const to = now + ms
      for (;;) {
        const n = later.filter((x) => x.at <= to).sort((a, b) => a.at - b.at)[0]
        if (!n) break
        later.splice(later.indexOf(n), 1)
        now = Math.max(now, n.at)
        n.do()
      }
      now = to
    },
    look(): Look {
      const w = up[0]
      return d.says({ app: w?.app ?? null, window: w?.id ?? null, el: w?.el ?? null, is: w?.is ?? 'blank', windows: [...[...d.shy, ...up].map((x): [string, string] => [x.id, x.app]), ...d.cards] })
    },
  }
  return d
}

/** As main/press.ts carries it out. What came of it, and how often it was pressed. */
function press(d: ReturnType<typeof desk>, shortcut: () => void, o: { led?: Led | null; own?: string; home?: string; opens?: boolean } = {}) {
  const l = leading({ own: o.own ?? 'mayorly', led: o.led ?? null, home: o.home, opens: o.opens })
  let presses = 0
  let missed = false
  for (let i = 0; i < 1000; i++) {
    const n = l.next(d.look(), d.now(), missed)
    missed = false
    if (n.do === 'nothing') return { why: n.why, presses, ms: d.now() }
    if (n.do === 'type') {
      d.up[0].text += 'how far'
      return { led: { app: n.app, window: n.window }, into: n.into, presses, ms: d.now() }
    }
    if (n.do === 'press') {
      presses++
      shortcut()
    }
    if (n.do === 'click') missed = !d.click(n.window)
    d.pass(n.do === 'look' ? n.in : 40)
  }
  throw new Error('it never ends')
}

const mail = () => win('mail', 'mail')
const box = () => win('ai', 'chat')
/** A shortcut that opens its box after so many ms, and closes it when it is open. */
const toggles = (d: ReturnType<typeof desk>, b: Win, opens = 120, closes = 0) => () => (d.up.includes(b) ? d.after(closes, () => d.close(b)) : d.after(opens, () => d.open(b)))

describe('where a shortcut led', () => {
  it.each([0, 60, 400, 1500])('into the box that comes up, %i ms after it was pressed', (ms) => {
    const [m, b] = [mail(), box()]
    const d = desk(m)
    expect(press(d, toggles(d, b, ms))).toMatchObject({ into: 'field', presses: 1, led: { app: 'chat', window: 'ai' } })
    expect([m.text, b.text]).toEqual(['', 'how far'])
  })

  it('nowhere when nothing comes up: not into what they were writing in', () => {
    const m = mail()
    expect(press(desk(m), () => {})).toMatchObject({ why: 'nowhere', presses: 1 })
    expect(m.text).toBe('')
  })

  // ChatGPT's bar, Spotlight, Raycast: the shortcut is a switch.
  it.each([0, 150, 300])('its box is still open from the last question: the shortcut closes it, within %i ms, and is pressed once more', (ms) => {
    const [m, b] = [mail(), box()]
    const d = desk(b, [m])
    expect(press(d, toggles(d, b, 120, ms))).toMatchObject({ into: 'field', presses: 2 })
    expect([m.text, b.text]).toEqual(['', 'how far'])
  })

  describe('the box is open from the last question, and known', () => {
    const led = { app: 'chat', window: 'ai' }
    it('it goes on there without a press, after a click where they have gone back to their mail', () => {
      const [m, b] = [mail(), box()]
      const d = desk(m, [b])
      expect(press(d, toggles(d, b), { led })).toMatchObject({ into: 'field', presses: 0, led })
      expect([m.text, b.text, d.clicks]).toEqual(['', 'how far', 1])
      expect(press(d, toggles(d, b), { led })).toMatchObject({ into: 'field', presses: 0 })
      expect([m.text, b.text, d.clicks]).toEqual(['', 'how farhow far', 1])
    })
    it('or by the shortcut, twice since that closes it first, where it takes no click', () => {
      const [m, b] = [mail(), box()]
      const d = desk(m, [b])
      d.bare = true
      expect(press(d, toggles(d, b), { led })).toMatchObject({ into: 'field', presses: 2 })
      expect([m.text, b.text]).toEqual(['', 'how far'])
    })
    it('or where they click back into their mail just then', () => {
      const [m, b] = [mail(), box()]
      const d = desk(b, [m])
      d.after(50, () => d.open(m))
      expect(press(d, toggles(d, b), { led })).toMatchObject({ into: 'field', presses: 2 })
      expect(m.text).toBe('')
    })
  })

  // Skydive: a frame round the whole screen, a glow and the panel with its box, and the shortcut ends it while it is on.
  describe('an app that is known, with several windows', () => {
    const sky = () => ({ panel: win('panel', 'sky'), rest: [['frame', 'sky'], ['glow', 'sky']] as [string, string][] })
    const o = { home: 'sky' }
    it.each([true, false])('comes up and is written in, whether or not it takes the keyboard by itself (%s)', (takes) => {
      const [m, { panel, rest }] = [mail(), sky()]
      const d = desk(m)
      const r = press(d, () => d.after(200, () => {
        d.cards = rest
        if (takes) d.open(panel)
        else d.shy = [panel]
      }), o)
      expect(r).toMatchObject({ into: 'field', presses: 1, led: { app: 'sky', window: 'panel' } })
      expect([m.text, panel.text]).toEqual(['', 'how far'])
      expect(r.ms).toBeLessThan(1_300)
    })
    it('is on already: written in as it is, never pressed, which would end it', () => {
      const [m, { panel, rest }] = [mail(), sky()]
      const d = desk(m)
      d.cards = rest
      d.shy = [panel]
      expect(press(d, () => { throw new Error('pressed') }, o)).toMatchObject({ into: 'field', presses: 0 })
      expect([m.text, panel.text]).toEqual(['', 'how far'])
      // And with the cursor in it still.
      expect(press(d, () => { throw new Error('pressed') }, o)).toMatchObject({ into: 'field', presses: 0 })
    })
    it('has no box to write in, on or just up: it says so, and types nowhere', () => {
      for (const on of [true, false]) {
        const m = mail()
        const d = desk(m)
        const up = () => (d.cards = sky().rest)
        if (on) up()
        expect(press(d, () => d.after(100, up), o)).toMatchObject({ why: 'boxless', presses: on ? 0 : 1 })
        expect(m.text).toBe('')
      }
    })
    it('takes the words by its window where it says nothing of what is in it', () => {
      const [m, w] = [mail(), win('panel', 'sky', 'blank', null)]
      const d = desk(m)
      expect(press(d, () => d.after(200, () => d.open(w)), o)).toMatchObject({ into: 'window', presses: 1 })
      expect([m.text, w.text]).toEqual(['', 'how far'])
    })
    it('is not there, or another app has its shortcut: nothing is typed into that one', () => {
      const [m, b] = [mail(), box()]
      const d = desk(m)
      expect(press(d, () => d.after(100, () => d.open(b)), o)).toMatchObject({ why: 'nowhere' })
      expect([m.text, b.text]).toEqual(['', ''])
    })
  })

  describe('an app that is opened for a new chat', () => {
    const o = { home: 'gemini', opens: true }
    it.each([0, 300, 7_000])('is written in once it is there, %i ms later, though it was open before', (ms) => {
      const [m, g] = [mail(), win('chat', 'gemini')]
      const d = desk(m, ms > 1000 ? [] : [g])
      expect(press(d, () => d.after(ms, () => d.open(g)), o)).toMatchObject({ into: 'field', presses: 1 })
      expect([m.text, g.text]).toEqual(['', 'how far'])
    })
    it('with the cursor in it already, or beside its box', () => {
      const g = win('chat', 'gemini')
      const d = desk(g, [mail()])
      expect(press(d, () => {}, o)).toMatchObject({ into: 'field' })
      const [m, a] = [mail(), win('chat', 'gemini', 'other', 'button')]
      const e = desk(m, [a])
      const click = e.click
      e.click = (w) => (a.is = 'text', a.el = 'box', click(w))
      expect(press(e, () => e.after(100, () => e.open(a)), o)).toMatchObject({ into: 'field' })
      expect([m.text, a.text]).toEqual(['', 'how far'])
    })
    it('and nowhere else, however long it takes', () => {
      const m = mail()
      expect(press(desk(m), () => {}, o)).toMatchObject({ why: 'nowhere', presses: 1 })
      expect(m.text).toBe('')
    })
  })

  // Aside's: it interrupts nobody who is writing.
  describe('a box that comes up and leaves the keyboard where it was', () => {
    const shows = (d: ReturnType<typeof desk>, b: Win, ms = 120) => () => (d.shy.includes(b) || d.up.includes(b) ? ((d.shy = d.shy.filter((x) => x !== b)), d.close(b)) : d.after(ms, () => d.shy.push(b)))
    it.each([0, 120, 900, 1900])('gets a click, and then the words, %i ms after the press', (ms) => {
      const [m, b] = [mail(), box()]
      const d = desk(m)
      expect(press(d, shows(d, b, ms))).toMatchObject({ into: 'field', presses: 1, led: { app: 'chat', window: 'ai' } })
      expect([m.text, b.text, d.clicks]).toEqual(['', 'how far', 1])
    })
    it('also in the app they were in, and where it takes a moment to say what is in it', () => {
      const [m, b] = [mail(), win('popup', 'mail')]
      const d = desk(m)
      d.bare = true
      d.after(1500, () => (d.bare = false))
      expect(press(d, shows(d, b))).toMatchObject({ into: 'field', presses: 1 })
      expect([m.text, b.text]).toEqual(['', 'how far'])
    })
    it('no click where it takes the keyboard by itself, only a little late', () => {
      const [m, b] = [mail(), box()]
      const d = desk(m)
      expect(press(d, () => (d.shy.push(b), d.after(300, () => ((d.shy = []), d.open(b)))))).toMatchObject({ into: 'field' })
      expect([b.text, d.clicks]).toEqual(['how far', 0])
    })
    it('open already, and not known yet: the shortcut closes it and is pressed once more', () => {
      const [m, b] = [mail(), box()]
      const d = desk(m)
      d.shy = [b]
      expect(press(d, shows(d, b))).toMatchObject({ into: 'field', presses: 2 })
      expect([m.text, b.text]).toEqual(['', 'how far'])
    })
    it('and in its middle where it says nothing at all of what is in it', () => {
      const [m, b] = [mail(), win('ai', 'chat', 'blank', null)]
      const d = desk(m)
      const click = d.click
      const asked: boolean[] = []
      const l = leading({ own: 'mayorly', led: null })
      for (let done = false; !done; ) {
        const n = l.next(d.look(), d.now())
        if (n.do === 'press') shows(d, b)()
        if (n.do === 'click') {
          asked.push(!!n.anyway)
          if (n.anyway) ((d.shy = []), d.open(b))
          else click(n.window)
        }
        if (n.do === 'type') expect(n).toMatchObject({ window: 'ai', into: 'window' })
        done = n.do === 'type' || n.do === 'nothing'
        d.pass(n.do === 'look' ? n.in : 40)
      }
      expect([asked.at(-1), asked.filter(Boolean).length, d.up[0]]).toEqual([true, 1, b])
    })
    it('and it has its time from that click on, also where a window of that same app that says nothing had the keyboard before', () => {
      const [main, b] = [win('main', 'chat', 'blank', null), win('ai', 'chat', 'blank', null)]
      const d = desk(main)
      const l = leading({ own: 'mayorly', led: null })
      let n = l.next(d.look(), d.now())
      let miss = false
      for (; n.do !== 'type' && n.do !== 'nothing'; n = l.next(d.look(), d.now(), miss)) {
        miss = false
        if (n.do === 'press') shows(d, b)()
        // A slow computer: the keyboard is there a good while after the click.
        if (n.do === 'click') n.anyway ? d.after(1_600, () => ((d.shy = []), d.open(b))) : (miss = true)
        d.pass(n.do === 'look' ? n.in : 40)
      }
      expect(n).toMatchObject({ do: 'type', window: 'ai', into: 'window' })
    })
    it('nothing where no box is in it, nor in a window of another app than it has led to, nor in Mayorly\'s own', () => {
      const tries: [Win, { led?: Led; own?: string }][] = [[win('toast', 'chat', 'other'), {}], [win('call', 'facetime'), { led: { app: 'chat', window: 'ai' } }], [win('deck', 'mayorly'), {}], [win('login', 'chat', 'password'), {}]]
      for (const [b, o] of tries) {
        const m = mail()
        const d = desk(m)
        expect(press(d, shows(d, b), o)).toMatchObject({ why: 'nowhere', presses: 1 })
        expect([m.text, b.text, d.clicks]).toEqual(['', '', 0])
      }
    })
  })

  it('never a third time, whatever the shortcut does', () => {
    const [m, b, c] = [mail(), box(), win('other', 'notes')]
    const d = desk(b, [m, c])
    expect(press(d, () => d.close(d.up[0]))).toMatchObject({ why: 'nowhere', presses: 2 })
    expect(c.text).toBe('')
  })

  it('a box that stays open and only comes to the front takes the next one, once it is known to be where it leads', () => {
    const [m, b] = [mail(), box()]
    const d = desk(b, [m])
    expect(press(d, () => {})).toMatchObject({ why: 'nowhere' })
    expect(press(d, () => {}, { led: { app: 'chat', window: 'ai' } })).toMatchObject({ into: 'field', presses: 0 })
    expect([m.text, b.text]).toEqual(['', 'how far'])
  })

  it('an app that was open behind it is brought to the front, and its box is where it led', () => {
    const [m, b] = [mail(), box()]
    const d = desk(m, [b])
    expect(press(d, () => d.after(200, () => d.open(b)))).toMatchObject({ into: 'field', presses: 1 })
    expect([m.text, b.text]).toEqual(['', 'how far'])
  })

  it('another box of the same window, as an address bar', () => {
    const m = mail()
    const d = desk(m)
    expect(press(d, () => d.after(80, () => (m.el = 'mail.search')))).toMatchObject({ into: 'field', led: { app: 'mail', window: 'mail' } })
    // Also where the app takes a moment to say what is in it: it is asked to, and waited for.
    const n = mail()
    const e = desk(n)
    e.says = (l) => (e.now() < 200 ? { ...l, el: 'page', is: 'blank' } : l)
    expect(press(e, () => e.after(80, () => (n.el = 'mail.search')))).toMatchObject({ into: 'field' })
  })

  it('an app is asked to say what is in it only while it does not', () => {
    const l = leading({ own: null, led: null })
    const at = (app: string, is: Look['is'], el: string | null): Look => ({ app, window: app, el, is, windows: [[app, app]] })
    expect(l.next(at('mail', 'blank', 'page'), 0)).toEqual({ do: 'look', in: 25, wake: true })
    expect(l.next(at('mail', 'text', 'box'), 25)).toEqual({ do: 'look', in: 25 })
    expect(l.next(at('mail', 'text', 'box'), 50)).toEqual({ do: 'press' })
    // The one they were in is left alone from then on.
    expect(l.next(at('mail', 'blank', 'page'), 100)).toEqual({ do: 'look', in: 25 })
    expect(l.next(at('chat', 'blank', 'page'), 125)).toEqual({ do: 'look', in: 25, wake: true, rouse: 'chat' })
    expect(l.next(at('chat', 'blank', 'page'), 150)).toEqual({ do: 'look', in: 25, wake: true })
  })

  describe('what they were writing in never counts as news', () => {
    const quiet = (l: Look): Look => ({ ...l, el: null, is: 'blank' })
    it.each([['says nothing for a while', quiet], ['names only its page', (l: Look): Look => ({ ...l, el: 'page', is: 'blank' })]] as const)('when it %s', (_, says) => {
      for (const ms of [30, 200, 340, 500, 900]) {
        const m = mail()
        const d = desk(m)
        d.says = (l) => (d.now() < ms ? says(l) : l)
        expect(press(d, () => {}), `${ms}`).toMatchObject({ why: 'nowhere', presses: 1 })
        expect(m.text).toBe('')
      }
    })

    it('and the box that comes up meanwhile gets all of it', () => {
      const [m, b] = [mail(), box()]
      const d = desk(m)
      d.says = (l) => (l.app === 'mail' && d.now() < 420 ? quiet(l) : l)
      expect(press(d, toggles(d, b, 300))).toMatchObject({ into: 'field' })
      expect([m.text, b.text]).toEqual(['', 'how far'])
    })

    it('when a card or a menu of the same app comes up beside it', () => {
      const m = mail()
      const d = desk(m)
      expect(press(d, () => d.after(100, () => d.cards.push(['card', 'mail'])))).toMatchObject({ why: 'nowhere' })
    })

    it('nor in an app that never says what is in it, whichever of its windows it names', () => {
      const m = win('game', 'game', 'blank', null)
      const d = desk(m)
      d.says = (l) => (d.cards.length ? { ...l, window: 'card' } : l)
      expect(press(d, () => d.after(100, () => d.cards.push(['card', 'game'])))).toMatchObject({ why: 'nowhere' })
      // Another window of theirs at first, and then the one they write in.
      const [n, palette] = [mail(), win('palette', 'mail', 'blank', null)]
      const e = desk(n, [palette])
      e.says = (l) => (e.now() < 500 ? { ...l, window: 'palette', el: null, is: 'blank' } : l)
      expect(press(e, () => {})).toMatchObject({ why: 'nowhere' })
      expect(n.text).toBe('')
    })

    it('nor beneath a box that was closed, when it only then begins to say what is in it', () => {
      const [m, b] = [mail(), box()]
      const d = desk(b, [m])
      let from = Infinity
      d.says = (l) => (l.app === 'mail' && d.now() < (from = Math.min(from, d.now())) + 450 ? { ...l, el: 'page', is: 'blank' } : l)
      const go = toggles(d, b, 350)
      expect(press(d, go)).toMatchObject({ into: 'field', presses: 2 })
      expect([m.text, b.text]).toEqual(['', 'how far'])
    })

    it('when an older window of that app has the keyboard for a moment', () => {
      const [m, old] = [mail(), win('draft', 'mail')]
      const d = desk(m, [old])
      expect(press(d, () => (d.after(100, () => d.open(old)), d.after(300, () => d.open(m))))).toMatchObject({ why: 'nowhere' })
      expect([m.text, old.text]).toEqual(['', ''])
    })

    it('when they click back into it before anything is typed', () => {
      const [m, b] = [mail(), box()]
      const d = desk(m)
      const go = toggles(d, b, 100)
      expect(press(d, () => (go(), d.after(160, () => d.open(m))), { led: { app: 'chat', window: 'ai' } })).toMatchObject({ why: 'nowhere' })
      expect([m.text, b.text]).toEqual(['', ''])
    })
  })

  it('a dialog with a button is no place for words', () => {
    const [m, b] = [mail(), win('dialog', 'chat', 'other', 'Install and Restart')]
    const d = desk(m)
    expect(press(d, () => d.after(200, () => d.open(b)))).toMatchObject({ why: 'nowhere' })
    expect(b.text).toBe('')
  })

  it('a window that says nothing of what is in it gets them once it has had the keyboard for a while, a new one only', () => {
    const [m, b] = [mail(), win('ai', 'chat', 'blank', null)]
    const d = desk(m)
    const r = press(d, () => d.after(100, () => d.open(b)))
    expect(r).toMatchObject({ into: 'window' })
    expect(r.ms).toBeGreaterThan(800)
    const [n, c] = [mail(), win('ai', 'chat', 'blank', null)]
    const e = desk(n, [c])
    expect(press(e, () => e.after(100, () => e.open(c)))).toMatchObject({ why: 'nowhere' })
  })

  it('never into a password box, however it comes up', () => {
    const [m, b] = [mail(), win('login', 'chat', 'password')]
    const d = desk(m)
    expect(press(d, () => d.after(100, () => d.open(b)))).toMatchObject({ why: 'password' })
    const e = desk(m)
    const c = box()
    expect(press(e, () => (e.after(100, () => e.open(c)), e.after(180, () => (c.is = 'password'))))).toMatchObject({ why: 'password' })
    expect([b.text, c.text]).toEqual(['', ''])
  })

  it('while macOS guards the keyboard only what surely is a plain box gets them', () => {
    const guarded = (l: Look): Look => ({ ...l, guard: true })
    const [m, b] = [mail(), box()]
    const d = desk(m)
    d.says = guarded
    expect(press(d, toggles(d, b))).toMatchObject({ into: 'field' })
    const e = desk(m)
    e.says = guarded
    expect(press(e, () => e.after(50, () => e.open(win('x', 'chat', 'blank', null))))).toMatchObject({ why: 'guard' })
  })

  it('another app that comes to the front by itself is not where it led, once that is known; nor is Mayorly', () => {
    const [m, call] = [mail(), win('call', 'facetime')]
    const led = { app: 'chat', window: 'ai' }
    const d = desk(m)
    expect(press(d, () => d.after(100, () => d.open(call)), { led })).toMatchObject({ why: 'nowhere' })
    const e = desk(m)
    const pet = win('deck', 'mayorly')
    expect(press(e, () => e.after(100, () => e.open(pet)))).toMatchObject({ why: 'nowhere' })
    expect([call.text, pet.text]).toEqual(['', ''])
  })
})

it('is typed piece by piece, and no letter is taken apart', () => {
  expect(piecesOf('how far is the sun from Earth?')).toEqual(['how far is the s', 'un from Earth?'])
  // A space alone at the end of one would be typed alone.
  expect(piecesOf('how far is it to the sea')).toEqual(['how far is it to', ' the sea'])
  expect(piecesOf('water those big ferns')).toEqual(['water those big', ' ferns'])
  expect(piecesOf('')).toEqual([])
  expect(piecesOf('one\r\ntwo')).toEqual(['one two'])
  const family = '👨‍👩‍👧‍👦'
  const all = piecesOf(`${'a'.repeat(12)}${family}é${'b'.repeat(20)}`)
  expect(all.join('')).toBe(`${'a'.repeat(12)}${family}é${'b'.repeat(20)}`)
  expect(all[1].startsWith(family)).toBe(true)
})

describe('a shortcut pressed by hand', () => {
  const ASIDE = 'at.studio.AsideBrowser'
  const mail: [string, string] = ['m1', 'mail']
  /**
   * What is there at each moment, by the time since the press: which window has the keyboard, and which there are; `over`
   * float. A click gives the keyboard to the window, once its box is there (`boxAt`).
   */
  function hand(at: (ms: number) => { has?: string; windows: [string, string][]; over?: string[] }, o: { led?: Led; boxAt?: number; bare?: string } = {}) {
    const f = following({ own: 'mayorly', led: o.led ?? null })
    const clicks: string[] = []
    let [now, missed, clicked] = [30, false, null as string | null]
    for (let i = 0; i < 500; i++) {
      const s = at(now)
      const window = clicked && s.windows.some(([w]) => w === clicked) ? clicked : s.has ?? 'm1'
      const n = f.next({ app: s.windows.find(([w]) => w === window)?.[1] ?? null, window, el: `${window}.box`, is: 'text', windows: s.windows, over: s.over }, now, missed)
      missed = false
      if (n.do === 'nothing') return { there: n.there, clicks, ms: now }
      if (n.do === 'look') now += n.in + 5
      else if (now < (o.boxAt ?? 0) || n.window === o.bare) (missed = true), (now += 25)
      else {
        clicks.push(`${n.window} ${now}`)
        clicked = n.window
        now += 70
      }
    }
    throw new Error('never ends')
  }
  const popup = (from: number, to = Infinity) => (ms: number) => (ms >= from && ms < to ? { windows: [['p1', ASIDE], mail] as [string, string][], over: ['p1'] } : { windows: [mail] })

  it("gets the cursor into Aside's popup as soon as its box is there", () => {
    const is = hand(popup(100), { boxAt: 200 })
    expect(is).toMatchObject({ there: true, clicks: [expect.stringMatching(/^p1 2\d\d$/)] })
  })
  it('knows the popup that was up before the first look, and leaves its other windows alone', () => {
    expect(hand(popup(0))).toMatchObject({ there: true, clicks: [expect.stringMatching(/^p1/)] })
    expect(hand(() => ({ windows: [mail, ['b1', ASIDE]] }))).toMatchObject({ there: false, clicks: [] })
  })
  it('does nothing where the shortcut closes it, or it goes again', () => {
    // It had the cursor.
    expect(hand((ms) => (ms < 80 ? { has: 'p1', ...popup(0)(ms) } : { windows: [mail] }))).toMatchObject({ clicks: [] })
    // It had not.
    expect(hand(popup(0, 60))).toMatchObject({ there: false, clicks: [] })
  })
  it('leaves one alone that takes the keyboard by itself, but not one that loses it again', () => {
    expect(hand((ms) => ({ ...popup(60)(ms), ...(ms >= 60 && { has: 'p1' }) }))).toMatchObject({ there: true, clicks: [] })
    expect(hand((ms) => ({ ...popup(60)(ms), ...(ms >= 60 && ms < 200 && { has: 'p1' }) }))).toMatchObject({ there: true, clicks: [expect.stringMatching(/^p1 2\d\d$/)] })
  })
  it('goes on to the next where one of them has no box, whichever lies on top', () => {
    const two = (ms: number) => (ms >= 60 ? { windows: [['a1', ASIDE], ['p1', ASIDE], mail] as [string, string][], over: ['a1', 'p1'] } : { windows: [mail] })
    expect(hand(two, { bare: 'a1' })).toMatchObject({ there: true, clicks: [expect.stringMatching(/^p1/)] })
    expect(hand(two, { bare: 'p1' })).toMatchObject({ there: true, clicks: [expect.stringMatching(/^a1/)] })
  })
  it('gives any other app its time to take the keyboard first', () => {
    const other = (takes: number) => (ms: number) => (ms >= 60 ? { windows: [['c1', 'chat'], mail] as [string, string][], ...(ms >= takes && { has: 'c1' }) } : { windows: [mail] })
    expect(hand(other(200))).toMatchObject({ there: true, clicks: [] })
    expect(hand(other(Infinity))).toMatchObject({ there: true, clicks: [expect.stringMatching(/^c1 3\d\d$/)] })
  })
  it('never clicks into a window of another app than the one it led to, nor of Mayorly', () => {
    expect(hand(() => ({ windows: [mail] }))).toMatchObject({ there: false, clicks: [] })
    const with_ = (app: string) => (ms: number) => ({ windows: ms >= 60 ? ([['x1', app], mail] as [string, string][]) : [mail], over: ['x1'] })
    expect(hand(with_('mayorly'))).toMatchObject({ there: false, clicks: [] })
    expect(hand(with_('notes'), { led: { app: ASIDE, window: 'p1' } })).toMatchObject({ there: false, clicks: [] })
  })
  it('gives up when there is no box, when nothing comes, and when they have gone on to something else', () => {
    expect(hand(popup(60), { boxAt: Infinity })).toMatchObject({ there: false, clicks: [] })
    expect(hand(() => ({ windows: [mail] })).ms).toBeLessThan(1_700)
    expect(hand((ms) => ({ windows: ms >= 200 ? [['n1', 'notes'], ['p1', ASIDE], mail] : [['p1', ASIDE], mail], over: ['p1'], ...(ms >= 200 && { has: 'n1' }) }), { boxAt: 400 })).toMatchObject({ there: false, clicks: [] })
  })
})
