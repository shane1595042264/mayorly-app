import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react'
import { SpeakerHigh } from '@phosphor-icons/react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { VoiceBoard } from '../../../shared/bridge'
import { boardFit } from './boardFit'

// Voice's board (shared/voiceboard.ts): in the middle of the tomato's screen, set for somebody across the room.
// Choices are numbered as they are picked, "the second one"; a bar runs down with the time there is to answer. Asked out
// loud, that time waits, a speaker shows, and the choice being said is the lit one; it waits as well while an AI reads
// what was said to it. It takes no click and no key, and
// nothing under it moves. Only small things move here, by transform and opacity.

const HINT = { choose: 'Say its number, or part of its name. Never mind closes it.', confirm: 'Say yes or no.', ask: 'Say it in your own words, or never mind.', line: null }

/** From so many letters on, words are set to be read; so are several things, each on a line of its own. */
const LONG = 90
const isLong = (says: string) => says.length > LONG || says.includes('\n')

/** `onGone`: it has left the screen, by an answer or by its time. */
export function VoiceBoardLayer({ board, over, onGone }: { board: VoiceBoard | null; over: () => void; onGone?: () => void }) {
  const done = useRef(over)
  done.current = over
  useEffect(() => {
    if (!board) return
    const t = setTimeout(() => done.current(), Math.max(0, board.until - Date.now()))
    return () => clearTimeout(t)
  }, [board])
  return (
    <div className="voice-layer">
      <AnimatePresence onExitComplete={onGone}>{board && <Card key={JSON.stringify([board.kind, board.says, board.options])} board={board} />}</AnimatePresence>
    </div>
  )
}

function Card({ board }: { board: VoiceBoard }) {
  const reduce = useReducedMotion()
  // Once for each end: worked out anew at every drawing, the bar would shorten its own time as it runs.
  const left = useMemo(() => Math.max(0, board.until - Date.now()), [board.until])
  const talks = board.saying !== undefined
  const waits = talks || !!board.busy
  const box = useRef<HTMLElement>(null)
  // Too tall for its screen, everything in it shrinks by --k (hud.css). Its width stays, so no line wraps that did
  // not before, and what is measured once at its own size fits. The type measures otherwise once its font is in.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => {
      el.style.setProperty('--k', '1')
      el.style.setProperty('--k', String(boardFit(el.offsetHeight, innerHeight)))
    }
    fit()
    void document.fonts.ready.then(fit)
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [])
  return (
    <motion.section
      ref={box}
      className={`voice-board is-${board.kind}${isLong(board.says) ? ' is-long' : ''}`}
      role="status"
      initial={{ opacity: 0, y: reduce ? 0 : 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: reduce ? 0 : -10, transition: { duration: 0.16 } }}
      transition={{ type: 'spring', stiffness: 520, damping: 26 }}
    >
      <SpeakerHigh className={`voice-speaks${talks ? ' is-on' : ''}`} weight="fill" aria-hidden />
      <h2 className="voice-says">{board.says}</h2>
      {board.options.length > 0 && (
        <ol className={`voice-options${talks && board.saying! >= 0 ? ' is-read' : ''}`}>
          {board.options.map((o, i) => (
            <motion.li
              key={i}
              className={board.saying === i ? 'is-said' : undefined}
              style={{ '--task': o.color } as CSSProperties}
              initial={reduce ? false : { opacity: 0, x: -24 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.05 + i * 0.045, type: 'spring', stiffness: 560, damping: 24 }}
            >
              <b className="voice-n">{i + 1}</b>
              <span className="voice-title">{o.title}</span>
              <span className="voice-where">{o.where}</span>
            </motion.li>
          ))}
        </ol>
      )}
      {HINT[board.kind] && <p className="voice-hint">{board.busy ? 'Working on it' : HINT[board.kind]}</p>}
      {/* Keyed by its end, so a question asked out loud starts its time when the words are over. */}
      {board.kind !== 'line' && <i key={waits ? 'waits' : board.until} className={`voice-left${waits ? ' is-waiting' : ''}`} style={{ '--from': left / board.ms, animationDuration: `${left}ms` } as CSSProperties} aria-hidden />}
    </motion.section>
  )
}
