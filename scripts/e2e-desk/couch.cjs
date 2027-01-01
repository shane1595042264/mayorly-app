const coins = s => s.tokens.reduce((n,t)=>n+t.amount,0)
module.exports = [
  // MAYOR-112, 123.
  { id: 11, name: 'A rest asks for a chore, Done takes it off the list, another comes and Option+R returns to work', async run(p) {
    await p.start('Send the invoice'); const id = (await p.state()).desk.block.entryId
    await p.setup({type:'desk/skip'})
    await p.until('rest chore card shown', () => p.visible('.chore'))
    const chore=(await p.state()).desk.block.chore.id; await p.click('.chore .is-main'); await p.until('chore marked done',async()=>!!(await p.state()).chores.find(c=>c.id===chore).doneAt); await p.until('another chore replaces it',async()=>{const s=await p.state();return s.desk.block.chore?.id!==chore && !await p.visible('.chore.is-done')},7000); await p.press('Alt+r')
    await p.until('work task returned after rest', async () => { const s=await p.state(); return s.desk.block?.entryId===id && s.desk.block.kind==='focus' })
  }},
  { id: 12, name: 'The couch charges each tomato and switching to work and back keeps the block clock', async run(p) {
    await p.setup({type:'leisure/add',title:'Read chapter seven'}); const initial=await p.state(); const item=initial.leisure.at(-1); await p.past('leisure',item.id,initial.settings.focusMin*60000-1800); const balance=coins(await p.state()); await p.start('Send the invoice'); const work = (await p.state()).desk
    await p.deck('Shelf'); await p.press('c'); await p.until('couch list shown', () => p.visible('.leisure-row')); await p.press('g'); await p.press('Enter')
    await p.until('couch running', async () => (await p.state()).desk.block?.kind==='leisure')
    const couch = (await p.state()).desk
    p.check(couch.holster?.bankMs===work.bankMs+couch.runStartedAt-work.runStartedAt,'work clock banked at the switch',{work,couch})
    await p.press('Escape'); await p.press('Alt+q'); await p.until('work restored', async () => (await p.state()).desk.block?.entryId===work.block.entryId)
    const resumedWork=(await p.state()).desk
    p.check(resumedWork.bankMs===couch.holster.bankMs,'work clock resumes where it stood',{saved:couch.holster.bankMs,restored:resumedWork.bankMs})
    p.check(resumedWork.holster?.bankMs===couch.bankMs+resumedWork.runStartedAt-couch.runStartedAt,'couch clock banked at the switch',{couch,resumedWork})
    await p.press('Alt+q'); await p.until('couch restored', async () => (await p.state()).desk.block?.leisureId===couch.block.leisureId)
    p.check((await p.state()).desk.bankMs===resumedWork.holster.bankMs,'couch clock resumes where it stood',{saved:resumedWork.holster.bankMs,restored:(await p.state()).desk.bankMs}); p.check((await p.state()).desk.block.durationMs===couch.block.durationMs, 'couch block length kept', (await p.state()).desk); await p.until('one tomato charges one coin',async()=>coins(await p.state())===balance-1,4500)
    await p.press('Alt+Shift+r'); await p.until('couch title shown', () => p.visible('.drawer-title'))
  }},
  // MAYOR-199.
  { id: 13, name: 'The market buys only with Enter on the picked card and undo gives the coins back', async run(p) {
    await p.setup({type:'market/add',title:'Read chapter seven',price:2})
    const before=await p.state(); const item=before.market.find(x=>x.title==='Read chapter seven')
    const market = async () => {
      await p.deck('Shelf')
      if (!await p.visible('.leisure-wrap')) await p.press('c')
      await p.until('Leisure shown',()=>p.visible('.leisure-wrap'))
      if (!await p.visible('.market')) await p.press('m')
      await p.until('market shown',()=>p.visible('.market')); await p.press('g')
    }
    for (const key of 'abcdefghijklmnopqrstuvwxyz') {
      await market(); await p.press(key)
      p.check(coins(await p.state())===coins(before), `letter ${key} buys nothing`, (await p.state()).tokens.slice(-2))
      // x is allowed to remove a card. Bring it back with the real undo key for the next letter.
      if (!(await p.state()).market.some(x=>x.id===item.id && x.archivedAt===null)) await p.press('Alt+u')
      await p.press('Alt+m'); await p.gone('.deck')
    }
    await market(); await p.press('Enter'); await p.until('purchase spends two coins',async()=>coins(await p.state())===coins(before)-2)
    await p.see('Bought', '.market'); await p.press('u')
    await p.until('undo returns balance', async()=>coins(await p.state())===coins(before))
  }},
  // MAYOR-126.
  { id: 14, name: 'A shelf ledger opens, receives a task, the sofa goes to Leisure and Backspace returns', async run(p) {
    await p.deck('Shelf'); await p.press('Enter'); await p.until('ledger page shown',()=>p.visible('.ledger-view'))
    await p.press('n'); await p.type('Book a haircut'); await p.press('Enter'); await p.press('Escape')
    await p.until('task filed in the open ledger',async()=>{const s=await p.state(); return s.entries.some(e=>e.title==='Book a haircut' && e.ledgerId===s.ledgers[0].id)})
    await p.see('Book a haircut','.ledger-view'); await p.press('Backspace'); await p.until('shelf returns',()=>p.visible('.shelf'))
    await p.press('c'); await p.until('Leisure shown',()=>p.visible('.leisure-wrap')); await p.press('Backspace'); await p.until('Backspace returns to shelf',()=>p.visible('.shelf'))
  }},
  // MAYOR-109.
  { id: 22, name: 'A new chore can be done and a weekly chore stays off the list that day', async run(p) {
    await p.deck('Chores'); await p.press('n'); await p.type('Book a haircut'); await p.press('Enter'); await p.until('new chore added',async()=>(await p.state()).chores.some(c=>c.title==='Book a haircut')); await p.press('Escape')
    const s=await p.state(); const c=s.chores.filter(c=>c.title==='Book a haircut').at(-1)
    p.check(!!c,'new chore in state',s.chores)
    await p.click(`[data-row="${c.id}"] .chore-tick`); await p.gone(`.flow-main [data-row="${c.id}"]`)
    await p.press('n'); await p.replace('Read chapter seven every '+await p.read('["sunday","monday","tuesday","wednesday","thursday","friday","saturday"][new Date().getDay()]')); await p.press('Enter'); await p.press('Escape')
    const weekly=(await p.state()).chores.filter(c=>c.title==='Read chapter seven' && c.repeat?.every==='week').at(-1)
    p.check(!!weekly,'new weekly chore', (await p.state()).chores)
    await p.click(`[data-row="${weekly.id}"] .chore-tick`); await p.gone(`.flow-main .flow-list:not(.is-ahead) [data-row="${weekly.id}"]`)
    await p.deck('Flow'); await p.deck('Chores'); p.check(!await p.visible(`.flow-main .flow-list:not(.is-ahead) [data-row="${weekly.id}"]`),'weekly chore still absent on same day',await p.describe())
  }},
  { id: 23, name: 'A ledger heading is added, a key moves a task under it and p1 shows on its row', async run(p) {
    await p.deck('Shelf'); await p.press('Enter'); await p.until('ledger page open',()=>p.visible('.ledger-view'))
    await p.press('N'); await p.type('Work'); await p.press('Enter'); await p.until('new task box under heading',()=>p.read('document.activeElement?.id==="ledger-add"')); await p.press('Escape'); await p.until('cursor leaves new task box',()=>p.read('document.activeElement?.tagName!=="INPUT"'));
    const s=await p.state(); const l=s.ledgers[0]; p.check(l.sections?.some(x=>x.name==='Work'),'heading stored',l.sections)
    await p.press('g'); await p.press('j'); const id=await p.picked(); await p.press('J'); await p.press('M')
    p.check((await p.state()).entries.find(e=>e.id===id)?.sectionId===l.sections.find(x=>x.name==='Work').id, 'task moved under heading', (await p.state()).entries.find(e=>e.id===id))
    await p.see('p1',`[data-row="${id}"]`)
  }},
  { id: 35, name: 'Escape in a ledger\'s form keeps what was typed and goes back one step', async run(p) {
    await p.deck('Shelf'); await p.press('r'); await p.until('ledger form open', () => p.visible('.bay-form'))
    const s = await p.state(); const name = await p.read('document.querySelector(".bay-form input")?.value'); const id = s.ledgers.find(l => l.name === name).id
    await p.click('.bay-form textarea'); await p.replace('Repairs, and the garden'); await p.press('Escape')
    p.check(await p.visible('.bay-form'), 'first Escape only leaves the box', await p.describe())
    await p.press('Escape'); await p.gone('.bay-form')
    p.check(await p.visible('.deck'), 'second Escape leaves the form, not the deck', await p.describe())
    await p.until('edited description is kept', async () => (await p.state()).ledgers.find(l => l.id === id)?.criterion === 'Repairs, and the garden')
    await p.press('Escape'); await p.gone('.deck')
  }},
  { id: 36, name: 'Escape in the form of a new ledger keeps it for when that is opened again', async run(p) {
    await p.deck('Shelf'); await p.press('n'); await p.until('new ledger name focused', () => p.read('!!document.activeElement?.closest(".bay-form")'))
    await p.type('Garden'); await p.press('Escape'); p.check(await p.visible('.bay-form'), 'first Escape only leaves name', await p.describe())
    await p.press('Escape'); await p.gone('.bay-form'); await p.press('n')
    await p.until('new name draft returns', () => p.read('document.querySelector(".bay-form input")?.value === "Garden"'))
    p.check(!(await p.state()).ledgers.some(l => l.name === 'Garden'), 'draft has not created a ledger', (await p.state()).ledgers)
  }},
  ...['couch clear', 'couch remove', 'chore remove'].map((what, i) => ({
    id: 37 + i, name: `After ${what} one Escape closes the deck`, async run(p) {
      if (what.startsWith('couch')) {
        await p.setup({ type: 'leisure/add', title: 'Read chapter seven' }); await p.deck('Shelf'); await p.press('c')
        await p.until('couch row visible', () => p.visible('.leisure-row'))
      } else await p.deck('Chores')
      await p.press('g'); const id = await p.read('document.querySelector("[data-row].is-selected")?.dataset.row')
      const sheet = what.startsWith('couch') ? '.cues-band' : '.chore-edit'
      await p.press('Space'); await p.until('row sheet open', () => p.visible(sheet))
      await p.press(what.endsWith('clear') ? 'c' : 'x'); await p.gone(sheet)
      p.check(!await p.visible(`[data-row="${id}"]`), 'opened item left the list', await p.describe())
      await p.press('Escape'); await p.gone('.deck')
    },
  })),
]
