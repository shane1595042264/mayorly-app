import { Capacitor } from '@capacitor/core'

export const android = Capacitor.getPlatform?.() === 'android'
