import { useEffect, useId, useRef, useState } from 'react'
import { ArrowCounterClockwise, CaretRight } from '@phosphor-icons/react'
import { hourCycle } from '@core/index'
import type { Bridge } from '../../../shared/bridge'
import { besideOf, COPY_WHY, sameLists, sizeWord, type Copy, type CopyList, type CopyLook, type Missing } from '../../../shared/copies'
import { reveal } from '../lib/listkeys'
import { Row } from './SettingsParts'
import '../styles/copies.css'

// The copies Mayorly keeps, by hand: which there are, on this computer and in the account, what is in one that is not
// here now, and that one put back. Nothing goes in without a look at it and a yes, and what is here now is kept first,
// so the way back is the same list.

const plain = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
const whenOf = (at: number) => new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() }).format(at)
const some = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

export function CopiesRow({ copies }: { copies: NonNullable<Bridge['copies']> }) {
  const [list, setList] = useState<CopyList | null>(null)
  const [up, setUp] = useState(false)
  const [on, setOn] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** What came of it, and the copy that would undo it. */
  const [said, setSaid] = useState<{ text: string; no?: boolean; undo?: string | null } | null>(null)
  const read = () => copies.list().then(setList, (e: unknown) => setSaid({ text: `The copies could not be read: ${plain(e)}`, no: true }))
  const show = () => {
    setSaid(null)
    setUp(!up)
    if (!up) void read()
  }
  const putBack = async (id: string, text: (tasks: number) => string, undone = false) => {
    setBusy(true)
    try {
      const { tasks, was } = await copies.putBack(id)
      setSaid({ text: text(tasks), undo: undone ? null : was })
      setOn(null)
      if (up) await read()
    } catch (e) {
      setSaid({ text: plain(e), no: true })
    } finally {
      setBusy(false)
    }
  }
  const group = (title: string, xs: Copy[], none: string) => (
    <section className="copies-group">
      <h4 className="field-label caps">{title}</h4>
      {xs.length === 0 ? <p className="field-help">{none}</p> : (
        <ul className="copies-list">
          {xs.map((c) => <One key={c.id} c={c} on={on === c.id} busy={busy} copies={copies} toggle={() => setOn(on === c.id ? null : c.id)} putBack={() => void putBack(c.id, (n) => `Put back as it was ${whenOf(c.at)}: ${some(n, 'task')}. What was here until now is the first copy in the list.`)} />)}
        </ul>
      )}
    </section>
  )
  return (
    <Row title="Copies of your tasks" desc="One is made each day, and one before a sync or an import changes everything. See what is in one, and put it back when something is gone." setting="backup, backups, restore, copy, copies, history, undo, lost, gone, deleted, put back, time machine">
      <div className="form-actions">
        <button type="button" className="btn" aria-expanded={up} onClick={show}>{up ? 'Hide the copies' : 'Show the copies'}</button>
      </div>
      {said && (
        <p className={`field-help ${said.no ? 'field-error' : ''}`} role="status">
          {said.text}{' '}
          {said.undo && <button type="button" className="btn ghost small" disabled={busy} onClick={() => void putBack(said.undo!, () => 'Undone: it is all as it was before.', true)}>Undo</button>}
        </p>
      )}
      {up && !list && !said?.no && <p className="field-help" role="status">Reading them</p>}
      {up && list && (
        <>
          {group('On this computer', list.here, 'None yet.')}
          {list.account && group('In your account, the last 30 days', list.account, list.error ? `They could not be had just now: ${list.error}.` : 'None yet: the first is kept once you change something on another day.')}
        </>
      )}
    </Row>
  )
}

function One({ c, on, busy, copies, toggle, putBack }: { c: Copy; on: boolean; busy: boolean; copies: NonNullable<Bridge['copies']>; toggle: () => void; putBack: () => void }) {
  const [look, setLook] = useState<CopyLook | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  // As it opens, the list grows under it: all of it is brought into view.
  useEffect(() => { if (look || error) reveal(box.current) }, [look, error, sure])
  useEffect(() => {
    if (!on) return
    let live = true
    setSure(false)
    setError(null)
    setLook(null)
    copies.look(c.id).then((l) => { if (live) setLook(l) }, (e: unknown) => { if (live) setError(plain(e)) })
    return () => { live = false }
  }, [on, c.id, copies])
  const holds = c.tasks === null ? null : `${some(c.tasks, 'task')}, ${c.open} open`
  return (
    <li className={`copies-one ${on ? 'is-on' : ''}`}>
      <button type="button" className="copies-head" aria-expanded={on} aria-controls={on ? id : undefined} title={on ? undefined : 'See what is in it'} onClick={toggle}>
        <CaretRight size={14} aria-hidden className="copies-caret" />
        <span className="copies-when">{whenOf(c.at)}</span>
        {c.why && c.why !== 'day' && <span className="copies-why">{COPY_WHY[c.why]}</span>}
        <span className="copies-n mono num">{c.from === 'here' && holds === null ? 'cannot be read' : [holds, sizeWord(c.bytes)].filter(Boolean).join(', ')}</span>
      </button>
      {on && (
        <div className="copies-look" id={id} ref={box}>
          {error ? <p className="field-help field-error" role="status">{error}</p> : !look ? <p className="field-help" role="status">Looking into it</p> : (
            <>
              <p className="field-help">{some(look.tasks, 'task')}, {look.open} of them open, in {some(look.ledgers, 'ledger')}.{sameLists(look) ? ' The same things are on your lists now.' : ''}</p>
              <Titles title="Not here now, and back with it" xs={look.back} of={look.of.back} />
              <Titles title="Done since, and open again with it" xs={look.reopened} of={look.of.reopened} />
              <Titles title="New since, and off your lists with it" xs={look.gone} of={look.of.gone} />
              {sure ? (
                <div className="copies-sure" role="group" aria-label="Put this copy back?">
                  <p>Everything on your lists becomes what it was {whenOf(c.at)}, on your other devices too if you are signed in. What is here now is kept as a copy first. Time on the desk stays counted.</p>
                  <div className="form-actions">
                    <button type="button" className="btn primary" autoFocus disabled={busy} onClick={putBack}>{busy ? 'Putting it back' : 'Yes, put it back'}</button>
                    <button type="button" className="btn ghost" disabled={busy} onClick={() => setSure(false)}>Not now</button>
                  </div>
                </div>
              ) : (
                <div className="form-actions"><button type="button" className="btn" onClick={() => setSure(true)}><ArrowCounterClockwise size={14} aria-hidden /> Put it back</button></div>
              )}
            </>
          )}
        </div>
      )}
    </li>
  )
}

function Titles({ title, xs, of }: { title: string; xs: Missing[]; of: number }) {
  if (of === 0) return null
  return (
    <div className="copies-side">
      <h5>{title} <span className="mono num dim">{of}</span></h5>
      <ul>
        {xs.map((x) => <li key={`${x.what}${x.id}`}>{x.title}{besideOf(x) && <span className="dim"> {besideOf(x)}</span>}</li>)}
        {of > xs.length && <li className="dim">and {of - xs.length} more</li>}
      </ul>
    </div>
  )
}
