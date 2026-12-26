import type { CSSProperties } from 'react'
import { BARS, PET, type Side } from '../../../shared/pet'
import { barWords, type PlanBar, type UsageId } from '../../../shared/usage'
import { PLAN_LOOK } from '../lib/planLook'
import '../styles/planbars.css'

// How much of each AI plan is used, under the pet (MAYOR-124): its mark, a thin bar, and in the bar where one should be by
// now to use all of it, as the flag on the deck's AI tab. No number: pointing at one says it in words, in the caption, and a
// click opens the tab. Nothing here moves by itself.

export function PlanBars({ bars, side, now, point, open }: { bars: PlanBar[]; side: Side; now: number; point: (id: UsageId | null) => void; open: () => void }) {
  return (
    <div className="plan-bars" style={{ [side]: 0, top: `calc(100% + ${BARS.gap}px)`, width: PET.width, height: BARS.height }} onMouseLeave={() => point(null)}>
      {bars.map(({ id, pace, until }) => {
        const { icon: Mark, color } = PLAN_LOOK[id]
        return (
          <button key={id} type="button" className={`plan-bar ${until !== null || pace.is === 'full' ? 'is-spent' : ''}`} style={{ '--plan': color } as CSSProperties} onMouseEnter={() => point(id)} onClick={open} aria-label={barWords({ id, pace, until }, now)}>
            <Mark size={11} weight="fill" aria-hidden />
            <span className="plan-bar-track" aria-hidden>
              <i style={{ width: `${pace.used}%` }} />
              {pace.by !== null && <b style={{ left: `${pace.by}%` }} />}
            </span>
          </button>
        )
      })}
    </div>
  )
}
