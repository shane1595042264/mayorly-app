import { agoLabel } from './ago'

// The small programs Mayorly runs beside itself, and how each stands (pure): what sees the app in front, whether there
// is a call, the computer's sound. Each starts itself again a few times when it falls over, and then gives up in its own
// way; which have is told in Settings, with a way to start one again. Their list is main/helpers.ts.

export type HelperId = 'apps' | 'calls' | 'sound' | 'mic' | 'mute' | 'media' | 'keys' | 'press' | 'grab' | 'game' | 'contacts' | 'talk' | 'ear'

/** runs; rests: nothing needs it now; falls: it fell over, and is started again by itself; over: once too often, so it is left alone for a while. */
export type HelperState = 'runs' | 'rests' | 'falls' | 'over'

export interface HelperView {
  id: HelperId
  state: HelperState
  /** Since when; of one that is over, since the first time it was, though it has been tried again. */
  since: number
  /** What it said of its last fall. */
  why: string | null
}

/** What each does, as a person would say it, and what does not work without it. */
export const HELPERS: Record<HelperId, { name: string; without: string }> = {
  apps: { name: 'Seeing a prompt in an AI app', without: 'A prompt typed in ChatGPT\'s, Claude\'s or Gemini\'s app, or on its page, may not switch the desk.' },
  calls: { name: 'Knowing that you are in a call', without: 'Nothing goes black for an eye break: the pet says that it is time.' },
  sound: { name: 'Hearing what plays, for voice', without: 'Voice cannot tell a call or a video, so nothing said is sent to an AI.' },
  mic: { name: 'Counting Skydive\'s hours', without: 'The AI tab does not know how long Skydive listened.' },
  mute: { name: 'The sound, off for an eye break', without: 'The sound stays on while the screen is black.' },
  media: { name: 'Pausing a video for an eye break', without: 'A video plays on while the screen is black.' },
  keys: { name: 'Shortcuts beside a password box', without: 'One made of Option may do nothing while the cursor is in a password box, and nobody says why.' },
  press: { name: 'Pressing another app\'s shortcut', without: 'The cursor does not go into the box that one of your own shortcuts opens.' },
  grab: { name: 'Selected text as a task', without: 'What is selected in another app cannot be read.' },
  game: { name: 'Baldur\'s Gate 3 loading screens', without: 'A loading screen does not switch the desk.' },
  contacts: { name: 'Birthdays from Contacts', without: 'New birthdays do not come in.' },
  talk: { name: 'Mayorly\'s own voice', without: 'It asks its questions on the screen alone.' },
  ear: { name: 'Voice', without: 'Nothing you say is heard.' },
}

/** Those a person has to know of: given up, and not simply resting. */
export const stopped = (all: readonly HelperView[]): HelperView[] => all.filter((h) => h.state === 'over')

/** "Stopped 2 h ago, and is tried again every half hour." */
export const stoppedWords = (h: HelperView, now: number): string => `Stopped ${agoLabel(h.since, now)}. It is tried again every half hour.`

const STATE: Record<HelperState, string> = { runs: 'runs', rests: 'rests', falls: 'fell over', over: 'given up' }
/** All of them in a line, for the log. */
export const helpersLine = (all: readonly HelperView[]): string => all.map((h) => `${h.id} ${STATE[h.state]}`).join(', ')
