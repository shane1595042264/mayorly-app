import type { Bridge } from '../../../shared/bridge'
import { Answer, useAnswers } from './Answer'

/** Ask AI in the browser build: in the app it is a window of its own. */
export function AnswerInPage({ b }: { b: NonNullable<Bridge['answers']> }) {
  const v = useAnswers()
  return v?.turns.length || v?.opened ? <Answer v={v} b={b} /> : null
}
