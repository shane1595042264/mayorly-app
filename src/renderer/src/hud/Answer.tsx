import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { AppWindow, ArrowClockwise, ArrowUp, CaretDown, Check, Copy, GearSix, Monitor, SidebarSimple, Sparkle, SpeakerHigh, SpeakerSlash, Stop, X } from '@phosphor-icons/react'
import { somebody, type AskTurn, type AskView, type AskWho } from '../../../shared/ask'
import type { Bridge } from '../../../shared/bridge'
import { isEnter } from '../../../shared/ime'
import { blocksOf, type Block, type Inline } from '../../../shared/markdown'
import { bridge } from '../bridge'
import { AskPick, whoSaid } from '../lib/AskPick'
import { setSoundEnabled, sfx } from '../lib/sfx'

// Ask AI (MAYOR-89, shared/ask.ts): one line to write in, and once something is asked, the question and the answer as it is
// written, big enough to read from a few steps away where it was asked out loud. A window of its own (?answer,
// main/answer.ts) that is as tall as what is in it, or a panel down the side; asked out loud it takes the keyboard only once
// it is clicked. The browser build shows it in its page. Its answers are Markdown read into elements here, never HTML.

type Answers = NonNullable<Bridge['answers']>

export function useAnswers(): AskView | null {
  const [v, setV] = useState<AskView | null>(null)
  useEffect(() => {
    const b = bridge.answers
    if (!b) return
    void b.get().then((x) => setV((now) => now ?? x))
    return b.onView(setV)
  }, [])
  return v
}

export function AnswerApp() {
  const v = useAnswers()
  return v && bridge.answers ? <Answer v={v} b={bridge.answers} /> : null
}

const hostOf = (s: { url: string; title: string }) => {
  try {
    const host = new URL(s.url).hostname.replace(/^www\./, '')
    // Google's go through an address of its own, and are named by the page's.
    return /vertexaisearch|googleapis/.test(host) && s.title ? s.title : host
  } catch {
    return s.title
  }
}

/** Letters for somebody who sits before it, and for somebody a few steps away. */
const NEAR = 0.78
const SIDE = 0.86

export function Answer({ v, b, style }: { v: AskView; b: Answers; style?: CSSProperties }) {
  const body = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLElement>(null)
  const foot = useRef<HTMLElement>(null)
  const last = v.turns.at(-1)
  const busy = !!last && last.at !== 'done'
  const side = v.who.place === 'panel'
  /** Nothing asked yet: only the line to write in (MAYOR-146). */
  const bar = !side && !last
  const k = v.text * (v.opened ? NEAR : side ? SIDE : 1)
  const [copied, setCopied] = useState(false)
  /** They scrolled by themselves: it stays where they put it, until the next question. */
  const theirs = useRef(false)

  useEffect(() => setSoundEnabled(v.sound), [v.sound])
  // A cue as the answer begins, for somebody who looked away, and one for none.
  const cued = useRef<string | null>(null)
  const cue = !last ? null : last.why && !last.answer ? `${last.id} no` : last.answer ? `${last.id} yes` : null
  useEffect(() => {
    if (cue === cued.current) return
    const first = cued.current === null && !busy
    cued.current = cue
    if (cue && !first) cue.endsWith('no') ? sfx.nope() : sfx.chip(5)
  }, [cue])

  // As tall as what it shows, by whole lines while it is written, and from the question on where that is more than it may be.
  const fit = () => {
    if (!foot.current) return
    const line = 30 * k
    const height = (inner.current?.offsetHeight ?? 0) + (busy ? line : 0)
    b.fit(Math.ceil(2 + (head.current?.offsetHeight ?? 0) + (busy ? Math.ceil(height / line) * line : height) + foot.current.offsetHeight))
    const el = body.current
    if (theirs.current || !el) return
    const turn = inner.current?.querySelector<HTMLElement>('.answer-turn:last-of-type')
    if (turn) el.scrollTop = Math.min(turn.offsetTop - 10, el.scrollHeight - el.clientHeight)
  }
  const now = useRef(fit)
  now.current = fit
  useLayoutEffect(() => now.current(), [v])
  useEffect(() => {
    const o = new ResizeObserver(() => now.current())
    for (const x of [inner.current, body.current, foot.current]) if (x) o.observe(x)
    return () => o.disconnect()
  }, [bar])
  useEffect(() => void (theirs.current = false), [last?.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      b.close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [b])

  const copy = () => {
    b.copy()
    setCopied(true)
  }
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1400)
    return () => clearTimeout(t)
  }, [copied])

  const has = v.turns.some((t) => t.answer)
  return (
    <section className={`answer ${busy ? 'is-busy' : ''} ${side ? 'is-side' : ''} ${bar ? 'is-bar' : ''}`} style={{ '--k': k, ...style } as CSSProperties} role="dialog" aria-label="Ask AI" data-hit>
      {!bar && (
        <header ref={head} className="answer-head">
          <Sparkle className="answer-mark" size={15} weight="fill" aria-hidden />
          <h1 className="answer-name" title={last?.model ? `${last.model}, ${last.by}` : undefined}>{last?.model ?? 'Ask AI'}{last?.model && last.by && <i>{last.by}</i>}</h1>
          {has && v.says !== 'cannot' && !busy && (
            <button type="button" className={`icon-btn ${v.says === 'now' ? 'is-on' : ''}`} onClick={() => b.say(v.says !== 'now')} aria-label={v.says === 'now' ? 'Stop reading it out loud' : 'Read it out loud'} title={v.says === 'now' ? 'Stop reading' : 'Read it out loud'}>
              {v.says === 'now' ? <SpeakerSlash size={16} weight="fill" /> : <SpeakerHigh size={16} />}
            </button>
          )}
          {has && !busy && (
            <button type="button" className={`icon-btn ${copied ? 'is-on' : ''}`} onClick={copy} aria-label="Copy the answer" title={copied ? 'Copied' : 'Copy'}>
              {copied ? <Check size={16} weight="bold" /> : <Copy size={16} />}
            </button>
          )}
          <button type="button" className="icon-btn" onClick={() => b.set({ askPlace: side ? 'window' : 'panel' })} aria-label={side ? 'Make it a small window' : 'Put it down the side'} title={side ? 'A small window' : 'Down the side'}>
            {side ? <AppWindow size={16} /> : <SidebarSimple size={16} />}
          </button>
          <button type="button" className="icon-btn" onClick={() => b.close()} aria-label="Close" title="Close (Esc)">
            <X size={16} weight="bold" />
          </button>
          <i className="answer-sweep" aria-hidden />
        </header>
      )}
      {!bar && (
        <div ref={body} className="answer-body" onWheel={() => (theirs.current = true)} onPointerDown={() => (theirs.current = true)}>
          <div ref={inner} className="answer-turns" role="log" aria-live="polite" aria-busy={busy}>
            {!last && <p className="answer-state">{v.hears ? 'Say it, or type it' : 'What do you want to know?'}</p>}
            {v.turns.map((t) => (
              <Turn key={t.id} t={t} old={t !== last} b={b} who={v.who} />
            ))}
          </div>
        </div>
      )}
      <footer ref={foot} className="answer-foot">
        <AskLine v={v} b={b} busy={busy} bar={bar} />
        {v.shot && typeof v.shot === 'object' && (
          <p className="answer-saw is-not answer-shot" role="status">
            <span>Without your screen: {v.shot.not.replace(/[.\s]+$/, '')}.</span>
            {v.who.sees === false && <button type="button" onClick={() => b.letSee()}>Allow it</button>}
          </p>
        )}
      </footer>
    </section>
  )
}

/** The line to write in: what goes along with it, who gets it, and Enter. All there is until something is asked. */
function AskLine({ v, b, busy, bar }: { v: AskView; b: Answers; busy: boolean; bar: boolean }) {
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const { opened, shot, who } = v
  // Its shortcut was pressed: the cursor is here, each time, and what was left in it gives way to what is typed.
  useEffect(() => void (opened && (box.current?.focus(), box.current?.select())), [opened])
  // What was typed there belongs to the conversation, and goes with it.
  const talk = v.turns[0]?.id ?? 0
  const was = useRef(talk)
  useEffect(() => {
    if (was.current && was.current !== talk) setText('')
    was.current = talk
  }, [talk])
  const write = (to: string) => {
    if (!text !== !to) b.writes(!!to)
    setText(to)
  }
  const send = () => {
    if (!text.trim()) return
    b.ask(text.trim())
    write('')
  }
  /** The picture taken as it was opened, for this question; else whether each one takes one along. */
  const taken = shot === true || shot === 'takes'
  const each = who.screen !== 'off'
  const sees = taken ? 'Your screen goes along, as it was as this came up. Leave it out' : !each ? 'Send a picture of the screen with each question' : who.sees === false ? 'macOS has not allowed Mayorly to see the screen' : 'A picture of the screen goes with each question. Leave it out'
  return (
    <form className="answer-ask" onSubmit={(e) => (e.preventDefault(), send())}>
      {bar && <Sparkle className="answer-mark" size={19} weight="fill" aria-hidden />}
      <textarea
        ref={box} rows={1} value={text} maxLength={2000} onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.altKey) return
          // The Enter that ends a word of an input method is that word's.
          if (isEnter(e)) (e.preventDefault(), send())
        }}
        placeholder={v.turns.length ? (busy ? 'Ask something else' : 'Ask on') : v.hears ? 'Ask anything, or say it' : 'Ask anything'} aria-label={v.turns.length ? 'Ask something more' : 'Ask AI'}
      />
      <button type="button" className={`answer-see ${taken || each ? 'is-on' : ''} ${!taken && each && who.sees === false ? 'is-not' : ''}`} aria-pressed={taken || each} aria-label={sees} title={sees} onClick={() => (taken ? b.leave() : b.set({ askScreen: each ? 'off' : 'active' }))}>
        <Monitor size={17} weight={taken || each ? 'fill' : 'regular'} aria-hidden /> {taken && <>Screen <X size={11} weight="bold" aria-hidden /></>}
      </button>
      <span className="answer-who" title="Who answers">
        <span aria-hidden>{whoSaid(who)}</span> <CaretDown size={11} weight="bold" aria-hidden />
        <AskPick who={who} onPick={(askModel) => b.set({ askModel })} aria-label="Who answers" title="Who answers" />
      </span>
      {text.trim() || !(busy || bar) ? <button type="submit" className="icon-btn answer-go" disabled={!text.trim()} aria-label="Ask" title="Ask (Enter)"><ArrowUp size={17} weight="bold" /></button>
        : busy ? <button type="button" className="icon-btn answer-go" onClick={() => b.stop()} aria-label="Stop the answer" title="Stop"><Stop size={14} weight="fill" /></button>
          : <button type="button" className="icon-btn" onClick={() => b.close()} aria-label="Close" title="Close (Esc)"><X size={16} weight="bold" /></button>}
    </form>
  )
}

const STATE = { asks: (m: string | null) => (m ? `Asking ${m}` : 'Asking'), looks: () => 'Looking it up' }

function Turn({ t, old, b, who }: { t: AskTurn; old: boolean; b: Answers; who: AskWho }) {
  const asks = somebody(who)
  return (
    <motion.article className={`answer-turn ${old ? 'is-old' : ''}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}>
      <h2 className="answer-asked">{t.question}</h2>
      {t.saw === true && <p className="answer-saw"><Monitor size={15} aria-hidden /> With a picture of your screen</p>}
      {typeof t.saw === 'string' && (
        <p className="answer-saw is-not"><Monitor size={15} aria-hidden /> <span>Without your screen: {t.saw.replace(/[.\s]+$/, '')}.</span>
          {!old && who.sees === false && <button type="button" onClick={() => b.letSee()}>Allow it</button>}
        </p>
      )}
      {(t.at === 'asks' || t.at === 'looks') && !t.answer && <p className="answer-state" role="status">{STATE[t.at](t.model)}</p>}
      {t.answer && <Words text={t.answer} open={t.at !== 'done'} onLink={(url) => b.open(url)} />}
      {t.why && (
        <div className="answer-why" role={t.answer ? 'status' : 'alert'}>
          <p>{t.answer ? `${t.why}.` : `No answer: ${t.why.replace(/[.\s]+$/, '')}.`}</p>
          {!old && (
            <div className="answer-acts">
              {!asks && <button type="button" className="btn" onClick={() => b.keys()}><GearSix size={16} aria-hidden /> Who can answer</button>}
              {(asks || !!t.answer) && <button type="button" className="btn" onClick={() => b.again()}><ArrowClockwise size={16} aria-hidden /> Ask again</button>}
            </div>
          )}
        </div>
      )}
      {t.at === 'done' && t.sources.length > 0 && (
        <p className="answer-sources">
          <span className="caps">From</span>
          {t.sources.map((x) => (
            <button key={x.url} type="button" title={x.title || x.url} onClick={() => b.open(x.url)}>{hostOf(x)}</button>
          ))}
        </p>
      )}
      {/* Google's own, in a frame that can do nothing but open a page: the shell opens it in the browser. */}
      {t.at === 'done' && t.html && <iframe className="answer-shown" title="Google Search suggestions" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={`<base target="_blank"><style>body{margin:0}</style>${t.html}`} />}
    </motion.article>
  )
}

const Words = memo(function Words({ text, open, onLink }: { text: string; open: boolean; onLink: (url: string) => void }) {
  const blocks = useMemo(() => blocksOf(text, open), [text, open])
  return <div className={`answer-words ${open ? 'is-open' : ''}`}>{blocks.map((x, i) => <BlockView key={i} x={x} onLink={onLink} />)}</div>
})

function BlockView({ x, onLink }: { x: Block; onLink: (url: string) => void }): ReactNode {
  const line = (of: Inline[]) => <Line of={of} onLink={onLink} />
  switch (x.t) {
    case 'p':
      return <p>{line(x.of)}</p>
    case 'h':
      return <h3>{line(x.of)}</h3>
    case 'code':
      return <pre><code>{x.text}</code></pre>
    case 'quote':
      return <blockquote>{x.of.map((y, i) => <BlockView key={i} x={y} onLink={onLink} />)}</blockquote>
    case 'table':
      return (
        <div className="answer-table">
          <table>
            <tbody>
              {x.rows.map((row, i) => <tr key={i}>{row.map((c, k) => (i ? <td key={k}>{line(c)}</td> : <th key={k}>{line(c)}</th>))}</tr>)}
            </tbody>
          </table>
        </div>
      )
    case 'list': {
      const items = x.items.map((it, i) => <li key={i}>{it.length === 1 && it[0].t === 'p' ? line(it[0].of) : it.map((y, k) => <BlockView key={k} x={y} onLink={onLink} />)}</li>)
      return x.start === null ? <ul>{items}</ul> : <ol start={x.start}>{items}</ol>
    }
  }
}

function Line({ of, onLink }: { of: Inline[]; onLink: (url: string) => void }): ReactNode {
  return of.map((x, i) => (
    <Fragment key={i}>
      {x.t === 'text' ? x.text : x.t === 'br' ? <br /> : x.t === 'code' ? <code>{x.text}</code> : x.t === 'b' ? <strong><Line of={x.of} onLink={onLink} /></strong> : x.t === 'i' ? <em><Line of={x.of} onLink={onLink} /></em> : (
        <a href={x.href} title={x.href} onClick={(e) => (e.preventDefault(), onLink(x.href))}><Line of={x.of} onLink={onLink} /></a>
      )}
    </Fragment>
  ))
}
