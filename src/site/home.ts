import { digits, initial, reduce } from './clock'
import { download, type DownloadChoice } from '../shared/download'
import { reading, type Reading } from './lines'
import { lettersFor, markSaid } from '../renderer/src/lib/lettersFor'

const get = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const phone = matchMedia('(max-width: 719px)')
const input = get<HTMLInputElement>('#line')
const hud = get('#hud')
const pet = get('#pet')
const sign = get('#sign')
const sit = get<HTMLButtonElement>('#sit')
const swap = get<HTMLButtonElement>('#swap')
const tasks = [...document.querySelectorAll<HTMLElement>('.tasks > div')]
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
let clock = initial
let current = reading('study: Read chapter seven', Date.now(), zone)

function parts({ parts }: Reading) {
  return parts.map(({ kind, label }) => {
    const part = document.createElement('span')
    part.className = 'part'
    const shape = get<HTMLTemplateElement>('#icon-' + kind)
    if (shape) part.append(shape.content.cloneNode(true))
    part.append(label)
    return part
  })
}

function preview() {
  const read = reading(input.value, Date.now(), zone)
  get('#parts').replaceChildren(...parts(read))
  get('#notice').textContent = ''
  input.setCustomValidity(input.value.trim() ? '' : 'Write a task first.')
}

let typing: number | undefined
let example = ''
function stop() {
  clearInterval(typing)
  typing = undefined
  example = ''
}
input.addEventListener('input', () => { stop(); preview() })
input.addEventListener('focus', () => input.select(), { once: true })
for (const button of document.querySelectorAll<HTMLButtonElement>('.examples button')) {
  button.addEventListener('click', () => {
    stop()
    const line = button.textContent!
    input.focus()
    const type = (n: number) => {
      input.value = line.slice(0, n)
      input.scrollLeft = input.scrollWidth
      preview()
      if (n === line.length) stop()
    }
    if (reduced.matches) return type(line.length)
    example = line
    let n = 0
    type(++n)
    typing = window.setInterval(() => type(++n), 25)
  })
}

get('#capture').addEventListener('submit', (e) => {
  e.preventDefault()
  if (example) {
    input.value = example
    preview()
  }
  stop()
  current = reading(input.value.trim(), Date.now(), zone)
  const row = document.createElement('tr')
  const labels = document.createElement('div')
  labels.className = 'parts'
  labels.append(...parts(current))
  if (!labels.childElementCount) labels.append('Tray')
  row.insertCell().textContent = current.line
  row.insertCell().append(labels)
  get('#own')?.remove()
  row.id = 'own'
  get('#sheet').prepend(row)
  get('#notice').textContent = 'On the timer: ' + current.title
  input.blur()
  show(true)
  act('start')
})

function flyCoin() {
  if (hud.hidden || phone.matches || reduced.matches) return
  const to = get('.coins .coin')
  const from = pet.getBoundingClientRect()
  const end = to.getBoundingClientRect()
  const coin = to.cloneNode() as HTMLImageElement
  coin.setAttribute('aria-hidden', 'true')
  coin.style.position = 'absolute'
  to.before(coin)
  const dx = from.x + (from.width - end.width) / 2 - end.x
  const flight = coin.animate(Array.from({ length: 17 }, (_, i) => ({
    transform: `translate(${Math.round(dx * (1 - i / 16))}px, ${Math.round(-48 * Math.sin(i * Math.PI / 16))}px)`,
  })), { duration: 400, easing: 'steps(16, end)' })
  flight.onfinish = flight.oncancel = () => coin.remove()
}

function write(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value
}
function act(action: Parameters<typeof reduce>[1]) {
  const last = clock
  clock = reduce(clock, action, performance.now())
  const { mode, coins, left, active, times } = clock
  if (action === 'tick' && last.last !== null && last.mode === mode && last.coins === coins &&
    Math.ceil(left / 1000) === Math.ceil(last.left / 1000) &&
    Math.floor(times[active] / 1000) === Math.floor(last.times[active] / 1000)) return
  if (coins > last.coins) flyCoin()
  const code = get('#sign b')
  code.dataset.code = current.code
  write(code, current.code)
  write(get('#title'), mode === 'work' ? current.title : mode === 'rest' ? 'Rest' : 'On the couch')
  write(get('#sign time'), digits(Math.ceil(left / 1000)))
  write(get('.coins span'), String(coins))
  write(get('#balance'), String(coins))
  hud.dataset.mode = mode
  sit.setAttribute('aria-disabled', String(!coins || mode === 'couch'))
  write(get('#cost'), mode === 'couch' ? 'On the couch' : !coins ? 'Insert coin: only work pays them' : '')
  get('.tasks').classList.toggle('switched', active === 1)
  tasks.forEach((task, i) => {
    if (active === i) task.setAttribute('aria-current', 'true')
    else task.removeAttribute('aria-current')
    write(task.querySelector('time')!, digits(Math.floor(times[i] / 1000)))
  })
  if (action === 'swap') write(get('#active'), 'Timing ' + tasks[active].querySelector('span')!.textContent)
}

sit.addEventListener('click', () => {
  if (sit.getAttribute('aria-disabled') === 'true') return
  show(true)
  act('sit')
})
swap.addEventListener('click', () => act('swap'))
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.key.toLowerCase() !== 'q') return
  if ((e.target as Element).closest('input, textarea, select, [contenteditable]')) return
  act('swap')
})

// Everything has a key, here as in the app: F puts a letter on each thing on the screen, and typing it goes there.
const cap = get<HTMLButtonElement>('#letters')
let tags: { mark: string; el: HTMLElement; tag: HTMLElement }[] = []
let begun = ''
function away() {
  tags.forEach(({ tag }) => tag.remove())
  tags = []
  begun = ''
  cap.setAttribute('aria-pressed', 'false')
}
function letters() {
  const here = [...document.querySelectorAll<HTMLElement>('a, button:not(.cap), label.button, summary, #line')].filter((el) => {
    const r = el.getBoundingClientRect()
    const over = r.width && document.elementFromPoint(Math.max(1, r.x) + Math.min(r.width / 2, 12), r.y + r.height / 2)
    return !!over && el.contains(over)
  })
  const marks = lettersFor(here.map((el) => el.getAttribute('aria-label') ?? (el === input ? 'Type' : el.textContent ?? '')), ['f', 'q'])
  tags = here.map((el, i) => {
    const tag = document.createElement('kbd')
    const r = el.getBoundingClientRect()
    tag.className = 'letter'
    tag.setAttribute('aria-hidden', 'true')
    tag.textContent = markSaid(marks[i])
    tag.style.left = Math.max(2, Math.round(r.x) - 8) + 'px'
    tag.style.top = Math.max(2, Math.round(r.y) - 10) + 'px'
    document.body.append(tag)
    return { mark: marks[i], el, tag }
  })
  cap.setAttribute('aria-pressed', 'true')
}
cap.addEventListener('click', () => (tags.length ? away() : letters()))
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.key === 'Shift') return
  if (!tags.length) {
    if (e.key.toLowerCase() !== 'f' || e.repeat || (e.target as Element).closest('input')) return
    e.preventDefault()
    return letters()
  }
  const left = tags.filter((t) => t.mark.startsWith(begun + e.key.toLowerCase()))
  if (!left.length) {
    if (e.key === 'Escape' || e.key.length === 1) e.preventDefault()
    return away()
  }
  e.preventDefault()
  begun += e.key.toLowerCase()
  if (left[0].mark === begun) {
    const { el } = left[0]
    away()
    return el === input ? input.focus() : el.click()
  }
  for (const { mark, tag } of tags) {
    const rest = document.createElement('i')
    rest.textContent = markSaid(begun)
    tag.hidden = !mark.startsWith(begun)
    tag.replaceChildren(rest, markSaid(mark.slice(begun.length)))
  }
}, true)
for (const what of ['scroll', 'resize', 'blur']) addEventListener(what, away, { passive: true })
addEventListener('pointerdown', (e) => { if (!cap.contains(e.target as Node)) away() }, true)

function show(visible: boolean) {
  hud.hidden = !visible
  document.body.classList.toggle('with-pet', visible)
}
get('#away').addEventListener('click', () => show(false))
input.addEventListener('focus', () => hud.classList.add('typing'))
input.addEventListener('blur', () => hud.classList.remove('typing'))
document.addEventListener('focusin', (e) => {
  if (phone.matches || hud.hidden || !(e.target instanceof HTMLElement) || hud.contains(e.target)) return
  const target = e.target.id === 'meeting' ? get('label[for=meeting]') : e.target
  const r = target.getBoundingClientRect()
  const h = hud.getBoundingClientRect()
  if (r.bottom > h.top && r.top < h.bottom && r.right > h.left && r.left < h.right) {
    target.scrollIntoView({ block: 'center' })
  }
})

// Keep a dragged timer inside the window, also when its task changes or the window gets smaller.
let drag: { id: number; x: number; y: number; prior: string } | null = null
let moved = false
function place(x: number, y: number) {
  const left = Math.max(0, Math.min(innerWidth - hud.offsetWidth, x))
  const floor = phone.matches ? innerHeight - parseFloat(getComputedStyle(document.body, '::after').height) : 0
  const top = Math.max(floor, Math.min(innerHeight - hud.offsetHeight, y))
  hud.style.left = Math.round(left) + 'px'
  hud.style.top = Math.round(top) + 'px'
  hud.style.bottom = hud.style.right = 'auto'
}
pet.addEventListener('pointerdown', (e) => {
  if (drag || e.button !== 0) return
  moved = false
  const r = hud.getBoundingClientRect()
  drag = { id: e.pointerId, x: e.clientX - r.x, y: e.clientY - r.y, prior: hud.style.cssText }
  pet.setPointerCapture(e.pointerId)
})
pet.addEventListener('pointermove', (e) => {
  if (drag?.id !== e.pointerId) return
  const x = e.clientX - drag.x, y = e.clientY - drag.y
  if (!moved && Math.hypot(x - hud.offsetLeft, y - hud.offsetTop) < 4) return
  moved = true
  place(x, y)
})
pet.addEventListener('pointercancel', (e) => {
  if (drag?.id === e.pointerId) hud.style.cssText = drag.prior
})
pet.addEventListener('lostpointercapture', () => { drag = null })
pet.addEventListener('click', (e) => {
  if (!moved || e.detail === 0) place(hud.offsetLeft > 24 ? 12 : innerWidth - hud.offsetWidth - 12, hud.offsetTop)
})
pet.addEventListener('keydown', (e) => {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
  e.preventDefault()
  const r = hud.getBoundingClientRect()
  const dx = e.key === 'ArrowLeft' ? -24 : e.key === 'ArrowRight' ? 24 : 0
  const dy = e.key === 'ArrowUp' ? -24 : e.key === 'ArrowDown' ? 24 : 0
  place(r.x + dx, r.y + (phone.matches ? 0 : dy))
})
addEventListener('resize', () => { if (!drag) hud.removeAttribute('style') })
new ResizeObserver(() => {
  if (hud.style.left && !hud.hidden) place(hud.offsetLeft, hud.offsetTop)
}).observe(sign)

const customDownload = get<HTMLDetailsElement>('#custom-download')
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !customDownload.open) return
  e.preventDefault()
  customDownload.open = false
  customDownload.querySelector('summary')?.focus()
})
addEventListener('pointerdown', (e) => {
  if (customDownload.open && !customDownload.contains(e.target as Node)) customDownload.open = false
})
for (const link of customDownload.querySelectorAll<HTMLAnchorElement>('a')) {
  link.addEventListener('click', () => { customDownload.open = false })
}

function setIcon(target: HTMLElement, id: string | null) {
  if (!id) {
    target.replaceChildren()
    target.hidden = true
    return
  }
  const shape = get<HTMLTemplateElement>('#icon-' + id)
  target.replaceChildren(shape.content.cloneNode(true))
  target.hidden = false
}

function markHere(choice: DownloadChoice | null) {
  for (const el of document.querySelectorAll('.this-here')) el.remove()
  for (const el of document.querySelectorAll('[data-current]')) el.removeAttribute('data-current')
  if (!choice) return
  const badge = () => {
    const tag = document.createElement('span')
    tag.className = 'this-here'
    tag.textContent = 'This computer'
    return tag
  }
  const customLink = document.querySelector<HTMLAnchorElement>(`.custom-panel a[data-file="${choice.file}"]`)
  if (customLink) {
    customLink.setAttribute('data-current', 'true')
    customLink.append(badge())
  }
  const group = document.querySelector<HTMLElement>(`.dl-group[data-os="${choice.os}"]`)
  if (group) {
    group.setAttribute('data-current', 'true')
    group.querySelector('h3')?.append(badge())
    group.parentElement?.prepend(group)
    // Its button is for this very computer: on a Mac with Intel, or Linux on ARM, the two change places.
    const own = group.querySelector<HTMLAnchorElement>(`.dl-more a[data-file="${choice.file}"]`)
    const button = group.querySelector<HTMLAnchorElement>('.button')!
    const what = group.querySelector<HTMLElement>('.dl-more span')!
    if (own) {
      const [href, label] = [button.getAttribute('href')!, what.textContent!]
      button.href = own.href
      write(what, own.textContent + ', or')
      own.href = href
      write(own, label.replace(', or', ''))
    }
  }
}

function applyDownload(choice: DownloadChoice | null) {
  const hero = get<HTMLAnchorElement>('#download')
  const heroIcon = get<HTMLElement>('#download .dl-icon')
  const heroLabel = get<HTMLElement>('#download .dl-label')
  const header = get<HTMLAnchorElement>('#header-download')
  const headerOpen = get<HTMLAnchorElement>('.header-open')
  const intel = get<HTMLAnchorElement>('#intel-link')
  const inBrowser = get<HTMLElement>('#in-browser')
  if (choice) {
    hero.href = '/download/' + choice.file
    setIcon(heroIcon, choice.os)
    write(heroLabel, 'Download for ' + choice.name)
    header.href = '/download/' + choice.file
    write(header, 'Download')
    headerOpen.hidden = false
    inBrowser.hidden = false
    intel.hidden = !choice.intelAlso
  } else {
    hero.href = '/app/'
    setIcon(heroIcon, null)
    write(heroLabel, 'Open Mayorly')
    header.href = '/app/'
    write(header, 'Open Mayorly')
    headerOpen.hidden = true
    // The button says so already.
    inBrowser.hidden = true
    intel.hidden = true
  }
  markHere(choice)
}

type Hints = { getHighEntropyValues(keys: string[]): Promise<{ architecture?: string }> }
async function computer() {
  const agent = navigator.userAgent
  const touch = navigator.maxTouchPoints ?? 0
  const hints = (navigator as Navigator & { userAgentData?: Hints }).userAgentData
  if (!hints) return applyDownload(download(agent, '', touch))
  const info = await hints.getHighEntropyValues(['architecture']).catch(() => null)
  applyDownload(download(agent, info?.architecture, touch))
}

for (const item of document.querySelectorAll<HTMLElement>('[hidden]:not([data-dynamic])')) item.hidden = false
input.readOnly = false
if (input.clientWidth < 470) input.value = input.clientWidth < 280 ? 'home: dentist ~15' : 'home: dentist fri ~15'
document.body.classList.add('interactive')
show(true)
preview()
void computer()
let interval: number | undefined
function visibility() {
  clearInterval(interval)
  act(document.hidden ? 'hide' : 'tick')
  if (!document.hidden) interval = window.setInterval(() => act('tick'), 250)
}
document.addEventListener('visibilitychange', visibility)
visibility()
