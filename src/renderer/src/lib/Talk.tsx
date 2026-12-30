import { X } from '@phosphor-icons/react'
import { clockHere, dayAt, pastText, SAID_MAX, TALK_MOST, talkOn, type Entry, type Said } from '@core/index'
import { isEnter } from '../../../shared/ime'
import { GUEST } from '../../../shared/share'
import { useDraft } from './useDraft'

// What is said about a task by the people its ledger is shared with, and the answer to it: the same on the desktop's
// sheet and the phone's (docs/sharing.md). They read it on the list as it is sent, so nothing goes out as the box is
// left: only Enter or Send does it, and what was typed is kept.

/** "2:10 PM", "yesterday 2:10 PM". */
function saidAt(at: number, now: number): string {
  const [day, today] = [dayAt(at, ''), dayAt(now, '')]
  return day === today ? clockHere(at) : `${pastText(day, today)} ${clockHere(at)}`
}

export function Talk({ e, onSay, onUnsay, button, box }: { e: Pick<Entry, 'id' | 'title' | 'ledgerId' | 'talk'>; onSay: (text: string) => void; onUnsay: (line: Said) => void; button: string; box?: string }) {
  const [text, setText] = useDraft(`talk:${e.id}`)
  const lines = talkOn(e, e.ledgerId)
  const now = Date.now()
  const send = () => {
    const words = text.trim()
    if (!words) return
    setText('')
    onSay(words)
  }
  return (
    <div className="talk">
      {lines.length > 0 && (
        <ul className="talk-lines">
          {lines.map((x) => (
            <li key={x.id} dir="auto">
              <span className="talk-words"><b>{x.by ? (x.by === GUEST ? 'A guest' : x.by) : 'You'}</b> {x.text}</span>
              <time dateTime={new Date(x.at).toISOString()}>{saidAt(x.at, now)}</time>
              <button type="button" className="talk-x" aria-label={`Take off: ${x.text}`} title="Take it off the list" onClick={() => onUnsay(x)}><X size={13} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      {(e.talk?.length ?? 0) < TALK_MOST && (
        <div className="talk-new">
          <input data-field="talk"
            className={box} value={text} maxLength={SAID_MAX} aria-label={`Write to the others about ${e.title}`} placeholder={lines.length ? 'Answer on the list' : 'Write to the others about it'} autoComplete="off" enterKeyHint="send"
            onChange={(ev) => setText(ev.target.value)}
            onKeyDown={(ev) => { if (isEnter(ev)) { ev.preventDefault(); send() } }}
          />
          <button type="button" className={button} disabled={!text.trim()} onClick={send}>Send</button>
        </div>
      )}
    </div>
  )
}
