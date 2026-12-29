import { Capacitor, registerPlugin } from '@capacitor/core'
import type { SiriCommand } from '../shared/siri'
import type { Choice } from '../shared/voice'
import { native } from './platform'

// Whether there is a Siri here, and the way to her. What carries her commands out (siri.ts) stands on the layer that
// understands sentences, which is heavy and is loaded only where this says that she is there (main.tsx).

/** A command as the native part hands it over. */
export interface Handed extends SiriCommand {
  /** When it was asked. */
  at?: number
  /** It went to the server, which did not answer in time: it may have been done there. */
  sent?: boolean
}

export interface SiriPlugin {
  /** What waits, oldest first, and the conversation so far. A command stays until it is done, so a page that reloads loses none. */
  take(): Promise<{ commands: Handed[]; talk?: string }>
  done(o: { id: string; says: string; talk: string; options?: Choice[]; asks?: boolean }): Promise<void>
  /** The names changed: Siri reads the file again. */
  refresh(): Promise<void>
  openShortcuts(): Promise<void>
  /** command: one waits. moved: the server did one, and the account went on without this page. */
  addListener(event: 'command' | 'moved', fn: () => void): Promise<unknown>
}

export const Siri = registerPlugin<SiriPlugin>('Siri')

/** This build has Siri: the iPhone app from the version that brought her. */
export const siriAvailable = (): boolean => native && Capacitor.isPluginAvailable('Siri')
export const openShortcuts = (): Promise<void> => Siri.openShortcuts()
