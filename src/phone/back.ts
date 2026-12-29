// A sheet's Escape already knows whether to keep what was typed.
export function backTo(sheet: boolean, selecting: boolean, tab: string) {
  if (sheet) return 'sheet'
  if (selecting) return 'selection'
  if (tab === 'ledgers') return 'page'
  return tab === 'desk' ? 'leave' : 'desk'
}
