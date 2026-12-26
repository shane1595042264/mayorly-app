import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { AppWindow, ArrowClockwise, ArrowElbowDownLeft, Check, Copy, GearSix, Monitor, SidebarSimple, Sparkle, SpeakerHigh, SpeakerSlash, Stop, X } from '@phosphor-icons/react'
import { somebody, type AskTurn, type AskView, type AskWho } from '../../../shared/ask'
import type { Bridge } from '../../../shared/bridge'
import { isEnter } from '../../../shared/ime'
import { blocksOf, type Block, type Inline } from '../../../shared/markdown'
import { bridge } from '../bridge'
import { AskPick } from '../lib/AskPick'
import { setSoundEnabled, sfx } from '../lib/sfx'

// Ask AI (MAYOR-89, shared/ask.ts): the question that was said, and the answer as it is written, big enough to read from a
// few steps away. A window of its own (?answer, main/answer.ts), down the side of the screen or anywhere, which takes the
// keyboard only once it is clicked; the browser build shows it in its page. Its answers are Markdown read into elements
// here, never HTML.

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

export function Answer({ v, b, style }: { v: AskView; b: Answers; style?: CSSProperties }) {
  const body = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLElement>(null)
  const last = v.turns.at(-1)
  const busy = !!last && last.at !== 'done'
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
    const el = body.current
    if (!el || !inner.current || !frame.current) return
    const line = 30 * v.text
    const height = inner.current.offsetHeight + (busy ? line : 0)
    b.fit(Math.ceil(frame.current.offsetHeight - el.clientHeight + (busy ? Math.ceil(height / line) * line : height)))
    if (theirs.current) return
    const turn = inner.current.querySelector<HTMLElement>('.answer-turn:last-of-type')
    if (turn) el.scrollTop = Math.min(turn.offsetTop - 14, el.scrollHeight - el.clientHeight)
  }
  const now = useRef(fit)
  now.current = fit
  useLayoutEffect(() => now.current(), [v])
  useEffect(() => {
    const o = new ResizeObserver(() => now.current())
    o.observe(inner.current!)
    o.observe(body.current!)
    return () => o.disconnect()
  }, [])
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
  const side = v.who.place === 'side'
  return (
    <section ref={frame} className={`answer ${busy ? 'is-busy' : ''} ${side ? 'is-side' : ''}`} style={{ '--k': v.text * (side ? 0.86 : 1), ...style } as CSSProperties} role="dialog" aria-label="Ask AI" data-hit>
      <header className="answer-head">
        <Sparkle className="answer-mark" size={16} weight="fill" aria-hidden />
        <h1 className="answer-name">Ask AI</h1>
        <span className="answer-model" title={last?.model ? `${last.model}, ${last.by}` : undefined}>{last?.model}{last?.model && last.by && <i>{last.by}</i>}</span>
        {has && v.says !== 'cannot' && !busy && (
          <button type="button" className={`icon-btn ${v.says === 'now' ? 'is-on' : ''}`} onClick={() => b.say(v.says !== 'now')} aria-label={v.says === 'now' ? 'Stop reading it out loud' : 'Read it out loud'} title={v.says === 'now' ? 'Stop reading' : 'Read it out loud'}>
            {v.says === 'now' ? <SpeakerSlash size={17} weight="fill" /> : <SpeakerHigh size={17} />}
          </button>
        )}
        {has && !busy && (
          <button type="button" className={`icon-btn ${copied ? 'is-on' : ''}`} onClick={copy} aria-label="Copy the answer" title={copied ? 'Copied' : 'Copy'}>
            {copied ? <Check size={17} weight="bold" /> : <Copy size={17} />}
          </button>
        )}
        {busy && (
          <button type="button" className="icon-btn" onClick={() => b.stop()} aria-label="Stop the answer" title="Stop">
            <Stop size={16} weight="fill" />
          </button>
        )}
        <button type="button" className="icon-btn" onClick={() => b.set({ askPlace: side ? 'window' : 'side' })} aria-label={side ? 'Make it a window' : 'Put it down the side'} title={side ? 'A window' : 'Down the side'}>
          {side ? <AppWindow size={17} /> : <SidebarSimple size={17} />}
        </button>
        <button type="button" className="icon-btn" onClick={() => b.close()} aria-label="Close" title="Close (Esc)">
          <X size={17} weight="bold" />
        </button>
        <i className="answer-sweep" aria-hidden />
      </header>
      <div ref={body} className="answer-body" onWheel={() => (theirs.current = true)} onPointerDown={() => (theirs.current = true)}>
        <div ref={inner} className="answer-turns" role="log" aria-live="polite" aria-busy={busy}>
          {!v.turns.length && <p className="answer-state">{v.hears ? 'Say it, or type it' : 'What do you want to know?'}</p>}
          {v.turns.map((t) => (
            <Turn key={t.id} t={t} old={t !== last} b={b} who={v.who} />
          ))}
        </div>
      </div>
      {v.shot && <Shot shot={v.shot} who={v.who} b={b} />}
      {/* What was typed there belongs to the conversation, and goes with it. */}
      <AskBox key={v.turns[0]?.id ?? 'none'} b={b} busy={busy} opened={v.opened} first={!v.turns.length} />
      <Goes who={v.who} b={b} />
    </section>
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

/** Something more to ask, for who has a hand free. */
function AskBox({ b, busy, opened, first }: { b: Answers; busy: boolean; opened: number; first: boolean }) {
  const [text, setText] = useState('')
  const box = useRef<HTMLInputElement>(null)
  // Its shortcut was pressed: the cursor is here, each time.
  useEffect(() => void (opened && box.current?.focus()), [opened])
  const send = () => {
    if (!text.trim()) return
    b.ask(text.trim())
    setText('')
  }
  return (
    <form className="answer-ask" onSubmit={(e) => (e.preventDefault(), send())}>
      <input ref={box} value={text} maxLength={2000} onChange={(e) => (text || b.writes(), setText(e.target.value))} onKeyDown={(e) => e.key === 'Enter' && !isEnter(e) && e.preventDefault()} placeholder={first ? 'Ask anything' : busy ? 'Ask something else' : 'Ask on: say "ask AI" again, or type'} aria-label="Ask something more" />
      <button type="submit" className="icon-btn" disabled={!text.trim()} aria-label="Ask"><ArrowElbowDownLeft size={17} weight="bold" /></button>
    </form>
  )
}

/** The picture that goes with the next question, taken as the window was opened. */
function Shot({ shot, who, b }: { shot: NonNullable<AskView['shot']>; who: AskWho; b: Answers }) {
  const not = typeof shot === 'object'
  return (
    <p className={`answer-saw answer-shot ${not ? 'is-not' : ''}`} role="status">
      <Monitor size={15} aria-hidden /> <span>{not ? `Without your screen: ${shot.not.replace(/[.\s]+$/, '')}.` : 'Your screen goes along, as it was just now.'}</span>
      {not ? who.sees === false && <button type="button" onClick={() => b.letSee()}>Allow it</button> : <button type="button" onClick={() => b.leave()}>Leave it out</button>}
    </p>
  )
}

/** Who it goes to, and whether the screen goes along: where the next question is written, as in a browser's own panel. */
function Goes({ who, b }: { who: AskWho; b: Answers }) {
  const on = who.screen !== 'off'
  return (
    <div className="answer-goes">
      <AskPick who={who} onPick={(askModel) => b.set({ askModel })} className="answer-pick" aria-label="Who answers" title="Who answers" />
      <button type="button" className={`answer-see ${on ? 'is-on' : ''} ${on && who.sees === false ? 'is-not' : ''}`} aria-pressed={on} onClick={() => b.set({ askScreen: on ? 'off' : 'active' })} title={!on ? 'Send a picture of the screen with each question' : who.sees === false ? 'macOS has not allowed Mayorly to see the screen' : 'A picture of the screen goes with each question'}>
        <Monitor size={16} weight={on ? 'fill' : 'regular'} aria-hidden /> {on ? 'Screen on' : 'Screen off'}
      </button>
    </div>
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
