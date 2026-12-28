import { Moon, SunHorizon } from '@phosphor-icons/react'
import { toClose, toPlan, wallClock } from '@core/index'
import { openDay } from '../dayrun'
import { tap } from '../feel'
import { useMayorly, useNow } from '../store'

/** The ways into planning a day and closing it, each only while it has something to ask about. `one`: the one this hour is for, as the Desk has it. */
export function DayWays({ one = false }: { one?: boolean }) {
  const s = useMayorly()
  const now = useNow(60_000)
  const evening = wallClock(now, s.settings.calendar.tz).minutes >= 16 * 60
  const [plan, close] = [toPlan(s, now).length > 0 && (!one || !evening), toClose(s, now).length > 0 && (!one || evening)]
  if (!plan && !close) return null
  return (
    <div className="day-ways">
      {plan && <button type="button" className="btn" onClick={() => { tap(); openDay('plan') }}><SunHorizon size={18} />Plan the day</button>}
      {close && <button type="button" className="btn" onClick={() => { tap(); openDay('close') }}><Moon size={18} />Close the day</button>}
    </div>
  )
}
