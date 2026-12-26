import type { CSSProperties } from 'react'
import { BARS, PET, barsHeight, type Side } from '../../../shared/pet'
import { barWords, type PlanBar } from '../../../shared/usage'
import { PLAN_LOOK } from '../lib/planLook'
import '../styles/planbars.css'

// How much of each AI plan is used, under the pet, one line each (MAYOR-124, 129): its mark, a bar as wide as the pet, and in
// it where one should be by now to use all of it, as the flag on the deck's AI tab. Skydive's line is the part it took of
// ChatGPT's, which it shares. No number: pointing at one says it in words, in the caption, and a click opens the tab.
// Nothing here moves by itself.

export function PlanBars({ bars, side, now, point, open }: { bars: PlanBar[]; side: Side; now: number; point: (id: PlanBar['id'] | null) => void; open: () => void }) {
  return (
    <div className="plan-bars" style={{ [side]: 0, top: `calc(100% + ${BARS.gap}px)`, width: PET.width, height: barsHeight(bars.length), padding: `${BARS.pad}px 0` }} onMouseLeave={() => point(null)}>
      {bars.map((bar) => {
        const { id, pace, until, sky } = bar
        const { icon: Mark, color } = PLAN_LOOK[id]
        return (
          <button key={id} type="button" className={`plan-bar ${until !== null || pace.is === 'full' ? 'is-spent' : ''}`} style={{ '--plan': color } as CSSProperties} onMouseEnter={() => point(id)} onClick={open} aria-label={barWords(bar, now)}>
            <Mark size={11} weight="fill" aria-hidden />
            <span className="plan-bar-track" aria-hidden>
              <i style={{ width: `${sky ? sky.took : pace.used}%` }} />
              {pace.by !== null && !sky && <b style={{ left: `${pace.by}%` }} />}
            </span>
          </button>
        )
      })}
    </div>
  )
}
