module.exports = [
  // MAYOR-139, 181. v marks rows in the current keymap; x deletes them.
  { id: 7, name: 'Flow steps and counted jumps pick rows, marked days affect only the marks, and clear can be undone', async run(p) {
    await p.deck(); await p.press('g'); const ids = await p.read('Array.from(document.querySelectorAll(".flow-main .flow-list [data-row]")).map(e=>e.dataset.row)')
    p.check(ids.length >= 5, 'at least five demo rows', ids)
    await p.press('j'); p.check(await p.picked() === ids[1], 'j picks the next row', await p.picked())
    await p.press('k'); p.check(await p.picked() === ids[0], 'k picks the first row again', await p.picked())
    await p.hold('j'); await p.press('3'); await p.release('j'); p.check(await p.picked() === ids[3], 'held j and 3 picks the fourth row', await p.picked())
    await p.press('g'); await p.press('v'); await p.press('j'); await p.press('v')
    const before = await p.state(); await p.press('z'); const after = await p.state()
    const changed = after.entries.filter(e=>e.notBefore !== before.entries.find(x=>x.id===e.id)?.notBefore).map(e=>e.id)
    p.check(JSON.stringify(changed.sort()) === JSON.stringify(ids.slice(0,2).sort()), 'only two marked tasks move to tomorrow', changed)
    await p.press('Escape'); p.check(await p.visible('.deck'), 'Escape clears marks before closing deck', await p.describe())
    await p.press('g'); const id = await p.picked(); await p.press('c')
    await p.until('selected entry cleared', async () => !!(await p.state()).entries.find(e=>e.id===id)?.doneAt)
    await p.press('u'); await p.until('undo restores entry', async () => (await p.state()).entries.find(e=>e.id===id)?.doneAt === null)
    const restored = await p.read('Array.from(document.querySelectorAll(".flow-main .flow-list [data-row]")).map(e=>e.dataset.row)')
    p.check(JSON.stringify(restored) === JSON.stringify(ids), 'undo restores its place in the flow', restored)
  }},
  // MAYOR-181.
  { id: 8, name: 'Space opens a task sheet, field letters focus their boxes, edits keep and Escape leaves box then sheet', async run(p) {
    await p.deck(); await p.press('g'); const id = await p.picked(); await p.press('Space'); await p.until('task sheet open', () => p.visible('.row-sheet'))
    for (const [key, field] of [['n','note'],['s','step'],['l','next'],['d','due'],['b','from'],['r','remind'],['o','often'],['g','tags'],['e','takes'],['m','sitting'],['w','wait'],['q','cue']]) {
      await p.press(key); p.check(await p.read(`document.activeElement?.closest('[data-field]')?.dataset.field === ${JSON.stringify(field)}`), `${key} focuses ${field}`, await p.read('document.activeElement?.outerHTML'))
      await p.press('Escape'); p.check(await p.visible('.row-sheet'), 'first Escape keeps sheet', await p.describe())
    }
    await p.press('t'); await p.until('title letter focuses its edit box',()=>p.read('document.activeElement?.getAttribute("aria-label")==="Name"')); await p.press('Escape');
    await p.press('p'); await p.until('priority letter selects p1',async()=>(await p.state()).entries.find(e=>e.id===id)?.level===1);
    await p.press('i'); await p.until('one-piece letter changes its checkbox',async()=>(await p.state()).entries.find(e=>e.id===id)?.splittable===false);
    await p.press('O'); await p.until('off-calendar letter changes its checkbox',async()=>(await p.state()).entries.find(e=>e.id===id)?.offCalendar===true);
    await p.press('n'); await p.type('Read chapter seven'); await p.press('Escape')
    await p.until('notes kept on blur', async () => (await p.state()).entries.find(e=>e.id===id)?.notes.includes('Read chapter seven'))
    await p.press('Escape'); await p.gone('.row-sheet'); p.check(await p.visible('.deck'), 'sheet closes before deck', await p.describe())
  }},
  { id: 9, name: 'Clearing the desk task pays its tomatoes and goes on to the next task', async run(p) {
    const s = await p.state(); const e = s.entries.find(e=>e.title==='Send the invoice')
    // Set up past work, before the clear key is tested. The live heartbeat still does its own work.
    await p.setup({type:'desk/deploy',mode:'blitz'})
    await p.setup({type:'desk/swap', ledgerId:e.ledgerId, entryId:e.id})
    await p.past('focus',e.id,s.settings.focusMin*60000); const before=(await p.state()).tokens.reduce((n,t)=>n+t.amount,0)
    await p.press('Alt+c'); await p.until('desk task cleared and moved on', async () => {const a=await p.state(); return !!a.entries.find(x=>x.id===e.id)?.doneAt && a.desk.block?.entryId !== e.id})
    p.check((await p.state()).tokens.reduce((n,t)=>n+t.amount,0)===before+1,'one tomato paid one coin',(await p.state()).tokens.slice(-2))
    await p.press('Alt+Shift+r'); await p.see('Fix the kitchen tap','.drawer-title')
  }},
  // MAYOR-108.
  { id: 21, name: 'A superset can be made, saved and started in Flow', async run(p) {
    await p.deck(); await p.press('m'); await p.until('superset editor shown', () => p.visible('.supersets'))
    await p.click('.ss-new'); await p.click('.ss-editor [data-field="title"] input'); await p.replace('Work and study')
    await p.click('.ss-editor input.mono'); await p.replace('WRK 25, STU 20 x2'); await p.press('Enter'); await p.press('Escape')
    await p.click('text=Save'); await p.until('superset saved', async () => (await p.state()).supersets.some(x=>x.name==='Work and study'))
    await p.click('.ss-editor .btn.primary'); await p.until('saved superset running', async () => {const s=await p.state(); return s.desk.plan?.mode==='superset' && s.desk.plan.supersetId===s.supersets.find(x=>x.name==='Work and study')?.id})
    await p.see('LIVE', '.ss-list')
  }},
  // Seven seconds long the line lay on Start and Save there. GitHub's Windows machines, which are that small, found it.
  { id: 26, name: 'On a small screen what Undo says lies on nothing that can be pressed', size: [1024, 768], async run(p) {
    await p.deck(); await p.press('m'); await p.until('superset editor shown', () => p.visible('.supersets'))
    await p.click('.ss-new'); await p.click('.ss-editor [data-field="title"] input'); await p.replace('Work and study'); await p.press('Escape')
    await p.click('text=Save'); await p.see('Added: Work and study', '.undo-bar')
    for (const name of ['Start', 'Save']) await p.until(`${name} is free to press`, () => p.read(`return (() => { const e = [...document.querySelectorAll('.ss-editor button')].find(b => b.textContent.trim() === '${name}'); const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })()`), 2000)
    await p.click('.undo-do'); await p.until('the new superset gone again', async () => !(await p.state()).supersets.some(x => x.name === 'Work and study'))
  }},
  { id: 24, name: 'Record, history and trash open by their keys, and a deleted task comes back', async run(p) {
    await p.deck('Record'); await p.until('record shown', () => p.visible('.rec'))
    await p.deck('Flow'); await p.press('g'); const id = await p.picked(); await p.press('x')
    await p.until('task moved to trash', async () => (await p.state()).trash.some(e=>e.id===id))
    await p.press('H'); await p.until('history shown', () => p.visible('.history')); await p.press('t'); await p.see('Trash','.history')
    await p.press('g'); await p.press('u'); await p.until('task restored from trash', async () => (await p.state()).entries.some(e=>e.id===id))
    await p.press('Backspace'); await p.until('restored task row visible', () => p.visible(`[data-row="${id}"]`))
  }},
  { id: 40, name: 'With tips in force mode a click still puts the cursor in the box for a new task', async run(p) {
    const s = await p.state(); await p.setup({ type: 'settings/update', patch: { tips: { ...s.settings.tips, on: true, force: true } } })
    await p.deck('Flow'); await p.press('g'); const id = await p.picked(); const before = (await p.state()).entries.find(e => e.id === id).notes
    await p.press('Space'); await p.until('task sheet open', () => p.visible('.row-sheet')); await p.click('#flow-add')
    await p.type('nmilk'); await p.press('Enter')
    await p.until('new task is filed', async () => (await p.state()).entries.some(e => e.title === 'nmilk'))
    p.check((await p.state()).entries.find(e => e.id === id).notes === before, 'open task notes stay as they were', (await p.state()).entries.find(e => e.id === id))
  }},
  { id: 41, name: 'In the supersets g and G go to the first and the last', async run(p) {
    const s = await p.state()
    for (let i = 0; i < 3; i++) await p.setup({ type: 'superset/save', superset: { id: `regression-ss-${i}`, name: `Reading ${i}`, slots: [{ id: `slot-${i}`, target: { kind: 'ledger', ledgerId: s.ledgers[0].id }, minutes: 25 }], rounds: 2, restMin: 5, roundRestMin: 10, order: 'fixed', onClear: 'next-slot' } })
    await p.deck('Flow'); await p.press('m'); await p.until('superset editor visible', () => p.visible('.ss-editor'))
    const ids = await p.read('Array.from(document.querySelectorAll(".ss-list [data-row]")).map(e => e.dataset.row)')
    await p.press('j'); await p.press('j'); await p.press('g')
    p.check(await p.read('document.querySelector(".ss-list .on")?.dataset.row') === ids[0], 'g picks first superset', await p.describe())
    p.check(await p.read('!document.activeElement?.matches("input,textarea")'), 'g does not focus Rest', await p.describe())
    await p.press('G'); p.check(await p.read('document.querySelector(".ss-list .on")?.dataset.row') === ids.at(-1), 'G picks last superset', await p.describe())
  }},
  ...['f', 'n'].map((key, i) => ({
    id: 42 + i, name: `A key of one's own, ${key} for Clear, clears the task, whatever letters there are`, async run(p) {
      await p.setup({ type: 'settings/update', patch: { keymap: { 'list.clear': [key] } } })
      await p.deck('Flow'); await p.press('g'); const id = await p.picked()
      if (key === 'n') { await p.press('Space'); await p.until('sheet open', () => p.visible('.row-sheet')) }
      await p.press(key); await p.until('custom key cleared the task', async () => !!(await p.state()).entries.find(e => e.id === id)?.doneAt)
    },
  })),
]
