import { dayTime, type Settings } from '@core/index'
import { act, useMayorly } from '../store'
import { tap } from '../feel'
import { Seg } from './parts'
import { ScopedRow } from './ScopedRow'

/** How a time of day is written (shared/clock.ts). WebKit goes by the region alone, so an iPhone whose own switch says otherwise is told here. */
export function ClockRow() {
  const { clock } = useMayorly().settings
  return (
    <ScopedRow k="clock" title="Clock" words="24 hour, 12 hour, military time, am, pm, time format" sub={clock === 'system' ? `As your region writes it: ${dayTime(17 * 60, true).replace(' ', '\u00a0')}` : 'How a time of day is written'}>
      <Seg<Settings['clock']> label="Clock" value={clock} options={[['system', 'Region'], ['12', '5 PM'], ['24', '17:00']]} onChange={(to) => { tap(); act({ type: 'settings/update', patch: { clock: to } }) }} />
    </ScopedRow>
  )
}
