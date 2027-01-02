import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowCounterClockwise, ArrowRight, ChatText, Command as CommandIcon, Couch, Gear, Keyboard, ListChecks, Notebook, Play, Plus, Repeat, SquaresFour, type Icon } from '@phosphor-icons/react'
import { blockView, findTasks, foldSearch, type FoundTask, type Ledger, type MayorlyState } from '@core/index'
import { commandOf, commandsOf, keyOfCommand, nowOf, saidOf, searchCommands, stepped, valueFrom, type Command, type Value } from '../../../shared/commands'
import type { UiMode } from '../../../shared/bridge'
import { partOf } from '../../../shared/premium'
import type { Told } from '../../../shared/tell'
import { bridge } from '../bridge'
import { HERE, useCommandKey } from '../lib/keyCapture'
import { openLedger } from '../lib/deckTab'
import { actionFor, keyLabel, keysFor, recordUse, usesOf } from '../lib/keymap'
import { hotkeyLabel } from '../lib/keys'
import { meaningBy, nearest, type Meaning } from '../lib/nearby'
import { PremiumTag, toPremium } from '../lib/premium'
import { run, takeWanted, valueNow } from '../lib/run'
import { sfx } from '../lib/sound'
import { useDraft } from '../lib/useDraft'
import { aiReads, dispatch, useAi } from '../store'
import { readerWords } from '../../../shared/ask'
import { Box } from './Box'
import { plan } from './Capture'
import { titleShown } from '../../../shared/links'

// Do anything (Option+K): every action, setting, page, ledger and task in one box, by its name or by what one means. Enter
// does it. A setting shows what it is and takes a value as it is typed ("focus 45", "sound off") or with the arrows; Tab
// gives any line a shortcut of its own. What there is comes from shared/commands.ts. What is none of it goes the way a
// sentence said out loud goes, to an AI of the person's own where it needs one (shared/tell.ts), and is answered here.

type Row =
  | { kind: 'do'; c: Command; value?: Value }
  | { kind: 'task'; f: FoundTask }
  | { kind: 'one'; value: Value; label: string }
  /** The ledger a new section goes into. */
  | { kind: 'into'; l: Ledger }
  | { kind: 'new' }
  | { kind: 'tell' }
  | { kind: 'pick'; of: NonNullable<Told['options']>[number] }
  | { kind: 'undo' }

const MOST = 9
const SECTION = 'new:section'
const rowId = (i: number) => `palette-row-${i}`
const idOfTask = (f: FoundTask) => (f.kind === 'entry' ? `start:e:${f.entry.id}` : `start:c:${f.item.id}`)
const titleOf = (f: FoundTask) => (f.kind === 'entry' ? f.entry.title : f.item.title)

/** What is close in meaning, once the table of words is there: two megabytes, read as the box first opens. */
let words: Promise<Meaning | null> | null = null
const readWords = () => (words ??= import('../lib/settings-words.json').then((x) => meaningBy(x.default), () => ((words = null), null)))

const ICONS: Record<string, Icon> = { Desk: Play, Ledger: Notebook, Section: Notebook, Superset: Repeat, 'Go to': ArrowRight, New: Plus, Task: ListChecks, Couch: Couch, Lists: ListChecks, App: SquaresFour, Anywhere: CommandIcon, Pet: SquaresFour }

/** With nothing typed: what the desk wants now, then what is done here most. */
function offered(s: MayorlyState, all: Command[]): Command[] {
  const live = blockView(s, Date.now())
  const now = !live ? ['do:flow', 'do:pomodoro', 'key:scheduled', 'key:capture']
    : live.block.kind === 'rest' ? ['key:skipRest', 'key:chore', 'key:pause', 'do:stand'] : ['key:pause', 'key:clear', 'do:rest', 'do:back', 'do:skip', 'do:stand']
  const often = all.map((c) => [usesOf(c.id), c] as const).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).map(([, c]) => c.id)
  const ids = [...new Set([...now, ...often, 'go:Calendar', 'set:eyes.on', 'set:sound', 'set:focusMin', 'at:keys', 'go:keymap'])].slice(0, MOST)
  return ids.flatMap((id) => all.find((c) => c.id === id) ?? [])
}

export function Palette({ s, close, open }: { s: MayorlyState; close: () => void; open: (m: UiMode) => void }) {
  const [text, setText] = useDraft('palette', 'palette-input')
  const [picked, setPicked] = useState(0)
  /** Inside one setting: its choices, or its number. Or in New section, which asks for its ledger. */
  const [inside, setInside] = useState<string | null>(() => takeWanted())
  /** The ledger whose page stood here before this box did. */
  const [ledgerOn] = useState(openLedger)
  /** The line whose shortcut is being pressed. */
  const [keyFor, setKeyFor] = useState<Command | null>(null)
  /** Asked once whether it is meant. */
  const [sure, setSure] = useState<string | null>(null)
  const [means, setMeans] = useState<Meaning | null>(null)
  const input = useRef<HTMLInputElement>(null)
  /** Something asked for in a sentence: on its way, or what came of it. */
  const [told, setTold] = useState<{ text: string; is: Told | null } | null>(null)
  const ai = useAi()
  const here = useRef(true)
  useEffect(() => () => void (here.current = false), [])
  useEffect(() => void readWords().then((m) => setMeans(() => m)), [])

  const all = useMemo(() => commandsOf(s, HERE), [s])
  const near = useMemo(() => means && nearest(all.map((c) => ({ label: c.title, section: c.group, extra: c.words, c })), means), [all, means])
  const query = text.trim()
  const setting = inside ? commandOf(s, inside, HERE) : null
  const create = useMemo(() => plan(text, s, { tasks: true }), [text, s])

  const rows = useMemo<Row[]>(() => {
    if (inside === SECTION) return s.ledgers.filter((l) => !query || foldSearch(`${l.code} ${l.name}`).includes(foldSearch(query))).map((l): Row => ({ kind: 'into', l }))
    if (setting?.is) {
      const { is } = setting
      const has = (label: string) => !query || label.toLowerCase().includes(query.toLowerCase())
      if (is.kind === 'on') return [true, false].map((v): Row => ({ kind: 'one', value: v, label: saidOf(is, v) })).filter((r) => r.kind === 'one' && has(r.label))
      if (is.kind === 'one') return is.of.filter(([, label]) => has(label)).map(([value, label]): Row => ({ kind: 'one', value, label }))
      const typed = valueFrom(is, /\d/.test(query) ? Number(query.replace(/[^\d]/g, '')) : null)
      const v = Number(valueNow(setting))
      const some = [...new Set([v, ...[1, 2, 3, 4].map((n) => is.min + Math.round(((is.max - is.min) * n) / 5 / is.step) * is.step)])].sort((a, b) => a - b)
      return (typed !== null ? [typed] : some).map((value): Row => ({ kind: 'one', value, label: saidOf(is, value) }))
    }
    if (told?.is && !query) return [...(told.is.options ?? []).map((of): Row => ({ kind: 'pick', of })), ...(told.is.undoes ? [{ kind: 'undo' } as const] : [])]
    if (told && !told.is) return []
    // An answer to what it asked back is that, whatever else it may be.
    if (told?.is?.asks) return [{ kind: 'tell' }]
    if (!query) return offered(s, all).map((c): Row => ({ kind: 'do', c }))
    if (query.startsWith('/')) return [{ kind: 'new' }]
    const hits = searchCommands(all, query, usesOf)
    const tasks = findTasks(s, query, 4)
    const strong = hits.filter((h) => h.value !== undefined || h.rank <= 3)
    const weak = hits.filter((h) => !strong.includes(h))
    const found = new Set(hits.map((h) => h.command.id))
    const like = hits.length < 6 ? (near?.(query, 6) ?? []).map((x) => x.c).filter((c) => !found.has(c.id)) : []
    // A sentence, or a word nothing here has: said to Mayorly. First where nothing by that name was found.
    const tells = query.includes(' ')
    const known = strong.length > 0 || tasks.length > 0
    const line = (h: (typeof hits)[number]): Row => ({ kind: 'do', c: h.command, ...(h.value === undefined ? {} : { value: h.value }) })
    return [
      ...(tells && !known ? [{ kind: 'tell' } as const] : []),
      ...[...strong.slice(0, 6).map(line), ...tasks.map((f): Row => ({ kind: 'task', f })), ...weak.map(line), ...like.map((c): Row => ({ kind: 'do', c }))].slice(0, MOST),
      ...(tells && known ? [{ kind: 'tell' } as const] : []),
      ...(create.run && !tasks.some((f) => titleOf(f).toLowerCase() === query.toLowerCase()) ? [{ kind: 'new' } as const] : []),
    ]
  }, [s, all, near, query, inside, setting, create, told])
  const at = Math.min(picked, Math.max(0, rows.length - 1))
  // Done, and nothing more was typed: it goes by itself. An answer stays to be read, and a question to be answered.
  const over = !!told?.is?.undoes && !told.is.asks && !told.is.options && !text && picked < 0
  useEffect(() => {
    if (!over) return
    const t = setTimeout(close, 4000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over])
  const row = rows[at] as Row | undefined
  useEffect(() => setSure(null), [at, text])
  // The value that stands is where the list of a choice begins.
  useEffect(() => {
    if (!setting?.is) return
    const now = valueNow(setting)
    const i = rows.findIndex((r) => r.kind === 'one' && r.value === now)
    if (i >= 0) setPicked(i)
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inside])

  const enter = (id: string | null) => {
    setInside(id)
    setText('')
    setPicked(0)
    sfx.tick()
  }
  /** `picked`: one of the tasks it asked about. */
  const say = async (words: string, picked?: string) => {
    const mine = { text: words, is: null as Told | null }
    setTold(mine)
    setText('')
    setPicked(0)
    const is = await bridge.tell(words, picked).catch((e: unknown): Told => ({ says: e instanceof Error ? e.message : 'That did not work' }))
    if (!here.current) return
    setTold((t) => (t === mine ? { text: words, is } : t))
    // Undo is there, and never what the next Enter does: that one means it was read.
    setPicked(is.options?.length ? 0 : -1)
  }
  const act = (r: Row | undefined, stay = false) => {
    if (!r) return
    if (r.kind === 'tell') return void say(query)
    if (r.kind === 'undo') return void say('undo')
    if (r.kind === 'pick') return void say(r.of.title, r.of.id)
    if (r.kind === 'one' && setting) {
      recordUse(setting.id)
      run(setting.id, r.value, open)
      return stay ? undefined : close()
    }
    if (r.kind === 'into') return void run(SECTION, r.l.id, open)
    if (r.kind === 'task') {
      void dispatch(r.f.kind === 'entry' ? { type: 'desk/select', entryId: r.f.entry.id, ledgerId: r.f.entry.ledgerId } : { type: 'desk/select', leisureId: r.f.item.id })
      return close()
    }
    if (r.kind === 'new') {
      if (!create.run) return
      create.run()
      return close()
    }
    if (r.kind !== 'do') return
    const { c, value } = r
    if (c.sure && sure !== c.id) return setSure(c.id)
    // A choice or a number with nothing said of what it should be: what it can be.
    if (c.is && c.is.kind !== 'on' && value === undefined) return enter(c.id)
    if (waits(c)) return toPremium(), close()
    recordUse(c.id)
    const at = c.id === SECTION ? ledgerOn ?? undefined : value
    if (c.id === SECTION && !at && s.ledgers.length > 1) return enter(c.id)
    if (run(c.id, at, open) && !(stay && c.is)) close()
  }
  /** A setting of something that waits for an AI here. */
  const waits = (c: Command) => {
    const part = c.id.startsWith('set:') ? partOf(c.id.slice(4))?.id : undefined
    return !!part && !!(part === 'ask' ? ai.askLocked : ai.locked)
  }
  /** A setting changed where it stands, with the arrows. */
  const nudge = (r: Row | undefined, by: 1 | -1): boolean => {
    const c = r?.kind === 'do' ? r.c : null
    if (!c?.is) return false
    if (waits(c)) return true
    const now = valueNow(c)!
    const next = c.is.kind === 'on' ? by > 0 : stepped(c.is, now, by)
    if (next !== now) {
      recordUse(c.id)
      run(c.id, next, open)
      sfx.tick()
    }
    return true
  }
  const commandFor = (r: Row | undefined): Command | null => (r?.kind === 'do' ? r.c : r?.kind === 'task' ? commandOf(s, idOfTask(r.f), HERE) : null)

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') return inside ? enter(null) : text && told ? setText('') : close()
    // It is said and read: Enter with nothing more to say is the end of it.
    if (e.key === 'Enter' && told?.is && !text && !row) return close()
    if (told?.is?.undoes && !text && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') return e.preventDefault(), void say('undo')
    if (e.key === 'Backspace' && !text && inside) return enter(null)
    const action = actionFor(e.nativeEvent, 'palette', s.settings)
    if (!action || (action !== 'palette.down' && action !== 'palette.up' && action !== 'palette.more' && action !== 'palette.less' && e.repeat)) return
    if (action === 'palette.more' || action === 'palette.less') {
      if (!nudge(row, action === 'palette.more' ? 1 : -1)) return
    } else if (action === 'palette.run' || action === 'palette.stay') act(row, action === 'palette.stay')
    else if (action === 'palette.key') {
      const c = commandFor(row)
      if (c) setKeyFor(c)
    } else if (rows.length) setPicked(at < 0 ? (action === 'palette.down' ? 0 : rows.length - 1) : (at + (action === 'palette.down' ? 1 : rows.length - 1)) % rows.length)
    e.preventDefault()
    recordUse(action)
  }

  const reader = (ai.reads ? readerWords(ai.reads) : null) ?? (aiReads(ai) ? 'Your AI reads it' : null)
  const label = (id: string) => keysFor(id, s.settings).map(keyLabel).join(' / ')
  const line = (r: Row, i: number) => {
    const props = {
      id: rowId(i), role: 'option' as const, 'aria-selected': i === at, className: `find-row palette-row ${i === at ? 'is-on' : ''}`,
      onPointerMove: () => setPicked(i), style: { '--i': i } as React.CSSProperties, onClick: () => act(r),
    }
    if (r.kind === 'pick') return <li key={r.of.id} {...props}><ListChecks size={16} className="find-code" aria-hidden /><span className="find-title">{r.of.title}</span><span className="find-meta">{r.of.where}</span></li>
    if (r.kind === 'undo') return <li key="undo" {...props}><ArrowCounterClockwise size={16} className="find-code" aria-hidden /><span className="find-title">Undo</span><span className="find-meta" /></li>
    if (r.kind === 'tell') {
      return (
        <li key="tell" {...props}>
          <ChatText size={16} className="find-code" aria-hidden />
          <span className="find-title">{told?.is?.asks ? 'Answer' : 'Ask Mayorly to do it'}</span>
          <span className="find-meta">{reader ?? 'Only what the commands know'}</span>
        </li>
      )
    }
    if (r.kind === 'one') {
      return <li key={String(r.value)} {...props}><span className="find-code" /><span className="find-title">{r.label}</span><span className="find-meta">{setting && r.value === valueNow(setting) ? 'Now' : ''}</span></li>
    }
    if (r.kind === 'into') {
      return <li key={r.l.id} {...props}><Notebook size={16} className="find-code" aria-hidden /><span className="find-title">{r.l.name}</span><span className="find-meta">{r.l.sections?.map((x) => x.name).join(', ') || r.l.code}</span></li>
    }
    if (r.kind === 'new') {
      return (
        <li key="new" {...props}>
          <Plus size={16} className="find-code" aria-hidden />
          <span className="find-title">{query.startsWith('/') ? 'Run' : 'Add as a task'}</span>
          <span className={`find-meta tone-${create.tone}`}>{create.text}</span>
        </li>
      )
    }
    const c = commandFor(r)
    if (!c) return null
    const I = r.kind === 'task' ? (r.f.kind === 'entry' ? ListChecks : Couch) : c.is ? Gear : ICONS[c.group] ?? ArrowRight
    const key = keyOfCommand(s.settings, c)
    const now = c.is ? valueNow(c)! : undefined
    const to = r.kind === 'do' ? r.value : undefined
    const asks = sure === c.id && c.sure
    return (
      <li key={c.id} {...props}>
        <I size={16} className="find-code" aria-hidden />
        <span className="find-title">{asks ? <span className="tone-order">{c.sure}</span> : r.kind === 'task' ? titleShown(titleOf(r.f)) : c.title}{/* What it comes to at this moment, where that is worth saying: "5 min" beside Rest now. */}{!asks && <span className="palette-group">{nowOf(s, c.id, Date.now()) || c.group}</span>}</span>
        <span className="find-meta">
          {waits(c) && <PremiumTag />}
          {c.is && !waits(c) && <span className={`palette-value ${c.is.kind === 'on' && now ? 'is-true' : ''}`}>{saidOf(c.is, now!)}{to !== undefined && to !== now && <> <ArrowRight size={11} aria-label="to" /> <b>{saidOf(c.is, to)}</b></>}</span>}
          {key && <i className="key">{hotkeyLabel(key)}</i>}
        </span>
      </li>
    )
  }

  return (
    <Box
      label="Do anything"
      hold={!!keyFor}
      close={keyFor ? undefined : close}
      className="capture find palette"
      initial={{ opacity: 0, y: -18, scale: 0.86, rotate: -2 }}
      animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
      exit={{ opacity: 0, y: -12, scale: 0.96, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 520, damping: 18 }}
    >
      <label className="capture-label caps" htmlFor="palette-input">{setting ? `Do anything / ${setting.title}` : 'Do anything'}</label>
      <div className="capture-line">
        <CommandIcon size={18} weight="bold" className="capture-caret" aria-hidden />
        <input
          ref={input}
          id="palette-input"
          autoFocus
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls="palette-list"
          aria-activedescendant={row ? rowId(at) : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setPicked(0)
            // Something new, and not an answer: what came of the last is over.
            if (told?.is && !told.is.asks && e.target.value) setTold(null)
          }}
          onKeyDown={onKey}
          placeholder={told ? (told.is?.asks ? 'Your answer' : told.is ? 'Anything else?' : '') : !setting ? 'A setting, a page, a task, or what you want: focus 45' : setting.is?.kind === 'number' ? `${setting.is.min} to ${setting.is.max}${setting.is.unit === '%' ? '%' : setting.is.unit ? ' minutes' : ''}` : inside === SECTION ? 'Which ledger' : 'Which one'}
        />
      </div>
      <div className="capture-under">
        {told && (
          <div className="palette-told" role="status" aria-live="polite">
            <span className="palette-said">{told.text}</span>
            {told.is ? <p>{told.is.says}</p> : <p className="is-at-it">{reader ? 'Reading it' : 'One moment'}<i /><i /><i /></p>}
          </div>
        )}
        {keyFor ? <KeyFor c={keyFor} done={() => (setKeyFor(null), setTimeout(() => input.current?.focus()))} /> : rows.length === 0 ? told ? null : (
          <p className="capture-preview">{inside === SECTION ? 'No ledger of that name.' : setting ? 'That is none of what it can be.' : 'Nothing like that.'}</p>
        ) : (
          <ul className="find-list" id="palette-list" role="listbox" aria-label="Everything">{rows.map(line)}</ul>
        )}
        {!keyFor && (
          <footer className="hint-row">
            <Hint k={label('palette.run')}>{row?.kind === 'do' && waits(row.c) ? 'See Premium' : row?.kind === 'do' && row.c.is ? (row.c.is.kind === 'on' ? 'Turn' : row.value === undefined ? 'Choose' : 'Set') : row?.kind === 'new' ? 'Add' : row?.kind === 'one' ? 'Set' : row?.kind === 'tell' ? (told?.is?.asks ? 'Answer' : 'Ask') : row?.kind === 'pick' || row?.kind === 'into' ? 'That one' : row?.kind === 'undo' ? 'Undo' : told ? 'Close' : 'Do'}</Hint>
            {row?.kind === 'do' && row.c.is && !waits(row.c) && <Hint k={`${label('palette.less')} ${label('palette.more')}`}>Change it here</Hint>}
            {commandFor(row) && <Hint k={label('palette.key')}>{keyOfCommand(s.settings, commandFor(row)!) ? 'Other shortcut' : 'Give it a shortcut'}</Hint>}
            <Hint k="Esc">{inside ? 'Back' : 'Close'}</Hint>
          </footer>
        )}
      </div>
    </Box>
  )
}

const Hint = ({ k, children }: { k: string; children: ReactNode }) => <span><i className="key">{k}</i> {children}</span>

/** The next keys pressed are the shortcut of that line. */
function KeyFor({ c, done }: { c: Command; done: () => void }) {
  const key = useCommandKey(c)
  const { listening, listen, held, say, value } = key
  const began = useRef(false)
  useEffect(() => listen(true), [listen])
  // Over once it no longer listens: kept, taken away or left as it was.
  useEffect(() => {
    if (listening) began.current = true
    else if (began.current) done()
  }, [listening, done])
  return (
    <div className="palette-key" role="status">
      <Keyboard size={18} aria-hidden />
      <p>
        <span className="palette-key-for"><b>{held ? `${hotkeyLabel(held)}+` : 'Press the keys'}</b> for {c.title}</span>
        <span className={say ? 'tone-error' : 'dim'}>{say ?? (value ? `Now ${hotkeyLabel(value)}. Backspace takes it away, Esc keeps it` : `With ${bridge.kind === 'web' ? 'Alt' : HERE.mac ? 'Option, Control or Cmd' : HERE.linux ? 'Alt, Ctrl or Super' : 'Alt, Ctrl or the Windows key'}. Esc leaves it without one`)}</span>
      </p>
    </div>
  )
}
