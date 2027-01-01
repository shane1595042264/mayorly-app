module.exports = [
  // MAYOR-186, 189.
  { id:15,name:'Calendar arrows pick a day, a new event stays there, undo removes it and plans avoid busy hours',async run(p){
    await p.deck('Calendar'); const before=await p.read('document.querySelector(".cal-dayhead.is-on")?.innerText')
    await p.press('ArrowRight'); const day=await p.read('document.querySelector(".cal-dayhead.is-on")?.innerText')
    p.check(before!==day && !!day,'arrow selected another visible day',{before,day})
    await p.press('n'); await p.until('new event form shown',()=>p.visible('form.cal-sel'))
    const from=await p.read('document.querySelector("form.cal-sel input[type=datetime-local]").value')
    await p.type('Book a haircut'); await p.press('Enter'); await p.until('event saved once',async()=>(await p.state()).calendar.events.filter(e=>e.title==='Book a haircut').length===1)
    await p.gone('form.cal-sel'); await p.see('Book a haircut','.cal-grid')
    const event=(await p.state()).calendar.events.find(e=>e.title==='Book a haircut')
    p.check(event.start===new Date(from).getTime(),'saved on the form\'s chosen day and hour',{event,from})
    await p.until('planner has placed tasks around the busy events',async()=>{const s=await p.state();return s.calendar.plannedAt>event.createdAt && s.calendar.blocks.length>0},5000)
    const s=await p.state(); const busy=[...s.calendar.events.filter(e=>!e.entryId),...s.calendar.external.filter(e=>!e.free)]
    const overlaps=s.calendar.blocks.filter(b=>!b.pulled && busy.some(e=>b.start<e.end && b.end>e.start))
    p.check(overlaps.length===0,'planned tasks keep out of busy hours',overlaps)
    await p.press(process.platform==='darwin'?'Cmd+z':'Ctrl+z'); await p.until('event undone',async()=>!(await p.state()).calendar.events.some(e=>e.title==='Book a haircut'))
    await p.until('event gone from the calendar',()=>p.read('!Array.from(document.querySelectorAll(".cal-event .cal-item-title")).some(e=>e.textContent.includes("Book a haircut"))'))
  }},
  // For a day or two in December 2026 the next key went into the sheet, and with the plan's settings up it changed one's hours.
  ...[['d', 'Due', 'fri'], ['r', 'Name', 'Review the report'], ['E', 'Estimate in minutes', '45'], ['D', 'How often it comes back', 'every friday']].map(([key, label, value], i) => ({
    id: 27 + i, name: `In the calendar ${key} puts the cursor in a box of the task, and after Enter the keys are the week's again`, async run(p) {
      await p.deck('Calendar'); await p.until('a planned task is visible', () => p.visible('.cal-block'))
      await p.click('.cal-block')
      const selected = await p.read('document.querySelector(".cal-block.is-selected")?.dataset.row')
      const id = (await p.state()).calendar.blocks.find(b => b.id === selected).entryId
      const original = (await p.state()).entries.find(e => e.id === id)
      await p.press(key)
      await p.until(`${label} has the cursor`, () => p.read(`document.activeElement?.getAttribute('aria-label') === ${JSON.stringify(label)}`))
      await p.replace(value); await p.press('Enter')
      await p.until('the edit has released the cursor', () => p.read(`!document.activeElement?.matches('input,textarea')`))
      await p.until('task edit is kept', async () => { const e = (await p.state()).entries.find(e => e.id === id); return key === 'r' ? e.title === value : key === 'E' ? e.estimateMin === 45 : key === 'D' ? !!e.repeat : e.due !== null })
      const hours = JSON.stringify((await p.state()).settings.calendar.hours)
      const before = await p.read('document.querySelector(".cal-dayhead.is-on")?.innerText')
      await p.press('l'); await p.until('l picks the next day instead of where you left off', async () => { const after = await p.read('document.querySelector(".cal-dayhead.is-on")?.innerText'); return before !== after && !!after })
      p.check((await p.state()).entries.find(e => e.id === id).next === original.next, 'navigation did not write into the task', (await p.state()).entries.find(e => e.id === id))
      await p.press('a'); await p.until('a opens the calendar ask box', () => p.read('document.activeElement?.id === "cal-ask"'))
      await p.press('Escape'); await p.press('n'); await p.until('n opens an event', () => p.visible('form.cal-sel'))
      p.check(JSON.stringify((await p.state()).settings.calendar.hours) === hours, 'calendar commands leave hours alone', (await p.state()).settings.calendar.hours)
    },
  })),
  ...['n', 'a', 'l', 'g'].map((key, i) => ({
    id: 31 + i, name: `With the plan's settings open ${key} is still the calendar's key and changes none of them`, async run(p) {
      await p.deck('Calendar')
      // The plan is there a moment after the page is, and the first thing of the week is another one then.
      await p.until('a planned task is visible', () => p.visible('.cal-block'))
      await p.press('g'); await p.until('g picks one', () => p.visible('[data-row].is-selected'))
      const first = await p.read('document.querySelector("[data-row].is-selected")?.dataset.row')
      await p.press('j'); await p.press('j'); await p.press(',')
      await p.until('plan settings visible', () => p.visible('.cal-settings-head'))
      const before = (await p.state()).settings.calendar
      const day = await p.read('document.querySelector(".cal-dayhead.is-on")?.innerText')
      await p.press(key)
      p.check(JSON.stringify((await p.state()).settings.calendar) === JSON.stringify(before), `${key} leaves the plan settings unchanged`, (await p.state()).settings.calendar)
      if (key === 'n') await p.until('new event form opened', () => p.visible('form.cal-sel'))
      if (key === 'a') await p.until('ask box has the cursor', () => p.read('document.activeElement?.id === "cal-ask"'))
      if (key === 'l') await p.until('l moves a day', async () => day !== await p.read('document.querySelector(".cal-dayhead.is-on")?.innerText'))
      if (key === 'g') await p.until('g picks the first calendar item', () => p.read(`!document.activeElement?.matches('input,textarea,select') && document.querySelector('[data-row].is-selected')?.dataset.row === ${JSON.stringify(first)}`))
    },
  })),
]
