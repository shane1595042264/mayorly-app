import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { MagnifyingGlass, X } from '@phosphor-icons/react'
import { meaningBy, nearest, type Meaning } from './nearby'

// Search for Settings, on the desktop's deck and on the phone. Nothing is listed by hand: the
// index is read from the page as it stands, section titles and the labels of every field, toggle
// and row, so a setting is findable the moment it exists. An element can add the words people
// would look for under `data-setting` ("passphrase" on key sync, "Google" on the account). What
// has the words typed comes first; under it what is close to them in meaning (nearby.ts), so "font
// size" finds Text size.
// Choosing a result scrolls it to the middle of the view and flashes a ring around it, then puts the
// keys on its first control, whatever that is: a field has the cursor, Space turns a switch, and the
// arrows move along a choice from the button that is chosen.

const SOURCES = '[data-setting], .side-title, .section-title, .field-label, .check > span:last-child, .row-title, .label'
const HEADINGS = '.side-title, .section-title'
/** What a found label stands for: the field, row or toggle it labels, else itself. */
const HOLDER = '[data-setting], label.field, .field, label.check, .check, .row, section'

/** As many as are shown. */
const MOST = 8

export interface SettingHit {
  el: HTMLElement
  label: string
  section: string
  extra: string
  /** What the section says of itself. */
  about?: string
}

function indexOf(root: HTMLElement): SettingHit[] {
  const out: SettingHit[] = []
  const seen = new Set<HTMLElement>()
  let section = ''
  for (const node of root.querySelectorAll<HTMLElement>(SOURCES)) {
    const own = node.getAttribute('data-setting')
    const text = (own ? own.split(',')[0] : node.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (node.matches(HEADINGS)) {
      section = text
      const el = (node.closest('section') as HTMLElement | null) ?? node
      if (!seen.has(el)) {
        seen.add(el)
        out.push({ el, label: text, section: '', extra: own ?? '', about: el.querySelector('.setting-desc, .field-help, p')?.textContent ?? '' })
      }
      continue
    }
    const el = (own ? node : (node.parentElement?.closest(HOLDER) as HTMLElement | null)) ?? node
    if (seen.has(el)) continue
    seen.add(el)
    out.push({ el, label: text.length > 60 ? `${text.slice(0, 59)}…` : text, section, extra: own ?? '' })
  }
  return out
}

/** Best first: a label that starts with the words, then one with every word in it, then a match on its section or extra words. */
export function rank(index: SettingHit[], query: string, limit = MOST): SettingHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const scored: { hit: SettingHit; score: number }[] = []
  for (const hit of index) {
    const label = hit.label.toLowerCase()
    const all = `${label} ${hit.section.toLowerCase()} ${hit.extra.toLowerCase()}`
    if (!words.every((w) => all.includes(w))) continue
    let score = 3
    if (label.startsWith(words.join(' '))) score = 0
    else if (words.every((w) => label.split(/[^a-z0-9]+/).some((t) => t.startsWith(w)))) score = 1
    else if (words.every((w) => label.includes(w))) score = 2
    scored.push({ hit, score })
  }
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((x) => x.hit)
}

let meaning: Promise<Meaning | null> | null = null
/** The table of words is two megabytes: it comes as somebody goes to the box. */
const words = () => (meaning ??= import('./settings-words.json').then((x) => meaningBy(x.default), () => ((meaning = null), null)))

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

const CONTROLS = 'input:not([type=hidden], [type=file]), textarea, select, button, [role="switch"], [role="slider"], [tabindex="0"]'
/** What stands beside a control and is none of what was looked for: whose the setting is, its shortcut, a word of help. */
const BESIDE = '.scope-mark, .key-mark, [hidden]'

/** The first control in it that can be used, the chosen one where it is a choice; itself, when it is one. */
export function firstControl(el: HTMLElement): HTMLElement | null {
  const able = (x: HTMLElement) => !x.matches(':disabled') && !x.closest(BESIDE) && x.getClientRects().length > 0
  const first = [...(el.matches(CONTROLS) ? [el] : []), ...el.querySelectorAll<HTMLElement>(CONTROLS)].find(able)
  return first?.closest('[role="radiogroup"]')?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? first ?? null
}

const ALONG: Record<string, 1 | -1> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
/** An arrow on a choice: the next button of it is chosen and has the keys, round at the ends. False for any other key or place. */
function along(e: KeyboardEvent, root: HTMLElement | null): boolean {
  const at = e.target as HTMLElement | null
  if (!ALONG[e.key] || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !at?.matches?.('[role="radio"]') || !root?.contains(at)) return false
  const all = [...(at.closest('[role="radiogroup"]')?.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)') ?? [])]
  const next = all[(all.indexOf(at) + ALONG[e.key] + all.length) % all.length]
  if (!next || next === at) return false
  next.focus()
  next.click()
  return true
}

/** To the setting: centred, ringed, and the keys on its first control once the scroll lands. */
export function jumpTo(el: HTMLElement) {
  el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' })
  el.classList.remove('setting-flash')
  // A fresh class restarts the animation when the same setting is chosen twice.
  void el.offsetWidth
  el.classList.add('setting-flash')
  window.setTimeout(() => el.classList.remove('setting-flash'), 2000)
  window.setTimeout(() => firstControl(el)?.focus({ preventScroll: true }), reduced() ? 0 : 420)
}

/** The part of the label that matched, in bold. */
function marked(label: string, query: string): ReactNode {
  const w = query.trim().split(/\s+/)[0]?.toLowerCase()
  const i = w ? label.toLowerCase().indexOf(w) : -1
  if (i < 0) return label
  return <>{label.slice(0, i)}<b>{label.slice(i, i + w.length)}</b>{label.slice(i + w.length)}</>
}

/**
 * The search box. `root` is the settings page it searches, hidden views included. The results drop
 * under the box; arrow keys and Enter work as in any list, Escape clears. On the desktop `/` focuses
 * it. `reveal` shows a hidden view holding the chosen setting, and says whether it had to.
 */
export function SettingsSearch({ root, placeholder = 'Search settings', reveal, rowKeys }: { rowKeys?: boolean; root: RefObject<HTMLElement | null>; placeholder?: string; reveal?: (el: HTMLElement) => boolean }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [means, setMeans] = useState<Meaning | null>(null)
  // What there is does not change as one types.
  const found = useRef<{ index: SettingHit[]; near: ReturnType<typeof nearest<SettingHit>> | null } | null>(null)
  const { hits, exact } = useMemo(() => {
    if (!root.current || !q.trim()) return ((found.current = null), { hits: [], exact: 0 })
    if (!found.current || (means && !found.current.near)) {
      const index = indexOf(root.current)
      found.current = { index, near: means && nearest(index, means) }
    }
    const exact = rank(found.current.index, q)
    const near = found.current.near?.(q, MOST).filter((h) => !exact.includes(h)) ?? []
    return { hits: [...exact, ...near].slice(0, MOST), exact: exact.length }
  }, [q, root, means])

  useEffect(() => setSel(0), [q])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (rowKeys || e.key !== '/' || e.altKey || e.ctrlKey || e.metaKey) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return
      e.preventDefault()
      input.current?.focus()
    }
    // Before whoever else goes by the arrows: on a button of a choice they are the choice's.
    const onArrow = (e: KeyboardEvent) => {
      if (rowKeys && (e.isComposing || e.keyCode === 229 || e.key === 'ArrowUp' || e.key === 'ArrowDown')) return
      if (!along(e, root.current)) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keydown', onArrow, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keydown', onArrow, true)
    }
  }, [root, rowKeys])

  const choose = (hit: SettingHit | undefined) => {
    if (!hit) return
    setOpen(false)
    input.current?.blur()
    // A setting in a view that is not showing: the page shows it first, and the jump waits a frame for it.
    if (reveal?.(hit.el)) requestAnimationFrame(() => requestAnimationFrame(() => jumpTo(hit.el)))
    else jumpTo(hit.el)
  }

  return (
    <div className="settings-search" role="search" onBlur={rowKeys ? (e) => {
      // On the web, Down gives the result itself the focus.
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
    } : undefined}>
      <MagnifyingGlass size={18} className="settings-search-icon" aria-hidden />
      <input
        ref={input}
        type="search"
        value={q}
        placeholder={placeholder}
        aria-label="Search settings"
        aria-expanded={open && hits.length > 0}
        aria-controls="settings-search-results"
        role="combobox"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        onFocus={() => {
          setOpen(true)
          found.current = null
          void words().then((m) => setMeans(() => m))
        }}
        onBlur={rowKeys ? undefined : () => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (rowKeys && (e.nativeEvent.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey)) return
          e.stopPropagation()
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setSel((n) => Math.min(hits.length - 1, n + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setSel((n) => Math.max(0, n - 1))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            choose(hits[sel])
          } else if (e.key === 'Escape') {
            setQ('')
            input.current?.blur()
          }
        }}
      />
      {q && (
        <button type="button" className="settings-search-clear" aria-label="Clear the search" onMouseDown={(e) => e.preventDefault()} onClick={() => setQ('')}>
          <X size={14} />
        </button>
      )}
      {open && q.trim() && (
        <ul className="settings-search-results" id="settings-search-results" role="listbox">
          {hits.map((h, i) => (
            <Fragment key={i}>
              {i === exact && <li className="settings-search-near caps" role="presentation">Close to that</li>}
              <li role="option" aria-selected={i === sel} style={{ '--i': i } as React.CSSProperties}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setSel(i)} onClick={() => choose(h)}>
                  <span className="settings-search-label">{i < exact ? marked(h.label, q) : h.label}</span>
                  {h.section && <span className="settings-search-section">{h.section}</span>}
                </button>
              </li>
            </Fragment>
          ))}
          {hits.length === 0 && <li className="settings-search-none">Nothing in Settings like that.</li>}
        </ul>
      )}
    </div>
  )
}
