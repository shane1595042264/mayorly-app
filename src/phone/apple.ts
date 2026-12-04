import { Capacitor, registerPlugin } from '@capacitor/core'

// Sign in with Apple (AppleSignIn.swift): iOS's sheet, then the identity token, the nonce it was
// made for and the name (given only the first time) go to /auth/apple.

interface AppleSignInPlugin {
  signIn(): Promise<{ identityToken: string; nonce: string; name: string }>
}
const AppleSignIn = registerPlugin<AppleSignInPlugin>('AppleSignIn')

export const appleAvailable = () => Capacitor.isPluginAvailable('AppleSignIn')

export async function appleCredential(): Promise<{ identityToken: string; nonce: string; name: string }> {
  try {
    return await AppleSignIn.signIn()
  } catch (err) {
    const e = err as { code?: string; message?: string }
    throw new Error(e.code === 'CANCELLED' ? 'cancelled' : e.message ?? String(err))
  }
}
