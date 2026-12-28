import { dayTime, type MayorlyState } from '@core/index'
import { bridge } from '../bridge'
import { dispatch } from '../store'
import { Row, Seg } from './SettingsParts'

/** How a time of day is written, for whoever wants the other than their system's (shared/clock.ts). */
export function ClockRow({ s }: { s: MayorlyState }) {
  return (
    <Row title="Clock and week" desc="How a time of day is written on this computer, and the day a week begins on. Typed or said, 17:00 and 5 PM are the same everywhere." setting="clock, 24 hour, 12 hour, time format, am, pm, military time, hours, first day of the week, week starts on, Sunday, Monday, Saturday">
      <Seg
        scope="clock" label="Times are written" value={s.settings.clock}
        // A browser says what its language does, and not what the system was set to.
        options={[{ id: 'system', label: bridge.system ? 'As the system' : 'As the region' }, { id: '12', label: '5:00 PM' }, { id: '24', label: '17:00' }]}
        onChange={(clock) => dispatch({ type: 'settings/update', patch: { clock } })}
      />
      <p className="field-help">{s.settings.clock === 'system' ? `That is ${dayTime(17 * 60, true)} here. ` : ''}The boxes a time is picked in go by the system.</p>
      <Seg
        knob="calendar.weekBegins" label="A week begins on" value={s.settings.calendar.weekBegins}
        options={[{ id: 'system', label: bridge.system ? 'As the system' : 'As the region' }, { id: 'sunday', label: 'Sunday' }, { id: 'monday', label: 'Monday' }, { id: 'saturday', label: 'Saturday' }]}
        onChange={(weekBegins) => dispatch({ type: 'settings/update', patch: { calendar: { ...s.settings.calendar, weekBegins } } })}
      />
    </Row>
  )
}
