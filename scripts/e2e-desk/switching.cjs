module.exports = [
  // MAYOR-5, 29, 31, 40. The list now uses arrows and Q, as the keymap says.
  { id: 1, name: 'Option+Q goes back and back again, its held list picks a task and keeps only the last two', async run(p) {
    await p.start('Send the invoice'); await p.start('Fix the kitchen tap')
    const s = await p.state(); const a = s.entries.find(e=>e.title === 'Send the invoice').id; const b = s.desk.block.entryId
    await p.press('Alt+q'); await p.until('previous task on desk', async () => (await p.state()).desk.block.entryId === a)
    await p.press('Alt+q'); await p.until('back to the second task', async () => (await p.state()).desk.block.entryId === b)
    await p.start('Outline the essay'); const c = (await p.state()).desk.block.entryId
    await p.press('Alt+q'); await p.until('third task replaced oldest in back pair', async () => (await p.state()).desk.block.entryId === b)
    await p.press('Alt+q'); await p.until('third task comes back', async () => (await p.state()).desk.block.entryId === c)
    await p.hold('Alt'); await p.press('q'); const heldAt=Date.now(); await p.until('held switch list shown', () => p.visible('.switcher'))
    const selected = () => p.read('document.querySelector(".switcher [aria-selected=true] .find-title")?.textContent')
    const first = await selected(); await p.press('ArrowDown'); const next = await selected()
    p.check(next && next !== first,'arrow selects another visible switch row',{first,next})
    await p.press('ArrowUp'); p.check(await selected() === first,'up returns to the previous switch row',await selected())
    await p.until('held list has finished appearing',()=>p.read('Number(getComputedStyle(document.querySelector(".switcher")).opacity) > .99'))
    // Q is intentionally held past the app's 130 ms repeat guard.
    await p.until('switch key held past its repeat guard',async()=>Date.now()-heldAt>=300)
    await p.press('q'); const picked = await selected()
    await p.release('Alt'); await p.gone('.switcher')
    await p.until('release puts the highlighted task on the desk',async()=>{const s=await p.state();return s.entries.find(e=>e.id===s.desk.block?.entryId)?.title===picked})
    p.check(picked!==first,'Q steps in the held list',{first,picked})
  }},
  // MAYOR-7.
  { id: 2, name: 'Switching while paused resumes the block where its clock stood; Option+P pauses and resumes', async run(p) {
    await p.start('Send the invoice'); await p.start('Fix the kitchen tap'); await p.press('Alt+p')
    await p.until('paused desk', async () => (await p.state()).desk.status === 'paused'); const before = (await p.state()).desk
    await p.press('Alt+q'); await p.until('switch resumed desk', async () => (await p.state()).desk.status === 'running')
    const after = (await p.state()).desk; p.check(after.bankMs === before.bankMs, 'banked block time preserved', {before, after})
    await p.press('Alt+p'); await p.until('paused again', async () => (await p.state()).desk.status === 'paused')
    await p.press('Alt+p'); await p.until('running again', async () => (await p.state()).desk.status === 'running')
    await p.press('Alt+Shift+r'); await p.see('Send the invoice', '.drawer-title')
  }},
  // MAYOR-22, 28.
  { id: 10, name: 'The quick drawer follows the task on the desk after a switch', async run(p) {
    await p.start('Send the invoice'); await p.press('Alt+Shift+r'); await p.see('Send the invoice', '.drawer-title')
    await p.press('Escape'); await p.gone('.drawer'); await p.start('Fix the kitchen tap'); await p.press('Alt+Shift+r'); await p.see('Fix the kitchen tap', '.drawer-title')
  }},
  { id: 19, name: 'The switch log names the last switch and why it happened', async run(p) {
    await p.start('Send the invoice'); await p.start('Fix the kitchen tap'); await p.press('Alt+Shift+h')
    await p.see('Fix the kitchen tap', '.switch-log'); const log = await p.read('window.__mayorly.switches()')
    p.check(log.length && log[0].cause === 'you' && log[0].via === 'Picked', 'a reason on the last switch', log[0])
  }},
  { id: 25, name: 'The tomato timer counts down by itself and stands while paused', async run(p) {
    await p.start('Send the invoice')
    const read = () => p.read('document.querySelector(".pet .pet-sign")?.textContent')
    const secs = text => text.split(':').reduce((n,x)=>n*60+Number(x),0)
    const first = await read(); p.check(!!first, 'visible tomato clock', first)
    await p.until('clock counted down once', async () => (await read()) !== first, 3000)
    const second = await read(); p.check(secs(first)-secs(second)===1,'one second counted down',{first,second}); await p.until('clock counted down twice', async () => (await read()) !== second, 3000)
    const third=await read(); p.check(secs(second)-secs(third)===1,'next second counted down',{second,third})
    await p.press('Alt+p'); const stopped = await read(); const at = Date.now()
    while (Date.now() - at < 1300) { p.check(await read() === stopped, 'clock stands through a whole second', await read()); await p.frame() }
  }},
]
