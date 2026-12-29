import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'

interface PhonePlugin {
  settings(): Promise<void>
  addListener(event: 'share', fn: (e: { text: string }) => void): Promise<PluginListenerHandle>
}
export const Phone = registerPlugin<PhonePlugin>('Phone')
