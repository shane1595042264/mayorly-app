import type { ReminderSettings } from './model'

/** What rings unless somebody says otherwise. */
export const REMINDERS: ReminderSettings = { on: true, eventMin: 10, dueMin: 30, morningMin: 9 * 60, outside: true, plan: false, again: null }
/** As it came from a save, another version or an agent: a lead in whole minutes up to a week, or none. */
export function cleanReminders(x: unknown): ReminderSettings {
  const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
  const lead = (v: unknown, or: number | null, most: number) => (v === null ? null : typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(most, Math.round(v)) : or)
  const flag = (v: unknown, or: boolean) => (typeof v === 'boolean' ? v : or)
  return {
    on: flag(r.on, REMINDERS.on), eventMin: lead(r.eventMin, REMINDERS.eventMin, 7 * 1440), dueMin: lead(r.dueMin, REMINDERS.dueMin, 7 * 1440),
    morningMin: lead(r.morningMin, REMINDERS.morningMin, 1439), outside: flag(r.outside, REMINDERS.outside), plan: flag(r.plan, REMINDERS.plan),
    again: r.again === null || (typeof r.again === 'number' && r.again < 1) ? null : lead(r.again, REMINDERS.again, 60),
  }
}
