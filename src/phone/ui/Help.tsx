import { android } from '../android'
import { useState, type ReactNode } from 'react'
import { ArrowSquareOut, ChatCircleText, HandWaving, MagnifyingGlass, X } from '@phosphor-icons/react'
import { HOW, lookUp, privacyAt, STORED, WORDS } from '../../shared/words'
import { openFeedback } from '../feedback'
import { tap } from '../feel'
import { API_URL } from '../platform'
import { openWelcome } from '../welcome'
import { Sheet } from './parts'
import '../welcome.css'

// Help on the phone: how to do what is done most, what Mayorly's own words mean, and what is kept where, out of the
// same words as the computer's (shared/words.ts). One search for all three.

const androidHow: Record<string, string> = {
  anywhere: 'Share text or a link to Mayorly. Check the words in Capture and tap Add.',
  calendars: 'Choose outside calendars on a computer. Their events appear here after sync.',
  alarm: 'Set a time on the task and turn on As an alarm. It repeats as a notification until answered, up to three more times.',
  place: 'Place reminders ring only on iPhone.',
  import: 'In Settings, open Bring tasks in and pick a file or paste a list.',
  anything: 'Settings has a search at the top.',
}
const howHere = android ? HOW.map((h) => ({ ...h, phone: androidHow[h.id] ?? h.phone })) : HOW
const keptHere = android ? STORED.map((x) => ({ ...x, phone: x.phone.replace("this iPhone's keychain", 'encrypted storage on this phone').replace('this iPhone', 'this phone') })) : STORED

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="section-title">{title}</h3>
    <div className="list">{children}</div>
  </section>
)
const Said = ({ name, says }: { name: string; says: string }) => (
  <div className="row help-row">
    <span className="row-main">
      <span className="row-title">{name}</span>
      <span className="row-sub wrap">{says}</span>
    </span>
  </div>
)

export function Help({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const how = lookUp(howHere, typed, (h) => ({ name: h.title, rest: `${h.phone} ${h.also}` }))
  const words = lookUp(WORDS, typed, (w) => ({ name: w.word, rest: `${w.means} ${w.also}` }))
  const stored = lookUp(keptHere, typed, (x) => ({ name: x.what, rest: `${x.phone} ${x.also}` }))
  const none = !how.length && !words.length && !stored.length
  return (
    <Sheet title="Help" className="help-sheet" onClose={onClose}>
      <label className="settings-search">
        <MagnifyingGlass size={18} className="settings-search-icon" aria-hidden />
        <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search help" aria-label="Search help" enterKeyHint="search" autoComplete="off" />
        {typed && <button type="button" className="settings-search-clear" aria-label="Clear the search" onClick={() => setTyped('')}><X size={14} weight="bold" /></button>}
      </label>
      {none && <p className="empty" role="status">Nothing in Help has those words. Ask in Send feedback, below, and we answer.</p>}
      {how.length > 0 && <Part title="How to">{how.map((h) => <Said key={h.id} name={h.title} says={h.phone} />)}</Part>}
      {words.length > 0 && <Part title="The words">{words.map((w) => <Said key={w.word} name={w.word} says={w.means} />)}</Part>}
      {stored.length > 0 && <Part title="What is kept where">{stored.map((x) => <Said key={x.what} name={x.what} says={x.phone} />)}</Part>}
      <Part title="More">
        <a className="row" href={privacyAt(API_URL)} target="_blank" rel="noreferrer"><span className="row-main"><span className="row-title">Privacy policy</span></span><ArrowSquareOut size={18} aria-hidden /></a>
        <button type="button" className="row" onClick={() => { tap(); openFeedback() }}><span className="row-main"><span className="row-title">Send feedback</span></span><ChatCircleText size={18} aria-hidden /></button>
        <button type="button" className="row" onClick={() => { tap(); openWelcome() }}><span className="row-main"><span className="row-title">Show the welcome again</span></span><HandWaving size={18} aria-hidden /></button>
      </Part>
    </Sheet>
  )
}
