import { useEffect, useState } from 'react'
import { pocketAvailable, searchable, setSearchable } from '../pocket'
import { SettingRow, Toggle } from './parts'

// Settings, Outside the app: whether the open tasks are in the iPhone's own search (Found.swift), and where Mayorly's
// controls are to be found (Controls.swift). The switch is this iPhone's own and is kept by its native part, which takes
// all of them out of the search as it is turned off.

export function OutsideApp() {
  const there = pocketAvailable()
  const [on, setOn] = useState(true)
  useEffect(() => {
    if (there) void searchable().then(setOn, () => {})
  }, [there])
  if (!there) return null
  const turn = (to: boolean) => {
    setOn(to)
    void setSearchable(to).then(setOn, () => setOn(!to))
  }
  return (
    <section>
      <h2 className="section-title" data-setting="Outside the app, Spotlight, iPhone search, find a task, Control Center, controls, Action button, lock screen, widget">Outside the app</h2>
      <div className="list">
        <SettingRow title="Open tasks in the iPhone's search" sub="Titles and ledgers, in the search on this iPhone. A tap opens the task"><Toggle label="Open tasks in the iPhone's search" on={on} onChange={turn} /></SettingRow>
      </div>
      <p className="help">From iOS 18 on, Control Center can hold Capture, Timer and Start today: touch and hold an empty place in it, tap Add a Control and look for Mayorly. The lock screen and the Action button take them too.</p>
    </section>
  )
}
