import { choreFinish, choresOf, choreToday, type Chore } from '@core/index'
import { choreRefused, doneText, forgetOf, laterOf, movedBack } from '../shared/chores'
import { tap } from './feel'
import { act, actAll, current } from './store'
import { showToast } from './toast'

// What is done to a chore, each with its word and an Undo: by a tap on its page (ui/Chores.tsx) and by a key (keylayer.ts).

export const finish = (c: Chore) => {
  const s = current()
  const [at, tz] = [Date.now(), s.settings.calendar.tz]
  act({ type: 'chore/done', id: c.id })
  const done = current().chores.find((x) => x.id === c.id)?.doneAt
  showToast(doneText(choreFinish(c, at, tz), choreToday(s, at)), {
    name: c.title, undo: () => act({ type: 'chore/done', id: c.id, done: false }), still: () => current().chores.some((x) => x.id === c.id && x.doneAt === done && x.removedAt === null),
  })
}
const move = (c: Chore, { to, back, text }: ReturnType<typeof laterOf>) => {
  tap()
  act({ type: 'chore/update', id: c.id, ...to })
  showToast(text, { name: c.title, undo: () => act({ type: 'chore/update', id: c.id, ...back }), still: () => choresOf(current()).some((x) => x.id === c.id) })
}
export const later = (c: Chore) => move(c, laterOf(c, choreToday(current(), Date.now())))
export const forget = (c: Chore) => move(c, forgetOf(c, choreToday(current(), Date.now())))
export const refile = (c: Chore, ledgerId: string | null) => {
  tap()
  const was = current()
  act({ type: 'chore/toEntry', id: c.id, ledgerId })
  const back = movedBack(was, current())
  showToast(`${c.title} is a task now, in ${current().ledgers.find((l) => l.id === ledgerId)?.name ?? 'the tray'}.`, {
    name: c.title, undo: () => actAll(back), still: () => current().chores.some((x) => x.id === c.id && x.removedAt !== null),
  })
}
export const remove = (c: Chore) => {
  tap()
  act({ type: 'chore/remove', id: c.id })
  showToast(`Took ${c.title} off the list.`, {
    name: c.title,
    undo: () => {
      const no = choreRefused(c.title, choresOf(current()))
      if (no) showToast(no)
      else act({ type: 'chore/restore', id: c.id })
    },
    still: () => current().chores.some((x) => x.id === c.id && x.removedAt !== null),
  })
}
