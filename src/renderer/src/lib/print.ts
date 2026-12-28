import type { MayorlyState } from '@core/index'
import { printPage, type PaperGroup } from '../../../shared/printpage'
import { bridge } from '../bridge'

/** A list on paper, by the system's own dialog. The app prints a page nobody sees, and so does a browser, in a frame of its own: never the deck. */
export function printTasks(s: MayorlyState, title: string, groups: PaperGroup[]): void {
  if (!groups.some((g) => g.tasks.length)) return
  const html = printPage(s, title, groups, Date.now())
  if (bridge.print) return void bridge.print(html)
  const frame = document.createElement('iframe')
  frame.title = title
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position: fixed; left: -9999px; width: 210mm; height: 297mm; border: 0;'
  frame.srcdoc = html
  frame.onload = () => {
    const page = frame.contentWindow
    if (!page) return frame.remove()
    page.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 0))
    page.focus()
    page.print()
  }
  document.body.append(frame)
}
