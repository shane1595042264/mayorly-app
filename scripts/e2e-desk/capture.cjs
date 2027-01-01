module.exports = [
  // MAYOR-18, 42, 179. The current keymap makes Enter start, Cmd+Enter file only.
  { id: 3, name: 'Capture keeps a line, starts it on the running clock, reads Friday and shows slash orders', async run(p) {
    await p.start('Send the invoice'); const before = (await p.state()).desk
    await p.press('Alt+n'); await p.type('pay rent friday'); await p.press(process.platform === 'darwin' ? 'Cmd+Enter' : 'Ctrl+Enter')
    await p.until('pay rent filed for Friday', async () => { const s = await p.state(); const e = s.entries.find(e=>e.title === 'pay rent'); return e && e.due && new Date(e.due).getDay() === 5 && s.desk.block.entryId === before.block.entryId })
    await p.press('Alt+n'); await p.type('Book a haircut'); await p.press('Enter')
    await p.until('captured task running on the same block clock', async () => { const s = await p.state(); return s.entries.find(e=>e.id===s.desk.block?.entryId)?.title === 'Book a haircut' && s.desk.status === 'running' && s.desk.runStartedAt === before.runStartedAt && s.desk.bankMs === before.bankMs })
    await p.press('Alt+n'); await p.type('/'); await p.see('/flow', '.capture'); await p.see('/pomo', '.capture')
  }},
  { id: 4, name: 'Find or start puts the matching task on the desk', async run(p) { await p.start('Send the invoice'); await p.press('Alt+Shift+r'); await p.see('Send the invoice', '.drawer-title') } },
]
