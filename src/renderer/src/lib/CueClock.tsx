import { Clock } from '@phosphor-icons/react'
import { cueTime, cueTimeSaid } from '../../../shared/cuetime'

/** A switch rule that names its moment is said then: a clock beside it says so, and what was understood. */
export function CueClock({ text, short = false }: { text: string; short?: boolean }) {
  const t = cueTime(text)
  if (!t) return null
  const says = cueTimeSaid(t)
  return <span className="cue-clock" role={short ? 'img' : undefined} aria-label={short ? says : undefined} title={`The tomato tells you: ${says}`}><Clock size={13} aria-hidden />{!short && says}</span>
}
