import type { CSSProperties } from 'react'
import { Warning } from '@phosphor-icons/react'
import { figure, keyCostWords, type KeyCost } from '../../../shared/admin'
import { BARS, PET, barsHeight, linesUnder, type Side } from '../../../shared/pet'
import { barWords, type PlanBar } from '../../../shared/usage'
import { HOUSE_LOOK, PLAN_LOOK } from '../lib/planLook'
import '../styles/planbars.css'

// How much of each AI plan is used, under the pet, one line each (MAYOR-124, 129, 134): its mark, a bar as wide as the pet
// with a grey mark at each day of it, and in white where one should be by now to use all of it, as the flag on the deck's AI
// tab: as many grey marks as there are past the white one, as many whole days are left. Skydive's line is ChatGPT's week,
// which it shares: its part of that in its own colour, and what ChatGPT used in ChatGPT's, or it looked as if Skydive had
// been on. No number: pointing at one says it in words, in the caption, and a click opens the tab. Nothing here moves by itself.
//
// Right of them, for an admin, the one number there is (MAYOR-200): what Mayorly's own AI key has cost so far. It is on the
// same plate, which stays as wide as the pet, so the tomato and a Mac's window stand where they stood.

/** What is pointed at: a plan's bar, or what the key has cost, by the name its card has on the AI tab. */
export type BarAt = PlanBar['id'] | 'house'

/** With this many lines the number stands under its mark, with room for the pet's larger text from `tall` on; on a single one beside it. */
const STACK = { from: 2, tall: 3 }

interface Props { bars: PlanBar[]; cost: KeyCost | null; side: Side; now: number; point: (at: BarAt | null) => void; open: (at: BarAt) => void }

export function PlanBars({ bars, cost, side, now, point, open }: Props) {
  const Key = cost?.wrong ? Warning : HOUSE_LOOK.icon
  return (
    <div className="plan-bars" style={{ [side]: 0, top: `calc(100% + ${BARS.gap}px)`, width: bars.length ? PET.width : undefined, height: barsHeight(linesUnder(bars.length, !!cost)), padding: `${BARS.pad}px 0` }} onMouseLeave={() => point(null)}>
      {bars.length > 0 && (
        <div className="plan-lines">
          {bars.map((bar) => {
            const { id, pace, until, days, sky } = bar
            const { icon: Mark, color } = PLAN_LOOK[id]
            return (
              <button key={id} type="button" className={`plan-bar ${until !== null || pace.is === 'full' ? 'is-spent' : ''}`} style={{ '--plan': color, '--rest': PLAN_LOOK.chatgpt.color } as CSSProperties} onMouseEnter={() => point(id)} onClick={() => open(id)} aria-label={barWords(bar, now)}>
                <Mark size={11} weight="fill" aria-hidden />
                <span className="plan-bar-track" aria-hidden>
                  {sky && <i className="is-rest" style={{ width: `${pace.used}%` }} />}
                  <i style={{ width: `${sky ? sky.took : pace.used}%` }} />
                  {days.map((d) => <u key={d} style={{ left: `${d}%` }} />)}
                  {pace.by !== null && <b style={{ left: `${pace.by}%` }} />}
                </span>
              </button>
            )
          })}
        </div>
      )}
      {cost && (
        <button type="button" className={`plan-key ${bars.length >= STACK.from ? 'is-stacked' : ''} ${bars.length >= STACK.tall ? 'is-tall' : ''} ${cost.wrong ? 'is-wrong' : ''}`} style={{ '--plan': HOUSE_LOOK.color } as CSSProperties} onMouseEnter={() => point('house')} onClick={() => open('house')} aria-label={keyCostWords(cost)}>
          <Key size={11} weight="fill" aria-hidden />
          <span className="num">{figure(cost.total.micro)}</span>
        </button>
      )}
    </div>
  )
}
