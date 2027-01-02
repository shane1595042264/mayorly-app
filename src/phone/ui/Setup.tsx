import { useEffect } from 'react'
import { onFeel } from '../feel'
import { useMayorly } from '../store'
import { recipesLine } from '../recipes'
import { setsLine } from '../supersets'
import { rulesLine } from '../rules'
import { useOpen } from './parts'
import { MoveIn, MoveOut } from './MoveIn'
import { ApiSheet } from './ApiRow'
import { AddFromAnywhere, Assistants, OtherCalendar } from './InOut'
import { Recipes } from './Recipes'
import { Rules } from './Rules'
import { OpenRow, Over } from './SetupParts'
import { Supersets } from './Supersets'

// What Settings on the iPhone opens beside its own rows: the things that were only set up on a computer. Each row says how
// it stands and opens a sheet of its own.

type Place = 'recipes' | 'sets' | 'rules' | 'in' | 'out' | 'calendar' | 'add' | 'api' | 'assistants'

/** The two sections in Settings, and whichever of their sheets is open. */
export function SetUp() {
  const s = useMayorly()
  const [open, show, close] = useOpen<Place>()
  // Something started from one of them takes you to the timer, and nothing of this stays over it.
  useEffect(() => onFeel((f) => { if (f === 'start') close() }), [close])
  const Page = open && { recipes: Recipes, sets: Supersets, rules: Rules, in: MoveIn, out: MoveOut, calendar: OtherCalendar, add: AddFromAnywhere, api: ApiSheet, assistants: Assistants }[open.it]
  return (
    <>
      <section>
        <h2 className="section-title" data-setting="What runs by itself, automation, set up">What runs by itself</h2>
        <div className="list">
          <OpenRow title="Recipes" sub={recipesLine(s)} words="recurring, daily, weekly, monthly, every day, template, checklist, repeat, automatic tasks" onOpen={() => show('recipes')} />
          <OpenRow title="Supersets" sub={setsLine(s)} words="rotation, rounds, slots, circuit, sequence, playlist, alternate ledgers, alternate between tasks" onOpen={() => show('sets')} />
          <OpenRow title="House rules" sub={rulesLine(s)} words="clerk, corrections, learned, permissions, instructions, what the clerk may do, ask first, new ledgers, fold" onOpen={() => show('rules')} />
        </div>
      </section>
      <section>
        <h2 className="section-title" data-setting="Your data, files, move">In and out</h2>
        <div className="list">
          <OpenRow title="Bring tasks in" sub="From another app, a file or a list" words="import, move in, switch from another app, todoist, ticktick, things, google tasks, microsoft to do, outlook, reminders, csv, paste, file" onOpen={() => show('in')} />
          <OpenRow title="Take your data out" sub="Take everything out again as JSON, or take tasks as CSV and Markdown." words="export, download, backup, copy, json, csv, markdown, excel, time log, timesheet" onOpen={() => show('out')} />
          <OpenRow title="Your plan in another calendar" sub="Google's, Apple's or any other" words="feed, subscribe, google calendar, apple calendar, ical, share the plan, address" onOpen={() => show('calendar')} />
          <OpenRow title="Add from anywhere" sub="An address that adds a task, for mail and shortcuts" words="email to task, mail, gmail, api, webhook, zapier, ifttt, shortcuts, form, script, curl, integration, automation, address" onOpen={() => show('add')} />
          <OpenRow title="API" sub="Tokens for a script or Zapier to read and change it" words="api, token, developer, rest, json, script, zapier, n8n, make, webhook, curl, automation, integration, key" onOpen={() => show('api')} />
          <OpenRow title="Connect an assistant" sub="Claude or ChatGPT sees and changes your list" words="connector, mcp, assistant, ai, chatbot, plugin, claude, chatgpt" onOpen={() => show('assistants')} />
        </div>
      </section>
      <Over>{open && Page && <Page key={`${open.it}-${open.n}`} onClose={close} />}</Over>
    </>
  )
}
