// What runs on the page behind a shared list: no framework, nothing fetched but the list. It is sent as it stands here,
// so it is plain JavaScript in a raw string, for browsers of the last five years, with no backtick and no "$" before a
// brace; page.test.ts has the engine read it.
//
// Three rules. Every word of a task goes in as text (textContent, never markup; the page's policy would refuse it too).
// What a press does shows at once, and what the server says then stands. And the request that waits for news is let go
// while something is on its way, or an older list could arrive after a newer one.
export const SCRIPT = String.raw`
(() => {
'use strict'
const $ = (id) => document.getElementById(id)
const store = (() => { try { return window.localStorage } catch { return null } })()
const NAME = 'mayorly.list.name'
const token = () => decodeURIComponent(location.hash.slice(1)).trim()
let name = null
try { name = store ? store.getItem(NAME) : null } catch {}

let v = ''
let list = null
let busy = 0
let queue = Promise.resolve()
let undo = null
let loop = 0
let held = null
let ids = 0

const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => letters[b & 63]).join('')

/** The server's answer, or null where there is no connection. */
async function ask(path, body, ms) {
  const stop = new AbortController()
  if (!body) held = stop
  const timer = setTimeout(() => stop.abort(), ms)
  try {
    const headers = { 'X-List': token() }
    if (body) headers['Content-Type'] = 'application/json'
    const res = await fetch(path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, signal: stop.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
    let said = null
    try { said = await res.json() } catch {}
    return { status: res.status, ok: res.ok && !!said, said: said || {} }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// ---- What is on the page ----

const el = (tag, cls, text) => {
  const x = document.createElement(tag)
  if (cls) x.className = cls
  if (text !== undefined) x.textContent = text
  return x
}
const CHECK = 'M232.49,80.49l-128,128a12,12,0,0,1-17,0l-56-56a12,12,0,1,1,17-17L96,183,215.51,63.51a12,12,0,0,1,17,17Z'
const CHAT = 'M128,24A104,104,0,0,0,36.18,176.88L24.83,210.93a16,16,0,0,0,20.24,20.24l34.05-11.35A104,104,0,1,0,128,24Zm0,192a87.87,87.87,0,0,1-44.06-11.81,8,8,0,0,0-4-1.08,7.85,7.85,0,0,0-2.53.42L40,216,52.47,178.6a8,8,0,0,0-.66-6.54A88,88,0,1,1,128,216Zm12-88a12,12,0,1,1-12-12A12,12,0,0,1,140,128Zm-44,0a12,12,0,1,1-12-12A12,12,0,0,1,96,128Zm88,0a12,12,0,1,1-12-12A12,12,0,0,1,184,128Z'
function mark(d) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 256 256')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', d)
  svg.append(path)
  const i = el('i')
  i.append(svg)
  return i
}

/** The children of a list as they are to be, those that stay left where they are, so that whoever is on one stays there. */
function fit(ul, items, make, fill) {
  const want = new Set(items.map((x) => x.id))
  const had = new Map()
  for (const li of [...ul.children]) {
    if (want.has(li.dataset.id)) had.set(li.dataset.id, li)
    else li.remove()
  }
  let at = ul.firstElementChild
  for (const x of items) {
    let li = had.get(x.id)
    if (!li) {
      li = make(x)
      li.dataset.id = x.id
      if (list) li.classList.add('new')
    }
    fill(li, x)
    if (li === at) at = at.nextElementSibling
    else ul.insertBefore(li, at)
  }
}

const set = (x, text) => { if (x.textContent !== text) x.textContent = text }

/** One line with its circle: a task, or a line of a checklist. The circle is only there for who may tick. */
function lineOf(edit, press) {
  const line = el('div', 'line')
  const title = el('span', 'title')
  title.id = 't' + ++ids
  title.dir = 'auto'
  const words = el('div', 'words')
  words.append(title)
  if (edit) {
    const tick = el('button', 'tick')
    tick.type = 'button'
    tick.setAttribute('role', 'checkbox')
    tick.setAttribute('aria-labelledby', title.id)
    tick.append(mark(CHECK))
    tick.addEventListener('click', () => press(tick.getAttribute('aria-checked') !== 'true', tick))
    line.append(tick)
  }
  line.append(words)
  return line
}
function checked(li, on, tick) {
  li.classList.toggle('over', on)
  if (tick) tick.setAttribute('aria-checked', String(on))
}

function taskRow(done) {
  return (x) => {
    const li = el('li')
    const may = list ? list.edit : edits
    li.append(lineOf(may, (on, tick) => {
      checked(li, on, tick)
      act({ act: on ? 'tick' : 'untick', id: x.id }, { act: on ? 'untick' : 'tick', id: x.id })
    }))
    if (may && !done) li.firstChild.append(opener(li, x.id))
    return li
  }
}

// ---- Who does it, and what is said about it ----

const mine = () => name || 'A guest'
/** A word about something needs somebody it is from. */
function known() {
  if (name !== null) return true
  $('who').scrollIntoView({ block: 'center' })
  $('called').focus({ preventScroll: true })
  say('First: who is this?')
  return false
}
function opener(li, id) {
  const b = el('button', 'more')
  b.type = 'button'
  b.append(mark(CHAT))
  b.setAttribute('aria-expanded', 'false')
  b.addEventListener('click', () => {
    const was = li.querySelector('.do')
    b.setAttribute('aria-expanded', String(!was))
    if (was) return was.remove()
    li.append(panel(li, id))
    offer(li)
    li.scrollIntoView({ block: 'nearest' })
  })
  return b
}
/** Under a task that was opened: taking it, and writing about it. */
function panel(li, id) {
  const box = el('div', 'do')
  const take = el('button', 'btn take')
  take.type = 'button'
  take.addEventListener('click', () => {
    const x = li.item
    if (!x.who && !known()) return
    const [to, back] = x.who ? ['leave', 'take'] : ['take', 'leave']
    fillTask(false)(li, Object.assign({}, x, { who: x.who ? '' : mine(), free: !!x.who }))
    act({ act: to, id }, { act: back, id })
  })
  const form = el('form')
  const word = el('input')
  word.type = 'text'
  word.maxLength = 500
  word.placeholder = 'Write about it'
  word.autocomplete = 'off'
  word.enterKeyHint = 'send'
  word.setAttribute('aria-label', 'Write about ' + li.item.title)
  const send = el('button', 'btn', 'Send')
  form.append(word, send)
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const text = word.value.trim()
    if (!text || !known()) return
    const key = newKey()
    word.value = ''
    const x = li.item
    fillTask(false)(li, Object.assign({}, x, { talk: (x.talk || []).concat({ id: key, by: mine(), text }) }))
    act({ act: 'say', id, key, text }, { act: 'unsay', id, key }, text, word)
  })
  box.append(take, form)
  return box
}
/** The button of one that is open says what it does now. Who has it gives it back; what waits for something else has none. */
function offer(li) {
  const take = li.querySelector('.take')
  if (!take) return
  const x = li.item
  take.hidden = !x.free && x.who !== mine()
  set(take, x.who ? 'Not me after all' : 'I will do it')
}
/** A line of its own in a row, there only while there is something in it. */
function bit(words, cls, text, before) {
  let one = words.querySelector('.' + cls)
  if (!text) return void (one && one.remove())
  if (!one) {
    one = el('p', cls)
    one.dir = 'auto'
    words.insertBefore(one, before ? words.querySelector(before) : null)
  }
  set(one, text)
}
function talked(words, all) {
  let ul = words.querySelector('.talk')
  if (!all || !all.length) return void (ul && ul.remove())
  if (!ul) {
    ul = el('ul', 'talk')
    words.append(ul)
  }
  fit(ul, all, () => {
    const li = el('li')
    li.dir = 'auto'
    li.append(el('b'), el('span'))
    return li
  }, (li, x) => {
    set(li.firstChild, (x.by || 'The owner') + ': ')
    set(li.lastChild, x.text)
  })
}
function fillTask(done) {
  return (li, x) => {
    li.item = x
    const line = li.firstElementChild
    const words = line.querySelector('.words')
    const tick = line.querySelector('.tick')
    const more = line.querySelector('.more')
    if (more) more.setAttribute('aria-label', 'Take or write about ' + x.title)
    set(words.firstElementChild, x.title)
    checked(li, done, tick)
    // Read out with the circle: how much it matters, and when it is due.
    const also = (cls, text, spoken) => {
      let one = words.querySelector('.' + cls)
      if (!text) return void (one && one.remove())
      if (!one) {
        one = el('span', cls)
        one.id = 'd' + ++ids
        one.append(el('span'))
        if (spoken) {
          one.firstChild.setAttribute('aria-hidden', 'true')
          one.append(el('span', 'sr'))
        }
        words.insertBefore(one, cls === 'level' ? words.children[1] : words.querySelector('.does, .note, .talk'))
      }
      set(one.firstChild, text)
      if (spoken) set(one.lastChild, spoken)
      return one
    }
    const level = also('level', x.level && 'p' + x.level, 'Priority ' + x.level)
    const due = also('due', x.due)
    if (due) due.classList.toggle('late', !!x.late)
    const told = [level, due].filter(Boolean).map((y) => y.id).join(' ')
    if (tick) told ? tick.setAttribute('aria-describedby', told) : tick.removeAttribute('aria-describedby')
    bit(words, 'does', x.who && x.who + ' does it', '.note, .talk')
    bit(words, 'note', x.notes, '.talk')
    talked(words, x.talk)
    offer(li)
    let lines = li.querySelector('.lines')
    if (!x.lines) return void (lines && lines.remove())
    if (!lines) {
      lines = el('ul', 'lines')
      lines.setAttribute('aria-labelledby', words.firstElementChild.id)
      line.after(lines)
    }
    fit(lines, x.lines, (l) => {
      const one = el('li')
      one.append(...lineOf(list ? list.edit : edits, (on, tick) => {
        checked(one, on, tick)
        act({ act: 'line', id: x.id, line: l.id, done: on }, { act: 'line', id: x.id, line: l.id, done: !on })
      }).childNodes)
      return one
    }, (one, l) => {
      set(one.querySelector('.title'), l.text)
      checked(one, l.done, one.querySelector('.tick'))
    })
  }
}

/** The headings of the ledger, each with its tasks under it. A name is there once, so it is known by that. */
function headed(next) {
  const all = (next.sections || []).map((name, i) => ({ id: name, tasks: next.open.filter((x) => x.under === i) }))
  fit($('under'), all, () => {
    const box = el('section')
    const h = el('h2')
    h.id = 't' + ++ids
    h.dir = 'auto'
    const ul = el('ul', 'rows')
    ul.setAttribute('aria-labelledby', h.id)
    box.append(h, ul)
    return box
  }, (box, x) => {
    set(box.firstChild, x.id)
    fit(box.lastChild, x.tasks, taskRow(false), fillTask(false))
  })
}

let edits = false
/** The ledger's colour, and the same as a veil and dark enough to be seen by daylight. */
function colours(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return
  const to = [29, 27, 25]
  const shade = [1, 3, 5].map((i, n) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.45 + to[n] * 0.55))
  const root = document.documentElement.style
  root.setProperty('--ledger', hex)
  root.setProperty('--veil', hex + '42')
  root.setProperty('--shade', 'rgb(' + shade.join(',') + ')')
}

function draw(next) {
  // Who is on a circle whose row goes is put on the one that takes its place.
  const on = document.activeElement
  const rows = [...document.querySelectorAll('.tick')]
  const at = rows.indexOf(on)
  if (list && list.edit !== next.edit) empty()
  edits = next.edit
  document.title = next.name
  set($('name'), next.name)
  colours(next.color)
  const n = next.open.length + next.more
  set($('count'), n ? n + ' to do' : 'Nothing to do')
  document.body.classList.toggle('look', !next.edit)
  fit($('open'), next.open.filter((x) => x.under === undefined), taskRow(false), fillTask(false))
  headed(next)
  fit($('done'), next.done, taskRow(true), fillTask(true))
  set($('more'), 'and ' + next.more + ' more that are not shown here.')
  $('more').hidden = !next.more
  $('ticked').hidden = !next.done.length
  $('page').hidden = false
  $('none').hidden = true
  $('add').hidden = !next.edit
  $('empty').hidden = !!n || !next.edit
  list = next
  asName()
  if (at >= 0 && !on.isConnected) {
    const now = document.querySelectorAll('.tick')
    ;(now[Math.min(at, now.length - 1)] || $('name')).focus({ preventScroll: true })
  }
}

const empty = () => { for (const id of ['open', 'under', 'done']) $(id).replaceChildren() }
/** A link that is no link any more: nothing of the list stays on the page. */
function gone() {
  loop++
  list = null
  v = ''
  empty()
  hush()
  $('page').hidden = true
  $('none').hidden = false
  document.title = 'A shared list'
}

let going = 0
/** What was just done, with its way back; also said to a screen reader. */
function say(text, back) {
  undo = back || null
  clearTimeout(going)
  set($('told'), '')
  setTimeout(() => set($('told'), text), 60)
  const box = el('div')
  box.append(el('span', '', text))
  if (back) {
    const b = el('button', '', 'Undo')
    b.type = 'button'
    b.addEventListener('click', takeBack)
    box.append(b)
  }
  $('said').replaceChildren(box)
  place()
  const leave = () => {
    // Not from under the finger or the cursor of who is on it.
    if (box.matches(':hover, :focus-within')) going = setTimeout(leave, 2000)
    else hush()
  }
  going = setTimeout(leave, back ? 12000 : 7000)
}
/** At the foot of the screen, and over the box to add with while that one is there. */
function place() {
  if (!$('said').firstChild) return
  const r = $('add').getBoundingClientRect()
  const over = r.height > 0 && r.bottom > innerHeight - 90 && r.top < innerHeight
  $('said').classList.toggle('over-add', over)
  $('said').style.bottom = over ? Math.max(0, innerHeight - r.top) + 'px' : '0'
}
function hush() {
  clearTimeout(going)
  undo = null
  $('said').replaceChildren()
}
function takeBack() {
  const back = undo
  if (!back) return
  const was = $('said').contains(document.activeElement)
  hush()
  if (was) ($('add').hidden ? $('name') : $('line')).focus({ preventScroll: true })
  act(back)
}

// ---- What is done ----

/** One after another, in the order they were done. back is what undoes it; typed goes back into its box when it did not work. */
function act(what, back, typed, box) {
  busy++
  loop++
  if (held) held.abort()
  queue = queue.then(async () => {
    let r = null
    // Each says how it is to be, so sending one again does nothing twice.
    for (const wait of [0, 1200, 4000]) {
      if (wait) await pause(wait)
      r = await ask('/list/act', Object.assign({ name: name || '' }, what), 20000)
      if (r) break
    }
    busy--
    if (r && r.said.gone) return gone()
    if (r && r.ok) {
      v = r.said.v
      last = r.said.list
      if (!busy) draw(last)
      say(r.said.said, back)
      if (what.act === 'add' && !busy) {
        const row = [...$('open').children].find((li) => li.dataset.id === r.said.id)
        if (row) row.scrollIntoView({ block: 'nearest' })
      }
    } else {
      const into = box || $('line')
      if (typed && !into.value) into.value = typed
      say(r ? r.said.error || 'That did not work. Try again in a moment.' : 'No connection. That was not saved.')
      if (!busy) {
        if (last) draw(last)
        v = ''
      }
    }
    if (!busy) listen()
  })
}
let last = null

// ---- What others do ----

/** Waits for the list to be another, as long as somebody looks at the page. */
async function listen() {
  const me = ++loop
  let slow = 0
  while (me === loop && !busy && !document.hidden) {
    const began = Date.now()
    const r = await ask(v ? '/list/wait?v=' + encodeURIComponent(v) : '/list/now', null, 70000)
    if (me !== loop) return
    if (r && r.said.gone) return gone()
    $('off').hidden = !!r
    if (r && r.ok) {
      slow = 0
      if (r.said.list) {
        v = r.said.v
        last = r.said.list
        draw(last)
      } else if (Date.now() - began < 20000) await pause(15000)
      continue
    }
    slow = Math.min(60000, slow ? slow * 2 : 2000)
    if (!list) set($('count'), r ? r.said.error || 'It does not answer just now. Trying again.' : 'No connection. Trying again.')
    await pause(r ? Math.max(15000, slow) : slow)
  }
}
/** Back in front of somebody: what there is now, at once. */
function again() {
  if (held) held.abort()
  if (busy) return
  v = ''
  listen()
}

// ---- Who this is ----

function asName() {
  $('who').hidden = !(list && list.edit && name === null)
  $('as').hidden = !(list && list.edit && name !== null)
  set($('me'), name ? 'You are ' + name + ' here.' : 'You gave no name.')
  set($('rename'), name ? 'Change it' : 'Give one')
}
function called(to) {
  name = to
  try { store && store.setItem(NAME, name) } catch {}
  asName()
  $('name').focus({ preventScroll: true })
}

$('who').addEventListener('submit', (e) => {
  e.preventDefault()
  called($('called').value.replace(/\s+/g, ' ').trim().slice(0, 40))
})
$('skip').addEventListener('click', () => called(''))
$('rename').addEventListener('click', () => {
  $('called').value = name || ''
  name = null
  asName()
  $('who').scrollIntoView({ block: 'center' })
  $('called').focus({ preventScroll: true })
})
$('add').addEventListener('submit', (e) => {
  e.preventDefault()
  const text = $('line').value.trim()
  if (!text) return
  const key = newKey()
  $('line').value = ''
  $('line').focus({ preventScroll: true })
  // There at once; the server's own takes its place.
  const row = el('li', 'still new')
  const words = el('div', 'words')
  words.append(el('span', 'title', text))
  row.append(words)
  $('open').append(row)
  $('empty').hidden = true
  row.scrollIntoView({ block: 'nearest' })
  act({ act: 'add', text, key }, { act: 'undo', key }, text)
})

document.addEventListener('keydown', (e) => {
  // The Enter that ends a word of an input method is not one to send with.
  if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) return e.preventDefault()
  const box = e.target instanceof HTMLInputElement ? e.target : null
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && undo && !(box && box.value)) {
    e.preventDefault()
    takeBack()
  }
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
  if (step && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const rows = [...document.querySelectorAll('.tick')]
    const at = rows.indexOf(document.activeElement)
    if (at >= 0 && rows[at + step]) {
      e.preventDefault()
      rows[at + step].focus()
    }
  }
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return again()
  loop++
  if (held) held.abort()
})
window.addEventListener('scroll', place, { passive: true })
window.addEventListener('resize', place)
window.addEventListener('pageshow', (e) => { if (e.persisted) again() })
window.addEventListener('online', again)
window.addEventListener('hashchange', () => { list = last = null; undo = null; empty(); again() })
if (token()) listen()
else gone()
})()
`.trim()
