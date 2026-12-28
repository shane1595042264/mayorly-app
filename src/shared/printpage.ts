import { clockText, dayAt, levelText, waitSaid, wallClock, type Entry, type Epoch, type MayorlyState } from '../core/index'
import { machineZone } from './windows'
import { realZone } from './import/dates'

// A list on paper (pure): a page of its own with a box to tick for each task and each step, black on white, so nothing of
// the deck is printed. Days are said with their date, since paper is read tomorrow too. Titles are somebody's words and
// come from other apps as well, so nothing in them may be read as the page's own.

export interface PaperGroup {
  /** Null: the list is one and needs no name. */
  title: string | null
  tasks: Entry[]
  /** When the calendar has each on, for what was only planned there. */
  at?: Map<string, Epoch>
}

const safe = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const STYLE = `
:root { color-scheme: light; }
@page { margin: 16mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 11.5pt/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #000; background: #fff; }
h1 { margin: 0; font-size: 19pt; line-height: 1.2; }
.when { margin: 2pt 0 14pt; font-size: 10pt; }
h2 { margin: 16pt 0 4pt; font-size: 12.5pt; break-after: avoid; }
ul { list-style: none; margin: 0; padding: 0; }
li { display: flex; gap: 9pt; padding: 5pt 0; break-inside: avoid; }
.tasks > li { border-top: 0.5pt solid #bbb; }
.tasks > li:last-child { border-bottom: 0.5pt solid #bbb; }
.box { flex: none; width: 11pt; height: 11pt; margin-top: 2pt; border: 1pt solid #000; font-size: 10pt; line-height: 9pt; text-align: center; }
.what { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.facts { flex: none; font-size: 10pt; text-align: right; }
.steps li { gap: 7pt; padding: 1.5pt 0; font-size: 10.5pt; }
.steps .box { width: 9pt; height: 9pt; font-size: 8pt; line-height: 7.5pt; }
.steps { margin-top: 3pt; }
@media screen { body { max-width: 178mm; margin: 12mm auto; padding: 0 6mm; } }`

const box = (done = false) => `<span class="box">${done ? '\u2713' : ''}</span>`

export function printPage(s: MayorlyState, title: string, groups: PaperGroup[], now: Epoch): string {
  const tz = realZone(s.settings.calendar.tz) ?? machineZone()
  const date = (t: Epoch, long = false) => new Intl.DateTimeFormat('en-US', {
    timeZone: tz, weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric', ...(long || dayAt(t, tz).slice(0, 4) !== dayAt(now, tz).slice(0, 4) ? { year: 'numeric' as const } : {}),
  }).format(t)
  // The last minute of a day is all of it.
  const due = (t: Epoch) => `Due ${date(t)}${wallClock(t, tz).minutes === 1439 ? '' : `, ${clockText(t, tz)}`}`
  const all = groups.flatMap((g) => g.tasks)
  // Whose it is, where they are not all one ledger's.
  const mixed = new Set(all.map((e) => e.ledgerId)).size > 1
  const task = (e: Entry, at?: Epoch) => {
    const facts = [levelText(e.level), at ? clockText(at, tz) : '', e.due ? due(e.due) : '', mixed ? s.ledgers.find((l) => l.id === e.ledgerId)?.code ?? '' : ''].filter(Boolean)
    // A step under another one is kept with a dash before it.
    const steps = (e.subtasks ?? []).map((x) => ((under) => `<li style="margin-left:${under.length * 7}pt">${box(x.done)}<span class="what">${safe(x.text.slice(under.length))}</span></li>`)(/^(?:- )*/.exec(x.text)![0]))
    return `<li>${box()}<div class="what">${safe(e.title)}${e.wait ? ` <span>(${safe(waitSaid(s, e.wait))})</span>` : ''}${steps.length ? `<ul class="steps">${steps.join('')}</ul>` : ''}</div>${facts.length ? `<div class="facts">${safe(facts.join(' \u00b7 '))}</div>` : ''}</li>`
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${safe(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${safe(title)}</h1>
<p class="when">${safe(date(now, true))}, ${all.length} ${all.length === 1 ? 'task' : 'tasks'}</p>
${groups.filter((g) => g.tasks.length).map((g) => `${g.title ? `<h2>${safe(g.title)}</h2>\n` : ''}<ul class="tasks">\n${g.tasks.map((e) => task(e, g.at?.get(e.id))).join('\n')}\n</ul>`).join('\n')}
</body>
</html>
`
}
