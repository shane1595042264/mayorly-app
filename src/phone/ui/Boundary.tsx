import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Drawn, screenBroke } from '../drawn'
import { checkForUpdate } from '../updater'
import { Broke } from './Stopped'

/** What catches an error that would leave the phone with a blank screen, and gives it one that says so. */
export class Boundary extends Component<{ children: ReactNode }, { error: unknown; broke: boolean }> {
  state = { error: null as unknown, broke: false }

  static getDerivedStateFromError(error: unknown) {
    return { error, broke: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    screenBroke()
    console.error('[phone] the screen broke:', error, info.componentStack ?? '')
    // What mends it may be out already.
    void checkForUpdate()
  }

  render() {
    return this.state.broke ? <Broke error={this.state.error} /> : <>{this.props.children}<Drawn /></>
  }
}
