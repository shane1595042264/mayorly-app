import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { ArrowsClockwise, ArrowsLeftRight, Broom, CalendarBlank, CaretDown, Check as CheckMark, Gauge, GoogleLogo, Keyboard, Microphone, Play, Plus, Robot, ShieldStar, SpeakerHigh, TextAa, Timer, Trash, UploadSimple, UserCircle, type Icon } from '@phosphor-icons/react'
import { alarmInstead, ALARM_TONES, birthdayCount, choresNow, clockHere, dayTime, DEFAULT_HOTKEYS, FEEDS_CAP, FILL_KINDS, FILL_NAMES, hourCycle, RULE_HOTKEY, LEDGER_CAP, scopeOf, TEXT_MAX, TEXT_MIN, type AlarmChoice, type AlarmKind, type AlarmTone, type ChoreSettings, type ClerkSettings, type ReminderSettings, type EyeSettings, type MayorlyState, type HotkeyAction, type Settings, type WebOff, type ClerkAllow, type AutoSwitchRules, type ImpactMoment, type ImpactSettings, type ImpactStyle, type ScopedKey } from '@core/index'
import { isEnter } from '../../../shared/ime'
import { answering, CONTROL_OPTION_APPS, twinOf } from '../../../shared/accelerator'
import { fullWords, momentSaid, syncTrouble } from '../../../shared/synctrouble'
import type { KeyGuardStatus } from '../../../shared/keyguard'
import type { AreaId } from '../../../shared/commands'
import type { AiKeySync, AiProvider, AiPublic, AppInfo, BirthdayStatus, ClaudeHookStatus, SignedIn } from '../../../shared/bridge'
import { DEFAULT_THRESHOLD, TRIALS } from '../../../shared/ai/tuning'
import { AGENT_NAME } from '../../../shared/aiswitch'
import { untilText, webAllOff, WEB_FOR, WEB_FOREVER, webNext, webOf, webSet, WEB_TRIGGERS, webUntil } from '../../../shared/weboff'
import { bridge } from '../bridge'
import type { ExportKind } from '../../../shared/export'
import { openImport } from '../lib/welcome'
import { LINUX } from '../../../shared/linux'
import { hotkeyLabel, IS_MAC, IS_LINUX } from '../lib/keys'
import { useHotkeyCapture } from '../lib/keyCapture'
import { actionFor, GLOBAL_ACTIONS, keyLabel, keymapOpen, keysFor, RULE_HOTKEYS } from '../lib/keymap'
import { aiReads, current, dispatch, useAccount, useAi, useNow, useSyncStatus } from '../store'
import { readerWords } from '../../../shared/ask'
import { alarmIsHere, decodeAlarm, playAlarm, sfx } from '../lib/sound'
import type { GoogleAccount } from '../../../shared/gcal'
import type { DatesView } from '../../../shared/datesread'
import { onDeckTab, requestDeckTab, takeSettingsArea, takeSettingsSection } from '../lib/deckTab'
import { rowAfter } from '../lib/count'
import { lettered, writing } from '../lib/letters'
import { useSteered, walkKey } from '../lib/steps'
import { useLeave } from '../lib/useLeave'
import { IMPACT_MOMENTS, IMPACT_STYLES } from '../../../shared/impact'
import { ArtIcon } from '../lib/Pixel'
import type { ArtId } from '../lib/art'
import { SoundSearch } from './SoundSearch'
import { HoursFields, PLAN_HELP, PlanFields, SessionFields, WorkFields } from './PlanSettings'
import { jumpTo, SettingsSearch } from '../lib/settingsSearch'
import { percent, Slider } from '../lib/Slider'
import { tip } from '../lib/tips'
import { AddAddress } from './AddAddress'
import { ApiRow } from './ApiRow'
import { AdminPanel } from './AdminPanel'
import { ScopeLegend, ScopeMark, ScopeMarks } from './ScopeMark'
import { againsWith, leadsWith, leadWord } from '../../../shared/ringer'
import { Check, KeyMark, Marks, Row, Seg } from './SettingsParts'
import { AnywhereRow } from './AnywhereRow'
import { AboutRow, StoppedRow } from './AboutRow'
import { ClockRow } from './ClockRow'
import { CopiesRow } from './CopiesRow'
import { GooglePlan } from './GooglePlan'
import { OwnCalendars, readOn, useOwnDates } from './OwnCalendars'
import { RecipesRow } from './RecipeForm'
import { ConnectorRow } from './ConnectorRow'
import { VoiceArea } from './VoiceArea'
import { PremiumRow } from './PremiumRow'

const EXAMPLE = IS_MAC ? 'Option+T' : 'Alt+T'

/**
 * Settings is one view per area, picked from the rail, so a section is never lost in a long page.
 * A rail icon the founder has drawn (`art`) shows in place of the Phosphor one.
 */
const AREAS: { id: AreaId; label: string; icon: Icon; art?: ArtId; electron?: boolean }[] = [
  { id: 'timer', label: 'Timer', icon: Timer, art: 'icon.tomato' },
  { id: 'switch', label: 'Auto switch', icon: ArrowsLeftRight, electron: true },
  { id: 'voice', label: 'Voice', icon: Microphone },
  { id: 'sound', label: 'Sound and impact', icon: SpeakerHigh },
  { id: 'pet', label: 'Pet and text', icon: TextAa },
  { id: 'calendar', label: 'Calendar', icon: CalendarBlank },
  { id: 'clerk', label: 'Clerk', icon: Robot, art: 'icon.clerk' },
  { id: 'keys', label: 'Hotkeys', icon: Keyboard },
  { id: 'account', label: 'Account and data', icon: UserCircle },
  // Only for an admin's session (the server says so in the clerk's allowance).
  { id: 'admin', label: 'Admin', icon: ShieldStar, electron: true },
]

/** The area last open, kept while the app runs, so the deck comes back to it. */
let lastArea: AreaId = 'timer'

interface TabProps { s: MayorlyState; kind: 'electron' | 'web'; openKeymap: () => void; openNotes: () => void }

export function SettingsTab(p: TabProps) {
  return <ScopeMarks s={p.s} demo={p.kind === 'web'}><Page {...p} /></ScopeMarks>
}

function Page({ s, kind, openKeymap, openNotes }: TabProps) {
  const ownDates = useOwnDates()
  const [wayland, setWayland] = useState(false)
  useEffect(() => {
    if (IS_LINUX) void bridge.getInfo().then((info) => setWayland(!!info.wayland))
  }, [])
  const st = s.settings
  const set = (patch: Partial<Settings>) => dispatch({ type: 'settings/update', patch })
  const page = useRef<HTMLDivElement>(null)
  const ai = useAi()
  const admin = !!ai.free?.admin
  const areas = AREAS.filter((a) => (a.id === 'admin' ? admin : a.id === 'voice' ? !!bridge.voice : kind === 'electron' || !a.electron))
  const [area, setArea] = useState<AreaId>(() => {
    const asked = takeSettingsArea()
    return areas.find((a) => a.id === asked)?.id ?? (areas.some((a) => a.id === lastArea) ? lastArea : 'timer')
  })
  // One of its sections, by its title: shown as a result of the search is.
  const showSection = () => {
    const title = takeSettingsSection()
    if (title) window.setTimeout(() => {
      const at = [...(page.current?.querySelectorAll<HTMLElement>('.side-title') ?? [])].find((x) => x.textContent === title)
      if (at) jumpTo(at.closest<HTMLElement>('.setting-row') ?? at)
    }, 120)
  }
  useEffect(() => onDeckTab(() => {
    const asked = takeSettingsArea()
    const to = AREAS.find((a) => a.id === asked)
    if (to) go(to.id)
    showSection()
  }), [])
  useEffect(showSection, [])
  useEffect(() => {
    lastArea = area
  }, [area])

  const go = (id: AreaId) => {
    setArea(id)
    page.current?.closest('.deck-body')?.scrollTo({ top: 0 })
  }
  const step = (by: number): AreaId => {
    const i = areas.findIndex((a) => a.id === area)
    const next = areas[Math.min(areas.length - 1, Math.max(0, i + by))].id
    if (next !== area) go(next)
    return next
  }

  // The list keys (j and k unless changed) step through the areas, as they step through a list on
  // the other tabs. Not the arrows: on this tab they scroll.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keymapOpen() || e.altKey || e.ctrlKey || e.metaKey || e.key.startsWith('Arrow')) return
      if (writing(e.target)) return
      const now = current()
      const action = now ? actionFor(e, 'list', now.settings) : null
      const at = areas.findIndex((a) => a.id === area)
      if (!walkKey(e, action === 'list.down' || action === 'list.up' ? action : null, { at, go: (i) => { if (i !== at) go(areas[i].id) }, reach: (from, dir, by) => rowAfter(from, dir, by, areas.length) })) return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useSteered(areas.map((a) => areaRow(a.id)), areas.findIndex((a) => a.id === area))

  /** With the rail focused, the arrows move along it. */
  const onRailKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const id = step(e.key === 'ArrowDown' ? 1 : -1)
    e.currentTarget.querySelector<HTMLElement>(`[data-area-tab="${id}"]`)?.focus()
  }

  /** A search result in another area opens that area before the page scrolls to it. */
  const reveal = (el: HTMLElement) => {
    const id = el.closest<HTMLElement>('[data-area]')?.dataset.area as AreaId | undefined
    if (!id || id === area) return false
    setArea(id)
    return true
  }

  return (
    <div className="settings" ref={page}>
      <div className="settings-layout">
        <div className="settings-side">
          <nav className="settings-rail" aria-label="Settings" onKeyDown={onRailKey}>
            {areas.map((a) => (
              <button
                key={a.id}
                type="button"
                data-area-tab={a.id}
                data-row={areaRow(a.id)}
                className={`settings-rail-item ${area === a.id ? 'on' : ''}`}
                aria-current={area === a.id ? 'page' : undefined}
                onClick={() => go(a.id)}
                {...tip('list.down', 'step through the areas', 'j k')}
              >
                {a.art ? <ArtIcon id={a.art} size={16} fallback={<a.icon size={17} />} /> : <a.icon size={17} />}
                <span>{a.id === 'account' && kind === 'web' ? 'Your data' : a.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="settings-main">
          <SettingsSearch root={page} placeholder="Search settings, or press /" reveal={reveal} />
          <ScopeLegend />

          <Area id="timer" title="Timer" open={area}>
            <Row title="Lengths" desc="Minutes in each block, and how often the long rest comes." setting="focus, rest, long rest, break length, how long, pomodoro, minutes, tomato length, universal, this device, sync">
              <div className="rules rules-4">
                <Num scope="focusMin" label="Focus" help="minutes, and the tomato length" value={st.focusMin} min={1} max={180} onChange={(focusMin) => set({ focusMin })} />
                <Num scope="shortRestMin" label="Rest" help="minutes" value={st.shortRestMin} min={0} max={60} onChange={(shortRestMin) => set({ shortRestMin })} />
                <Num scope="longRestMin" label="Long rest" help="minutes" value={st.longRestMin} min={0} max={120} onChange={(longRestMin) => set({ longRestMin })} />
                <Num scope="longRestEvery" label="Long rest every" help="focus blocks" value={st.longRestEvery} min={1} max={12} onChange={(longRestEvery) => set({ longRestEvery })} />
              </div>
            </Row>
            <Row title="Starting on its own" desc="Off, a block that ends waits for you to start the next one." setting="auto start, autostart, next block, start rests, universal, this device, sync">
              <div className="checks">
                <Check scope="autoStartFocus" label="Start the next focus or couch block on its own" value={st.autoStartFocus} onChange={(autoStartFocus) => set({ autoStartFocus })} />
                <Check scope="autoStartRest" label="Start rests on their own" value={st.autoStartRest} onChange={(autoStartRest) => set({ autoStartRest })} />
              </div>
            </Row>
            {kind === 'electron' && (
              <Row
                title="Closed or locked"
                desc="On, the block in progress runs to its end, and so does the rest after it if rests start on their own. The next block waits for you. Off, the timer pauses."
                setting="close, lid, laptop, sleep, asleep, lock, screen lock, suspend, keep going, keep running, pause"
              >
                <div className="checks">
                  <Check scope="runWhenClosed" label="Keep the timer going when this computer is closed or locked" value={st.runWhenClosed} onChange={(runWhenClosed) => set({ runWhenClosed })} />
                </div>
              </Row>
            )}
            <ChoresRow s={s} set={(chores) => set({ chores })} />
            <EyesRow eyes={st.eyes} set={(eyes) => set({ eyes })} hotkeys={st.hotkeys} />
          </Area>

          {kind === 'electron' && (
            <Area id="switch" title="Auto switch" lede="Rules that change the task on the desk for you." open={area}>
              <BrowserRow st={st} set={set} />
              <AutoSwitchRows off={st.webOff} setOff={(webOff) => set({ webOff })} rules={st.autoSwitch} set={(autoSwitch) => set({ autoSwitch })} hotkeys={st.hotkeys} />
            </Area>
          )}

          {bridge.voice && (
            <Area id="voice" title="Voice" lede="Say what you want done, from across the room, and it is done: nothing to press and no name to call. All of it is this computer's own." open={area}>
              <VoiceArea s={s} voice={bridge.voice} open={area === 'voice'} />
            </Area>
          )}

          <Area id="sound" title="Sound and impact" open={area}>
            <Row scope="sound" title="Sound cues" desc="Every sound off or on, the alarms included: the switch's thud, a task's ding, a tomato." setting="sound, sound cues, switch sound, thud, mute, audio">
              <div className="checks">
                <Check knob="sound" label="Sound cues" value={st.sound} onChange={(sound) => set({ sound })} />
              </div>
            </Row>
            <ImpactRow impact={st.impact} set={(impact) => set({ impact })} />
            <AlarmRows s={s} kind={kind} />
          </Area>

          <Area id="pet" title="Pet and text" open={area}>
            <Row title="Place and size" desc="The bottom corner the pet snaps to on this computer, and how big it is. Drag the tomato to put it anywhere else." setting="HUD, side, scale, pet, corner, size">
              <div className="rules">
                <div className="field">
                  <span className="field-label caps">Side</span>
                  <div className="seg" role="radiogroup" aria-label="HUD side">
                    {(['left', 'right'] as const).map((v) => (
                      <button key={v} role="radio" aria-checked={st.hudSide === v} className={st.hudSide === v ? 'on' : ''} onClick={() => bridge.snap(v === 'left' ? 3 : 4)}>
                        {v === 'left' ? 'Left' : 'Right'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="scoped-field">
                  <Slider label="Scale" min={0.7} max={1.6} step={0.05} value={st.hudScale} says={percent} onChange={(hudScale) => set({ hudScale })} />
                  <span className="marks"><KeyMark knob="hudScale" /><ScopeMark k="hudScale" what="Scale" /></span>
                </div>
              </div>
            </Row>
            <Row scope="text" title="Text size" desc="Per area. The pet grows with its task line." setting="text size, font, zoom, bigger, smaller">
              <div className="rules rules-3">
                <TextSize knob="text.pet" label="Pet" value={st.text.pet} onChange={(pet) => set({ text: { ...st.text, pet } })} />
                <TextSize knob="text.deck" label="Deck" value={st.text.deck} onChange={(deck) => set({ text: { ...st.text, deck } })} />
                <TextSize knob="text.plus" label="Swap menu" value={st.text.plus} onChange={(plus) => set({ text: { ...st.text, plus } })} />
              </div>
            </Row>
            {bridge.usage && (
              <Row title="AI plans" desc="What is left of Claude, ChatGPT, Skydive and Gemini, when each resets and whether you are on pace to use it all are on the deck's AI tab. The pet can say so before any of it is lost." setting="AI usage, limits, usage limit, quota, how much is left, reset, weekly limit, 5 hours, subscription, Claude, ChatGPT, Codex, Skydive, Gemini, waste, unused, pace, reminder, warn">
                <div className="checks">
                  <Check scope="unusedNotice" label="Say a word before a week resets with a good part unused" value={st.unusedNotice} onChange={(unusedNotice) => set({ unusedNotice })} />
                  <Check scope="planBars" label={`Show how much of each is used, as bars under the tomato${admin ? ', and beside them what Mayorly\'s AI key has cost' : ''}`} value={st.planBars} onChange={(planBars) => set({ planBars })} />
                </div>
                <button type="button" className="btn" onClick={() => requestDeckTab('AI')}><Gauge size={14} /> Open the AI tab</button>
              </Row>
            )}
            <Row scope="immersive" title="Immersive" desc={`The screen becomes the timer${st.hotkeys.immersive ? ` (${hotkeyLabel(st.hotkeys.immersive)})` : ''}. How much its dark ground covers what is behind it.`} setting="immersive, full screen, background, ground, transparent, opacity, dim">
              <div className="rules">
                <Slider label="Ground" min={0} max={1} step={0.05} value={st.immersive.ground} says={percent} onChange={(ground) => set({ immersive: { ...st.immersive, ground } })} />
              </div>
            </Row>
            {kind === 'electron' && (
              <Row title={IS_MAC ? 'Startup and menu bar' : 'Startup'} desc={IS_MAC ? 'When Mayorly opens, and what stands in the menu bar.' : 'When Mayorly opens.'} setting="startup, login, launch, menu bar, tray, this computer">
                <div className="checks">
                  <Check scope="openAtLogin" label="Open at login" value={st.openAtLogin} onChange={(openAtLogin) => set({ openAtLogin })} />
                  {IS_MAC && <Check scope="trayTimer" label="Timer beside the menu bar tomato" value={st.trayTimer} onChange={(trayTimer) => set({ trayTimer })} />}
                </div>
              </Row>
            )}
          </Area>

          <Area id="calendar" title="Calendar" lede="The clerk plans open entries into these hours automatically, from now. What does not fit waits beyond the plan. It is one plan, the same on all your devices." open={area}>
            <RemindersRow s={s} set={(reminders) => set({ reminders })} />
            <ClockRow s={s} />
            <Row title="Blocked hours" desc={PLAN_HELP.work} setting="work schedule, work hours, job, holidays, day off, work ledgers, busy, do not schedule, nothing planned, keep free">
              <WorkFields s={s} />
            </Row>
            <Row title="Your hours" desc={PLAN_HELP.hours(s)} setting="your hours, planner hours, available, free time">
              <HoursFields s={s} />
            </Row>
            <Row title="Sessions" desc={PLAN_HELP.sessions} setting="sessions, session length, shortest, longest">
              <SessionFields s={s} />
            </Row>
            <Row title="How it plans" desc="How far ahead, in what order, and what happens at a due." setting="plan range, horizon, mode, rotate, get it done, late, due">
              <PlanFields s={s} />
            </Row>
            <OutsideCalendars s={s} own={ownDates} />
            <OwnCalendars s={s} view={ownDates} ago={heardWhen} />
            <BirthdayRow s={s} />
            <PlanFeed />
          </Area>

          <Area id="clerk" title="Clerk" open={area}>
            {/* In a browser only where ?demo&premium= shows how they look. */}
            {(kind === 'electron' || !!ai.premium) && <AiRows clerk={st.clerk} setClerk={(p) => set({ clerk: { ...st.clerk, ...p } })} />}
            <HouseRulesRow s={s} />
            <RecipesRow s={s} />
            <ConnectorRow />
          </Area>

          <Area id="keys" title="Hotkeys" open={area}>
            <Row
              scope="tips"
              title="Tips"
              desc="Click something a key also does and that key shows, big, in the middle of the screen. In force mode the click does nothing until you press the key."
              setting="tips, force mode, mouse, learn the keys, shortcuts"
            >
              <div className="checks">
                <Check knob="tips.on" label={`Tips when you click something a key does${st.hotkeys.tips && ` (${hotkeyLabel(st.hotkeys.tips)})`}`} value={st.tips.on} onChange={(on) => set({ tips: { ...st.tips, on } })} />
                <Check knob="tips.force" label={`Force mode: the click waits for the key${st.hotkeys.tipsForce && ` (${hotkeyLabel(st.hotkeys.tipsForce)})`}`} value={st.tips.force} onChange={(force) => set({ tips: { ...st.tips, force } })} />
                <Check knob="tips.echo" label="Echo the keys you press, with a combo for keys in a row" value={st.tips.echo} onChange={(echo) => set({ tips: { ...st.tips, echo } })} />
              </div>
            </Row>
            <Row
              scope="tips"
              title="Rows and fields by the keys"
              desc={`Hold ${keyLabel(keysFor('list.down', st)[0])} or ${keyLabel(keysFor('list.up', st)[0])} and type a number: that many rows down or up. ${keyLabel(keysFor('deck.letters', st)[0])} puts a letter on everything there is to press.`}
              setting="vim, vimium, line numbers, relative numbers, count, jump, hints, marks, letters, fields, keyboard"
            >
              <div className="checks">
                <Seg knob="tips.rows" label="Numbers beside the rows" value={st.tips.rows} options={[{ id: 'keys', label: 'With the keys' }, { id: 'always', label: 'Always' }, { id: 'off', label: 'Never' }]} onChange={(rows) => set({ tips: { ...st.tips, rows } })} />
                <Seg knob="tips.digits" label="A number by itself" value={st.tips.digits} options={[{ id: 'tabs', label: 'Goes to a tab' }, { id: 'rows', label: `Is how far ${keyLabel(keysFor('list.down', st)[0])} and ${keyLabel(keysFor('list.up', st)[0])} go` }]} onChange={(digits) => set({ tips: { ...st.tips, digits } })} />
                {st.tips.digits === 'rows' && <p className="field-help">A tab is {IS_MAC ? 'Cmd' : 'Ctrl'} with its number then.</p>}
                <Check knob="tips.letters" label="Every field of a form wears the letter that goes to it" value={st.tips.letters} onChange={(letters) => set({ tips: { ...st.tips, letters } })} />
              </div>
            </Row>
            <Row
              scope="hotkeys"
              title="Global hotkeys"
              desc={<>{!wayland && 'They work from any app. '}To change one, click its box and press the new keys, a combo such as {EXAMPLE} or Ctrl+Shift+Space; Esc keeps the old one, Backspace leaves it without a key. Each auto switch rule has a key of its own beside it, under Auto switch.{IS_MAC && ' Option combos replace the characters they would type while Mayorly runs.'}</>}
              setting="hotkeys, shortcuts, keys, global"
              aside={
                <button type="button" className="btn" onClick={openKeymap} title="Every key in the app, and the ones you changed (? in the deck)" {...tip('deck.keymap', 'every key in the app')}>
                  <Keyboard size={14} /> Keymap
                </button>
              }
            >
              <div className="hotkeys">
                {GLOBAL_ACTIONS.filter(([action]) => !RULE_HOTKEYS.has(action) && action !== 'webOff' && action !== 'eyes').map(([action, label]) => (
                  <HotkeyField key={action} action={action} label={label} onCommit={(v) => set({ hotkeys: { ...st.hotkeys, [action]: v } })} />
                ))}
              </div>
            </Row>
            {wayland && <DesktopShortcuts />}
            {bridge.keyGuard && <KeyGuardRow s={s} set={set} />}
          </Area>

          <Area id="account" title={kind === 'electron' ? 'Account and data' : 'Your data'} open={area}>
            {kind === 'electron' && <AccountRow />}
            {(kind === 'electron' || !!ai.premium) && <PremiumRow />}
            <AnywhereRow />
            <AddAddress />
            <ApiRow />
            <DataRows s={s} kind={kind} openNotes={openNotes} />
            {kind === 'electron' && <DeleteAccountRow />}
          </Area>

          {admin && (
            <Area id="admin" title="Admin" lede="What Mayorly's own AI costs, how many pay for Premium, and who has it without paying. Admins are set on the server and are always members." open={area}>
              <AdminPanel open={area === 'admin'} limit={ai.free?.limit || 10} />
            </Area>
          )}
        </div>
      </div>
    </div>
  )
}

/** One area's view. Every area stays on the page while hidden, so the search finds what is in all of them. */
const areaRow = (id: AreaId) => `area:${id}`

function Area({ id, title, lede, open, children }: { id: AreaId; title: string; lede?: string; open: AreaId; children: ReactNode }) {
  return (
    <div className="settings-area" data-area={id} hidden={open !== id} {...lettered(open === id, id)}>
      <h2 className="settings-area-title">{title}</h2>
      {lede && <p className="settings-area-lede">{lede}</p>}
      {children}
    </div>
  )
}

/** The sound each moment's Try plays with it, so the hit is heard where it lands. */
function cueOf(moment: ImpactMoment, style: ImpactStyle) {
  if (moment === 'switch') sfx.switch(true, style)
  else if (moment === 'done') sfx.clear()
  else if (moment === 'tomato') sfx.tomato()
  else if (moment === 'asleep') sfx.asleep(true)
  else if (moment === 'awake') sfx.awake(true)
  else sfx.block()
}

/** How each moment hits the screen: a style per moment, Try beside each, every screen or one, the words or none. */
function ImpactRow({ impact, set }: { impact: ImpactSettings; set: (i: ImpactSettings) => void }) {
  return (
    <Row
      scope="impact"
      title="Impact"
      desc="How each moment hits the screen. Lightning, Fire, Great wave, Shadow and Another space bring a sound of their own. Try shows any of them for any moment. A bolt and a tsunami run on across your other monitors with every screen on."
      setting="impact, animation, effect, lightning, bolt, thunder, fire, flame, water, wave, shadow, smoke, another space, domain, anime, ripple, tsunami, wave, shockwave, sweep, tide, glow, edges, flash, pulse, shake, words, every screen, monitors, silence, voice asleep, wake up, boom"
    >
      <div className="impact-list">
        {IMPACT_MOMENTS.map((m) => {
          const style = impact.styles[m.id]
          return (
            <div className="field impact-row" key={m.id}>
              <label className="field-label caps" htmlFor={`impact-${m.id}`}>{m.label}</label>
              <select id={`impact-${m.id}`} value={style} onChange={(e) => set({ ...impact, styles: { ...impact.styles, [m.id]: e.target.value as ImpactStyle } })}>
                {IMPACT_STYLES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
              <button className="btn" type="button" disabled={style === 'off'} aria-label={`Try ${m.label}`} onClick={() => { cueOf(m.id, style); bridge.previewImpact(m.id, style) }}><Play size={14} /> Try</button>
            </div>
          )
        })}
      </div>
      <div className="checks">
        <Check knob="impact.everyScreen" label="On every screen" value={impact.everyScreen} onChange={(everyScreen) => set({ ...impact, everyScreen })} />
        <Check knob="impact.words" label="Say it big in the middle of the screen: Switched to, Done, Rest" value={impact.words} onChange={(words) => set({ ...impact, words })} />
      </div>
    </Row>
  )
}

function AlarmRows({ s, kind }: { s: MayorlyState; kind: 'electron' | 'web' }) {
  const [busy, setBusy] = useState<AlarmKind | null>(null)
  const [error, setError] = useState<string | null>(null)
  const upload = async (alarm: AlarmKind) => {
    setBusy(alarm)
    setError(null)
    try {
      const file = await bridge.alarms.pick()
      if (!file) return
      await decodeAlarm(file.dataUrl)
      await bridge.alarms.save(alarm, file.name, file.dataUrl)
    } catch (e) { setError(e instanceof Error ? e.message.replace(/^Error: /, '') : String(e)) }
    finally { setBusy(null) }
  }
  return (
    <>
      <Row scope="alarms" title="Alarms" desc="Work and break sounds. They play while Sound cues is on; Preview always plays." setting="alarm, sound, tone, bell, chime, audio, upload, work starts, break starts, ringtone, notification">
        {(['work', 'rest'] as const).map((alarm) => {
          const choice = s.settings.alarms[alarm]
          const shared = scopeOf(s, 'alarms') === 'universal'
          const label = alarm === 'work' ? 'Work starts' : 'Break starts'
          return (
            <div className="field alarm-row" key={alarm}>
              <label className="field-label caps" htmlFor={`alarm-${alarm}`}>{label}</label>
              <select id={`alarm-${alarm}`} value={choice.tone} onChange={(e) => {
                setError(null)
                void dispatch({ type: 'settings/update', patch: { alarms: { ...s.settings.alarms, [alarm]: { ...choice, tone: e.target.value as AlarmTone } } } })
              }}>
                {ALARM_TONES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                {choice.customId && <option value="custom">{choice.customName ?? 'Custom sound'}</option>}
              </select>
              <button className="btn" type="button" disabled={choice.tone === 'silent'} aria-label={`Preview ${alarm === 'work' ? 'work' : 'break'} alarm`} onClick={() => { setError(null); void playAlarm(choice, true, shared ? alarmInstead(s, alarm) : undefined).catch((e) => setError(e instanceof Error ? e.message : String(e))) }}><Play size={14} /> Preview</button>
              <button className="btn" type="button" disabled={busy !== null || kind !== 'electron'} title={kind === 'web' ? 'Upload custom sounds in the desktop app' : 'A sound file of your own'} onClick={() => void upload(alarm)}><UploadSimple size={14} /> {busy === alarm ? 'Reading' : 'Upload'}</button>
              {shared && <ElsewhereNote choice={choice} instead={alarmInstead(s, alarm)} />}
            </div>
          )
        })}
        <p className="field-help">MP3, WAV, OGG, M4A, AAC or FLAC, up to 5 MB. Custom alarms play up to 15 seconds.</p>
        {error && <p className="field-error" role="alert">{error}</p>}
      </Row>
      <Row title="Sound library" desc="Short sounds to find as you type, for work or break." setting="sound library, search sounds, find a sound, freesound">
        <SoundSearch canSave={kind === 'electron'} />
      </Row>
    </>
  )
}

/** A sound file stays on the computer it was uploaded to, also where the alarms are the same everywhere: says what plays here. */
function ElsewhereNote({ choice, instead }: { choice: AlarmChoice; instead: AlarmChoice }) {
  const [heard, setHeard] = useState(true)
  const [plain, setPlain] = useState(false)
  useEffect(() => {
    let on = true
    void Promise.all([alarmIsHere(choice), alarmIsHere(instead)]).then(([a, b]) => {
      if (on) (setHeard(a), setPlain(!b))
    }, () => {})
    return () => void (on = false)
  }, [choice.customId, choice.tone, instead.customId, instead.tone])
  if (heard) return null
  const name = plain ? 'Classic' : instead.tone === 'custom' ? instead.customName : ALARM_TONES.find((t) => t.id === instead.tone)?.label
  return <p className="field-help alarm-note">{choice.customName} is a file on another computer. This one plays {name}.</p>
}

const mb = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`)
const SYSTEM: Record<string, string> = { mac: 'Mac', windows: 'Windows PC', linux: 'Linux', ios: 'iPhone' }

/** Every device signed in and every assistant connected, one of which can be let go alone. */
function SignedInList({ now }: { now: number }) {
  const [list, setList] = useState<SignedIn | null>(null)
  const [sure, setSure] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = () => bridge.signedIn().then((x) => (setList(x), setError(null))).catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(e)))
  const [open, setOpen] = useState(false)
  const end = (id: string) => (sure === id ? void bridge.endSession(id).then(read, read).finally(() => setSure(null)) : setSure(id))
  const seen = (at: string) => {
    const m = Math.round((now - Date.parse(at)) / 60_000)
    return m < 60 ? 'seen within the hour' : m < 1440 ? `seen ${Math.round(m / 60)} h ago` : `seen ${Math.round(m / 1440)} ${Math.round(m / 1440) === 1 ? 'day' : 'days'} ago`
  }
  const rows = list && [
    ...list.devices.map((d) => ({ id: d.id, name: d.name ?? SYSTEM[d.system ?? ''] ?? 'A device', what: [d.name && SYSTEM[d.system ?? ''], d.here ? 'this device' : seen(d.seen)].filter(Boolean).join(', '), here: d.here })),
    ...list.assistants.map((a) => ({ id: a.id, name: a.name, what: `connected assistant, ${a.readOnly ? 'read only, ' : ''}${seen(a.seen)}`, here: false })),
  ]
  return (
    <div className="signed-in" data-setting="Who is signed in, devices, sessions, sign out one device, connected assistants">
      <button type="button" className="btn ghost" aria-expanded={open} onClick={() => (setOpen(!open), !open && void read())}>{open ? 'Hide who is signed in' : 'Who is signed in'}</button>
      {open && error && <span className="field-error">{error}</span>}
      {open && rows && (rows.length ? (
        <ul className="signed-in-list">
          {rows.map((r) => (
            <li key={r.id}>
              <span><b>{r.name}</b> <span className="field-help">{r.what}</span></span>
              {!r.here && <button type="button" className={`btn small ${sure === r.id ? 'warn' : 'ghost'}`} onClick={() => end(r.id)} onBlur={() => setSure(null)}>{sure === r.id ? 'Confirm: sign out' : 'Sign out'}</button>}
            </li>
          ))}
        </ul>
      ) : <span className="field-help">Nobody else yet. A device signed in before this version shows up within about three weeks.</span>)}
    </div>
  )
}

function AccountRow() {
  const account = useAccount()
  const sync = useSyncStatus()
  const now = useNow(10_000)
  const [available, setAvailable] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [link, setLink] = useState<{ code: string; expiresAt: string } | null>(null)
  useEffect(() => void bridge.accountsAvailable().then(setAvailable), [])
  const linkPhone = async () => {
    setError(null)
    try {
      setLink(await bridge.linkPhone())
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error: /, '') : String(e))
    }
  }
  const linkLeft = link ? Math.max(0, Math.ceil((Date.parse(link.expiresAt) - now) / 60_000)) : 0

  const signIn = async () => {
    setBusy(true)
    setError(null)
    try {
      await bridge.signIn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  let line = ''
  if (sync.phase === 'syncing') line = 'Syncing'
  else if (sync.phase === 'error') line = sync.message ?? 'Sync failed'
  else if (sync.phase === 'idle' && sync.at) {
    const m = Math.round((now - sync.at) / 60_000)
    line = m < 1 ? 'Synced just now' : `Synced ${m} min ago`
  }
  // Said here as in the deck's head, with since when; and the size once it is worth knowing.
  const wrong = syncTrouble(sync, (at) => momentSaid(at, now))
  const full = wrong?.kind === 'refused' ? null : fullWords(sync)
  const size = sync.bytes && sync.limit && sync.bytes * 2 > sync.limit ? `${mb(sync.bytes)} of ${mb(sync.limit)}` : ''

  return (
    <Row title="Account" desc="Keeps your ledgers, entries and record on the server, and the same on every machine you sign in on." setting="Google, sign in, sign out, sync, link a phone, code">
      {!available ? (
        <p className="field-help">This build has no sync server configured.</p>
      ) : account ? (
        <div className="account">
          <div className="account-who">
            <span>{account.name ?? account.email}</span>
            {account.name && <span className="field-help">{account.email}</span>}
          </div>
          <span className={`field-help ${sync.phase === 'error' ? 'field-error' : ''}`}>{wrong?.text ?? line}{size && !wrong && !full ? `${line ? ', ' : ''}${size}` : ''}</span>
          {full && <p className="account-full">{sync.bytes && sync.limit ? `${mb(sync.bytes)} of ${mb(sync.limit)}. ` : ''}{full}</p>}
          <div className="form-actions">
            <button className="btn" onClick={() => void bridge.signOut()}>Sign out</button>
            <button className="btn ghost" title="Every signed-in machine, this one included. Assistants are disconnected and your calendar address stops working." onClick={() => void bridge.signOutEverywhere().catch((e) => setError(e instanceof Error ? e.message : String(e)))}>Sign out everywhere</button>
          </div>
          {error && <span className="field-error">{error}</span>}
          <div className="link-phone" data-setting="Link a phone, iPhone, code">
            <button className="btn ghost" onClick={() => void linkPhone()}>{link && linkLeft > 0 ? 'New code' : 'Link a phone'}</button>
            {link && linkLeft > 0 ? (
              <span className="link-code-line">
                <span className="link-code" aria-label={`Code ${link.code.split('').join(' ')}`}>{link.code.slice(0, 4)} {link.code.slice(4)}</span>
                <span className="field-help">Type it in Mayorly on the phone. Works once, for {linkLeft} more {linkLeft === 1 ? 'minute' : 'minutes'}.</span>
              </span>
            ) : (
              <span className="field-help">Signs Mayorly on your phone in to this account with a one-time code.</span>
            )}
          </div>
          <SignedInList now={now} />
        </div>
      ) : (
        <div className="account">
          {sync.endedAt && <span className="field-help field-error">{sync.message}</span>}
          <button className="btn primary" onClick={() => void signIn()} disabled={busy}>
            <GoogleLogo size={16} weight="bold" aria-hidden />
            {busy ? 'Waiting for the browser' : 'Sign in with Google'}
          </button>
          {error && <span className="field-error">{error}</span>}
        </div>
      )}
    </Row>
  )
}

/** The one thing in Settings that cannot be undone: last, on its own, and asked twice. */
function DeleteAccountRow() {
  const account = useAccount()
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!account) return null
  const remove = async () => {
    if (!confirm) {
      setConfirm(true)
      return
    }
    setConfirm(false)
    setError(null)
    try {
      await bridge.deleteAccount()
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error: /, '') : String(e))
    }
  }
  return (
    <Row title="Delete account" desc="Removes the account and the synced document from the server. This machine keeps its own copy." setting="delete account, remove account, close account">
      <button className="btn warn" onClick={() => void remove()} onBlur={() => setConfirm(false)}>
        {confirm ? 'Confirm: delete the account and its copy on the server' : 'Delete account'}
      </button>
      {error && <span className="field-error">{error}</span>}
    </Row>
  )
}

/** Where the data is, a way out and a way back in; then which build this is. */
function DataRows({ s, kind, openNotes }: { s: MayorlyState; kind: 'electron' | 'web'; openNotes: () => void }) {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const plain = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(e))
  const save = (k: ExportKind) => bridge.exportAs(k).then((p) => setMsg(p ? `Exported to ${p}` : null)).catch((e: unknown) => setMsg(`Could not write the file: ${plain(e)}`))
  useEffect(() => void bridge.getInfo().then(setInfo), [])
  const withFiles = [s.entries, s.leisure, s.trash].some((all) => all.some((x) => x.files?.length))
  const exported = async () => {
    const to = await bridge.exportState()
    if (!to) return setMsg(null)
    const folder = withFiles ? await bridge.files.folder?.() : null
    setMsg(`Exported to ${to}${folder ? `. Pictures and files are only named in it: they are in ${folder}` : ''}`)
  }
  return (
    <>
      <Row
        title="Your data"
        desc={kind === 'electron'
          ? 'One file on this machine, with a copy a day in backups beside it. Export writes the same JSON anywhere. Import puts one together with what is here, or in its place, after another copy to backups.'
          : 'In this browser. Export downloads it as JSON.'}
        setting="export, import, backup, json, file, data folder"
      >
        {kind === 'electron' && info?.dataDir && <p className="field-help mono setting-path">{info.dataDir}</p>}
        <div className="form-actions">
          <button className="btn" onClick={() => void exported().catch((e: unknown) => setMsg(`Could not write the file: ${plain(e)}`))}>Export</button>
          <button className="btn ghost" onClick={openImport}>Import</button>
        </div>
        <p className="field-help">Not in it: AI keys, sign-ins to calendars and accounts, and sounds you uploaded. They stay on this computer.{withFiles && ' Pictures and files on tasks are only named in it.'}</p>
      </Row>
      {bridge.copies && <CopiesRow copies={bridge.copies} />}
      <Row title="From another app" desc="Todoist, TickTick, Microsoft To Do, Things, Google Tasks, Reminders, or any CSV, JSON, ICS, Markdown or text file. You see what comes in, and where it goes, before anything is made." setting="import, move in, todoist, ticktick, outlook, microsoft to do, things, google tasks, apple reminders, reminders app, csv, markdown, ics, json">
        <button className="btn" onClick={openImport}>Bring your tasks with you</button>
      </Row>
      <Row title="Take your tasks out" desc="Take everything out again as JSON, or take your tasks as CSV and Markdown." setting="export, move out, csv, excel, markdown, time log, timesheet">
        <div className="form-actions">
          <button className="btn" onClick={() => void save('tasks')}>Tasks, CSV</button>
          <button className="btn" onClick={() => void save('markdown')}>Tasks, Markdown</button>
          <button className="btn" onClick={() => void save('time')}>Time log, CSV</button>
        </div>
        {msg && <p className="field-help" role="status">{msg}</p>}
      </Row>
      {kind === 'electron' && (
        <Row title="When Mayorly breaks" desc="A report says which version it was and where in the code it broke. No titles, no names, no folders, and not who sent it." setting="crash, report, error, bug, privacy, diagnostics">
          <Seg knob="crashReports" label="Send a report" value={s.settings.crashReports} options={[{ id: 'ask', label: 'Ask me' }, { id: 'always', label: 'Always' }, { id: 'never', label: 'Never' }]} onChange={(crashReports) => dispatch({ type: 'settings/update', patch: { crashReports } })} />
        </Row>
      )}
      <StoppedRow />
      {info && <AboutRow info={info} openNotes={openNotes} />}
    </>
  )
}

/**
 * Bring your own key, the shanejli.com way: paste a key, the provider is read off
 * its shape, its models are listed and the cheapest one is made to answer once.
 * The clerk then files every captured line with the cheapest model, or the one
 * you pick. Keys are sealed on this machine and, with a sync passphrase, shared
 * with the account's other computers, sealed with the passphrase first.
 */
function AiRows({ clerk, setClerk }: { clerk: ClerkSettings; setClerk: (p: Partial<ClerkSettings>) => void }) {
  const ai = useAi()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label)
    setError(null)
    try {
      await fn()
      return true
    } catch (e) {
      setError(plainError(e).replace(/^[a-z_]+: /, ''))
      return false
    } finally {
      setBusy(null)
    }
  }

  const add = async () => {
    if (!key.trim()) return
    if (await run('add', () => bridge.ai.addKey(key))) setKey('')
  }

  const dollars = (micro: number) => (micro < 10_000 ? `$${(micro / 1_000_000).toFixed(4)}` : `$${(micro / 1_000_000).toFixed(2)}`)
  const working = ai.keys.filter((k) => k.status === 'ok')
  const providers = [...new Set(working.map((k) => k.provider))]

  const free = ai.free
  const left = free ? Math.max(0, free.limit - free.used) : 0

  const plan = ai.reads?.kind === 'plan' ? ai.reads : null

  return (
    <>
      <ClerkFills clerk={clerk} set={setClerk} ai={ai} />
      <Row premium="clerk" title="Who reads your lines" desc="Your clerk: it files what you capture, sorts the tray and does what you ask of it in Capture." setting="AI clerk, plan, subscription, Claude, ChatGPT, model, who files">
        <p className="field-help">
          {ai.reads ? <><b>{readerWords(ai.reads)}</b>. </> : 'Nobody yet: lines are filed by their prefix and tag only. '}
          {plan ? 'A plan you pay for already comes before anything else. ' : ai.reads?.kind === 'house' ? 'That is part of Premium, with nothing to set up. Sign in to Claude or ChatGPT on the AI tab, and the plan you pay for reads them first. ' : 'Sign in to Claude or ChatGPT on the AI tab, and the plan you pay for reads them. '}
          They go in the order of your AIs. Gemini's plan is left out here: Google does not let its program work behind another app like this. A Gemini key does.
        </p>
        <div className="btn-row"><button type="button" className="btn" onClick={() => requestDeckTab('AI')}>Your AIs</button></div>
      </Row>
      {free?.available && !ai.premium?.sells && (
        <Row
          title="Free AI"
          desc="Ten filings on Mayorly, for a signed-in account with no plan or key of its own."
          setting="free AI uses, filings, no key"
        >
          <p className="field-help num">
            {free.unlimited
              ? `Unlimited on this account${free.admin ? ', as an admin' : ''}: ${free.used} filed so far.${ai.keys.some((k) => k.status === 'ok') ? ' Your own key files first; a free filing steps in when it fails.' : ''}`
              : ai.keys.some((k) => k.status === 'ok')
              ? `Your own key files. When it fails on a line you capture, a free filing steps in: ${left} of ${free.limit} left.`
              : !free.signedIn
                ? 'Sign in under Account to use them. No key needed.'
                : left > 0
                  ? `${left} of ${free.limit} left. The clerk spends one on each line you capture, never in the background.`
                  : 'All used. Sign in to your Claude or ChatGPT on the AI tab, and the clerk files on that.'}
          </p>
        </Row>
      )}
      <Row
        premium="clerk"
        title="AI keys"
        desc="Nobody needs one: your plans answer, and Mayorly's own AI with Premium. For who has a key all the same."
        setting="AI clerk, API key, keys, Gemini, OpenAI, Anthropic, Claude, xAI, Grok, model, filing"
      >
       <Fold label={ai.keys.length ? `Your ${ai.keys.length === 1 ? 'key' : `${ai.keys.length} keys`}` : 'Use a key of my own'} open={ai.keys.length > 0}>
        <p className="field-help">
          Paste it and the provider is read from the key itself; the cheapest text model that answers is chosen.
          The clerk then files whatever you capture: it picks the ledger by what each says belongs in it, trims the title and reads the estimate.
          Keys stay on this machine unless you sync them below.
        </p>

        {ai.keys.map((k) => (
          <div key={k.id} className={`ai-key ${k.status}`}>
            <div className="ai-key-head">
              <span className="caps">{ai.providers[k.provider]}</span>
              <span className="mono dim">…{k.keyHint}</span>
              <span className={`ai-status caps ${k.status}`}>{k.status === 'ok' ? 'working' : k.status === 'checking' ? 'checking' : 'failing'}</span>
              <span className="ai-key-actions">
                <button className="icon-btn" title="Check the key again" aria-label="Check again" disabled={busy !== null} onClick={() => void run(k.id, () => bridge.ai.recheckKey(k.id))}>
                  <ArrowsClockwise size={14} />
                </button>
                <button className="icon-btn" title="Remove this key" aria-label="Remove" disabled={busy !== null} onClick={() => void run(k.id, () => bridge.ai.removeKey(k.id))}>
                  <Trash size={14} />
                </button>
              </span>
            </div>
            {k.status === 'failing' && k.lastError && <span className="field-error">{k.lastError}</span>}
            {k.status === 'failing' && k.retryAt != null && <span className="field-help">Resting, not removed. The clerk tries it again on its own {restUntil(k.retryAt)}.</span>}
            {k.status === 'checking' && <span className="field-help">From your other computer. Checking it here.</span>}
            {k.models.length > 0 && <label className="field">
              <span className="field-label caps">Model</span>
              <select value={k.preferredModel ?? ''} onChange={(e) => void bridge.ai.setPreferredModel(k.id, e.target.value || null)}>
                <option value="">Cheapest that answered ({k.defaultModel})</option>
                {k.models.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>}
          </div>
        ))}

        {providers.length > 1 && (
          <label className="field">
            <span className="field-label caps">Prefer</span>
            <select value={ai.preferredProvider ?? ''} onChange={(e) => void bridge.ai.setPreferredProvider((e.target.value || null) as AiProvider | null)}>
              <option value="">First working key</option>
              {providers.map((p) => <option key={p} value={p}>{ai.providers[p]}</option>)}
            </select>
          </label>
        )}

        <div className="ai-add">
          <input
            className="mono"
            type="password"
            placeholder="Paste an API key: Gemini, Claude, OpenAI or Grok"
            value={key}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void add()}
            disabled={busy === 'add'}
          />
          <button className="btn primary" onClick={() => void add()} disabled={busy !== null || !key.trim()}>
            {busy === 'add' ? 'Checking' : 'Add key'}
          </button>
        </div>
        {busy === 'add' && <span className="field-help">Listing the key's models, then one tiny request to the cheapest.</span>}
        {error && <span className="field-error">{error}</span>}
        {ai.usage.calls + ai.usage.heard + ai.usage.asked > 0 && (
          <span className="field-help">Last {ai.usage.days} days: {[ai.usage.calls > 0 && `${ai.usage.calls} filed by the clerk`, ai.usage.heard > 0 && `${ai.usage.heard} said and read for voice`, ai.usage.asked > 0 && `${ai.usage.asked} ${ai.usage.asked === 1 ? 'question' : 'questions'} answered`].filter(Boolean).join(', ')}, about {dollars(ai.usage.costMicroUsd)}.</span>
        )}
       </Fold>
      </Row>
      {ai.keys.length > 0 && <KeySyncRow sync={ai.sync} />}
      <ClerkShelf clerk={clerk} set={setClerk} ai={ai} />
      <ClerkAllowance clerk={clerk} set={setClerk} />
    </>
  )
}

/** What few people need, a click away. */
function Fold({ label, open: first, children }: { label: string; open: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(first)
  return (
    <>
      <button type="button" className="btn fold-btn" aria-expanded={open} onClick={() => setOpen(!open)}><CaretDown size={13} weight="bold" aria-hidden className={open ? 'is-open' : ''} />{label}</button>
      {open && children}
    </>
  )
}

/**
 * What the clerk may do to the shelf on its own: start a ledger for a line nothing fits, and fold
 * a ledger it started into one that covers the same ground. How sure it must be is found by trial
 * for the model this machine files with (shared/ai/tuning.ts); moving the slider sets a level of
 * your own instead, which syncs.
 */
function ClerkShelf({ clerk, set, ai }: { clerk: ClerkSettings; set: (p: Partial<ClerkSettings>) => void; ai: AiPublic }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tuned = ai.tuning ?? null
  const level = clerk.minConfidence ?? tuned?.threshold ?? DEFAULT_THRESHOLD
  const pct = (n: number) => `${Math.round(n * 100)}%`
  const running = busy || !!ai.tuningNow
  const working = aiReads(ai)
  const tune = async () => {
    setBusy(true)
    setError(null)
    try {
      await bridge.ai.calibrate()
    } catch (e) {
      setError(plainError(e))
    } finally {
      setBusy(false)
    }
  }
  const whose = clerk.minConfidence !== null ? 'your level' : tuned ? 'tuned' : 'until tuned'
  return (
    <Row
      premium="clerk"
      title="Your shelf"
      desc={`What the clerk may do to your ledgers on its own. It starts a ledger only while the shelf has room for ${LEDGER_CAP}, folds a ledger it started only after a day, and never renames, folds or removes one you wrote or edited.`}
      setting="new ledger, create ledgers, consolidate, fold, merge ledgers, confidence, threshold, tune"
    >
      <div className="checks">
        <Check scope="clerk.createLedgers" label="Start a ledger when nothing fits" value={clerk.createLedgers} onChange={(createLedgers) => set({ createLedgers })} />
        <Check scope="clerk.consolidate" label="Fold its own ledgers into ones that overlap" value={clerk.consolidate} onChange={(consolidate) => set({ consolidate })} />
      </div>
      {(clerk.createLedgers || clerk.consolidate) && (
        <>
          <div className="scoped-field">
            <Slider label="How sure" min={0.5} max={0.99} step={0.01} value={level} says={(n) => `${percent(n)} ${whose}`} onChange={(minConfidence) => set({ minConfidence })} />
            <ScopeMark k="clerk.minConfidence" what="How sure" />
          </div>
          <p className="field-help">
            {running
              ? `Tuning: ${ai.tuningDone ?? 0} of ${TRIALS.length} sample lines filed, half that fit a ledger and half that need a new one. One every few seconds, to stay inside the provider's rate limit.`
              : tuned
                ? `Tuned for ${tuned.model} by trial: at ${pct(tuned.threshold)} it got ${tuned.correct} of ${tuned.total} sample lines right.`
                : working
                  ? `Not tuned yet. It files ${TRIALS.length} sample lines and keeps the level that gets the most right, a wrong new ledger counting worse than a missed one.`
                  : 'Needs a working key to tune.'}
          </p>
          <div className="form-actions">
            <button type="button" className="btn" disabled={running || !working} onClick={() => void tune()}>{running ? 'Tuning' : tuned ? 'Tune again' : 'Tune now'}</button>
            {clerk.minConfidence !== null && (
              <button type="button" className="btn ghost" onClick={() => set({ minConfidence: null })}>{tuned ? `Use the tuned level, ${pct(tuned.threshold)}` : 'Use the tuned level'}</button>
            )}
          </div>
          {error && <span className="field-error">{error}</span>}
        </>
      )}
    </Row>
  )
}

/** What the clerk fills in of a new task beside its ledger. */
function ClerkFills({ clerk, set, ai }: { clerk: ClerkSettings; set: (p: Partial<ClerkSettings>) => void; ai: AiPublic }) {
  return (
    <Row
      premium="fill"
      title="New tasks"
      desc="What your line leaves out, the AI fills in as it files it: on any device, and with whichever of your AIs files. What you write yourself always stands. Change what it filled in, and it knows for the next one like it; the task's own sheet takes all of it off again."
      setting="automatic, automation, configure a task, fill in, priority, tags, estimate, duration, section, steps, checklist, break down"
    >
      <div className="checks">
        <Check scope="clerk.fill" label="Fill in new tasks" value={clerk.fill} onChange={(fill) => set({ fill })} />
      </div>
      {clerk.fill && (
        <>
          <div className="scoped"><span className="field-help">What it fills in</span><Marks scope="clerk.fills" what="What it fills in" /></div>
          <div className="checks" role="group" aria-label="What it fills in">
            {FILL_KINDS.map((k) => <Check key={k} knob={`clerk.fills.${k}`} label={FILL_NAMES[k]} value={clerk.fills[k]} onChange={(v) => set({ fills: { ...clerk.fills, [k]: v } })} />)}
          </div>
        </>
      )}
      {clerk.fill && !ai.locked && !aiReads(ai) && <p className="field-help">Needs one of your AIs: get one ready on the AI tab.</p>}
    </Row>
  )
}

/** The rules that move the desk on their own. Each is built in and only turned on or off here. */
const AUTO_SWITCH: { key: keyof AutoSwitchRules; label: string; help: string }[] = [
  {
    key: 'aiPrompt',
    label: 'When you send an AI a prompt, switch to your recent task',
    help: IS_LINUX && !LINUX.watchApps
      ? 'A prompt switches to your recent task through the Claude Code and Codex hooks or the Chrome extension. Mayorly cannot watch other apps on Linux.'
      : IS_MAC
      ? 'What Alt+Q does, so the wait goes to something else; the next prompt or Alt+Q switches again. While this is on, Mayorly connects Claude Code (one hook in ~/.claude/settings.json, in its app or a terminal) and Codex (one hook in ~/.codex/hooks.json, which it asks you to trust once) by itself, and keeps no word of your prompt; Gemini CLI comes through its own hook. ChatGPT\'s app, Claude\'s chat, Claude Duet, Gemini\'s app, Aside\'s own AI, and ChatGPT, Claude and Gemini in Safari, Firefox and other browsers are seen on the screen, by their Stop button, once you allow Mayorly in Accessibility. In Chrome they come through the Mayorly extension where you have it, else the same way. Not during a rest or when the desk is idle, and not when an AI starts by itself with nobody at the keys.'
      : 'What Alt+Q does, so the wait goes to something else; the next prompt or Alt+Q switches again. While this is on, Mayorly connects Claude Code (one hook in ~/.claude/settings.json, in its app or a terminal) and Codex (one hook in ~/.codex/hooks.json, which it asks you to trust once) by itself, and keeps no word of your prompt; Gemini CLI comes through its own hook. The Claude, ChatGPT and Gemini apps and the AI sites in a browser are seen on the screen while they are in front, their Stop button near the box you type in; ChatGPT, Claude and Gemini in Chrome also come through the Mayorly extension. Not during a rest or when the desk is idle; scheduled tasks and background notices never count.',
  },
  {
    key: 'streamDeath',
    label: 'When the streamer dies in League or GTA, switch to your recent task',
    help: 'For a couch item or task with a context switch rule such as "streamer dies" (or any rule that someone dies or is wasted, on an item whose name says stream or watch), or one whose rules you set to Watching the stream with the eye button. While it runs here and a League of Legends or GTA stream plays in Chrome, on Twitch, YouTube, Kick, Bilibili, Huya or Douyu, Mayorly reads the stream\'s own video and does what Alt+Q does the moment the streamer dies, once per death: in League when the game goes grey, in GTA when it writes WASTED (never FAILED or BUSTED). A stream of another game, or Just Chatting, is never read. It reads the page, never your screen, so your own games never count, and it waits while a League match of yours is running. Needs the Mayorly extension; after an update, press its reload button once in chrome://extensions, then reload the stream page.',
  },
  {
    key: 'streamAd',
    label: 'When the stream plays an ad, switch to your recent task',
    help: 'On the task that watches streams, an ad break starting on its stream (any game or Just Chatting, even in a tab behind others) does what Alt+Q does, so you can get something done instead of listening to it; the stream is muted too while Mute the streams is on, until the break is over, and a notice says when it is. Mayorly knows an ad from the page itself, as an ad blocker does: Twitch\'s ad banner ("xQc is taking an ad break") and countdown, YouTube\'s ad player. Any ad counts: one already running when you come back to the stream or pick its task, and the one before a stream starts. Once per break, so coming back to the stream yourself during the same break stays; until the break ends, an AI prompt does not take you back to it. Bringing the stream to the front during an ad keeps you where you are, muted, and puts its task on the desk once the ad is over. Needs the Mayorly extension; after an update, press its reload button once in chrome://extensions, then reload the stream page.',
  },
  {
    key: 'streamOpen',
    label: 'When you bring a live stream to the front, switch to your stream task',
    help: 'Clicking into a Twitch, Kick, Bilibili 直播, Huya or Douyu page, or a live YouTube video, while the desk is on something else puts your stream task on the desk: the one named like the page (watch theBause for Thebausffs), else the one you watched last. A task watches streams when its rules say the streamer dies or its eye is on. Only the moment the page comes to the front counts, so a stream playing on your other screen never pulls you back; not during a rest, nor right after a death switched you away.',
  },
  {
    key: 'streamMute',
    label: 'Mute the streams when you leave the stream task',
    help: 'Whenever the desk leaves a task that watches streams (a death, an AI prompt, Alt+Q, a pick), every stream playing in Chrome is muted, in whatever tab it is, with the player\'s own mute button on Twitch and YouTube; coming back to that task unmutes them. YouTube TV goes quiet too, whenever the desk leaves the couch for a task, and is heard again back on it. What you muted yourself is left as it is.',
  },
  {
    key: 'leaguePlay',
    label: 'When you play League, switch to your League task',
    help: 'The moment a League of Legends match of yours starts on this computer (the game itself, not the client), the couch item or task whose name says League, LoL or 英雄联盟 goes on the desk; the one you played last if there are several, never one that watches streams. From a rest too, and one already on the desk but paused runs again. Not when the desk is idle, and not without a coin for the couch. While the match runs, an AI prompt or a stream brought to the front leaves the desk on it; Alt+Q or a pick still moves it. Mayorly knows a match from the game itself, which answers on this computer only while one is loaded.',
  },
  {
    key: 'bg3Loading',
    label: "When Baldur's Gate 3 shows a loading screen, switch to your recent task",
    help: "On the couch item or task whose name says Baldur's Gate 3 or BG3, a loading screen in the game does what Alt+Q does, so the wait goes to your recent task. Once per loading screen: coming back to the game while it still loads stays, and until it is done an AI prompt does not take you back to it. Not during a rest or from an idle or paused desk. Mayorly knows a loading screen by the game all but stopping its use of the graphics card, a number Windows gives any program, as it does Task Manager: while that task is on the desk, Mayorly reads it once a second. Nothing on the screen is read, and nothing is kept or sent.",
  },
]

/** The rules in rows by what they listen to. */
const SWITCH_GROUPS: { title: string; desc: string; setting: string; keys: (keyof AutoSwitchRules)[] }[] = [
  {
    title: 'AI prompts',
    desc: 'While an AI works on your prompt, you work on something else.',
    setting: 'claude code, claude, prompt, hook, project, gemini, codex, chatgpt, ai',
    keys: ['aiPrompt'],
  },
  {
    title: 'Streams',
    desc: "Read from the stream's own page in Chrome through the Mayorly extension, never from your screen.",
    setting: 'stream, streamer, twitch, youtube, kick, dies, death, ad, mute, watch',
    keys: ['streamDeath', 'streamAd', 'streamOpen', 'streamMute'],
  },
  {
    title: 'Games',
    desc: IS_MAC || (IS_LINUX && !LINUX.bg3) ? 'Your own League of Legends match, known from the game itself on this computer.' : "Your own games on this computer: a League of Legends match, known from the game itself, and Baldur's Gate 3's loading screens.",
    setting: "league, lol, game, match, play, baldur's gate, bg3, loading",
    // Baldur's Gate 3's loading screen is read from the screen, which a Mac would ask permission for.
    keys: IS_MAC || (IS_LINUX && !LINUX.bg3) ? ['leaguePlay'] : ['leaguePlay', 'bg3Loading'],
  },
]

/**
 * The rules that come from a browser, all off for a while and back by themselves, or until they are turned on again
 * (MAYOR-106). The rules below stay as they are set. The extension's popup has the same, and a switch for each.
 */
function BrowserRow({ st, set }: { st: Settings; set: (p: Partial<Settings>) => void }) {
  const now = useNow(30_000)
  const off = webAllOff(st)
  const some = WEB_TRIGGERS.filter((t) => st.autoSwitch[t.rule] && st.webOff[t.id])
  const next = webNext(st.webOff)
  const key = useHotkeyCapture('webOff')
  const turn = (min: number | null) => set({ webOff: webSet(st.webOff, webUntil(min, Date.now())) })
  return (
    <Row
      title="In the browser"
      desc="Just watching YouTube? Turn off all that a web page can do to the desk, for a while: prompts to an AI on a page, and the stream rules. The rules below stay as they are, and prompts in the apps still count."
      setting="browser, turn off for a while, pause the rules, snooze, disable, youtube, twitch, extension, stop switching, hotkey, shortcut"
    >
      <div className="switch-rule-head">
        <p className={`web-off ${off ? 'is-off' : ''}`} role="status">
          {off ? `Off ${untilText(next ?? WEB_FOREVER, now, 'them')}` : some.length ? `${some.length === 1 ? 'One is' : `${some.length} are`} off for now` : 'On'}
        </p>
        <button
          type="button"
          {...key.box}
          className={`${key.box.className} hotkey-box-rule`}
          aria-label={`The key that turns them off and on: ${key.value ? hotkeyLabel(key.value) : 'none'}. Click and press the new keys`}
          title="Turns them all off and on from any app, the browser too. Click, then press the keys"
        />
      </div>
      {key.note && <div className="switch-rule-key-note">{key.note}</div>}
      <div className="form-actions web-off-for">
        {some.length > 0 && <button type="button" className="btn primary" onClick={() => set({ webOff: webSet(st.webOff, 0) })}>Turn {some.length === 1 ? 'it' : 'them'} on</button>}
        {!off && WEB_FOR.map((f) => (
          <button key={f.name} type="button" className="btn" onClick={() => turn(f.min)}>{f.min === null ? 'Off until I turn them on' : `Off for ${f.name}`}</button>
        ))}
      </div>
    </Row>
  )
}

function AutoSwitchRows({ off, setOff, rules, set, hotkeys }: {
  off: WebOff
  setOff: (o: WebOff) => void
  rules: AutoSwitchRules
  set: (r: AutoSwitchRules) => void
  hotkeys: Settings['hotkeys']
}) {
  return (
    <>
      {SWITCH_GROUPS.map((g) => (
        <Row key={g.title} title={g.title} desc={g.desc} setting={`auto switch, ${g.setting}, hotkey, shortcut`}>
          {AUTO_SWITCH.filter((r) => g.keys.includes(r.key)).map((r) => (
            <SwitchRule
              key={r.key}
              rule={r.key}
              label={r.label}
              help={r.help}
              value={rules[r.key]}
              off={off}
              setOff={setOff}
              onChange={(on) => set({ ...rules, [r.key]: on })}
              hotkeys={hotkeys}
            />
          ))}
        </Row>
      ))}
    </>
  )
}

/**
 * One rule: its switch, its own global hotkey on the right (on and off from any app), and what it
 * does, two lines of that until More opens the rest. With a key set, the switch carries a tip, so a
 * click on it shows the key (and in force mode waits for it).
 */
function SwitchRule({ rule, label, help, value, off, setOff, onChange, hotkeys }: {
  rule: keyof AutoSwitchRules
  label: string
  help: string
  value: boolean
  off: WebOff
  setOff: (o: WebOff) => void
  onChange: (v: boolean) => void
  hotkeys: Settings['hotkeys']
}) {
  const [open, setOpen] = useState(false)
  const action = RULE_HOTKEY[rule]
  const key = useHotkeyCapture(action)
  const web = webOf(rule)
  const until = value && web ? off[web] : 0
  return (
    <div className="switch-rule">
      <div className="switch-rule-head">
        <Check label={label} value={value} onChange={onChange} tip={hotkeys[action] ? tip(`hotkey:${action}`) : undefined} />
        <button
          type="button"
          {...key.box}
          className={`${key.box.className} hotkey-box-rule`}
          aria-label={`The key for this rule: ${key.value ? hotkeyLabel(key.value) : 'none'}. Click and press the new keys`}
          title="Turns this rule on and off from any app. Click, then press the keys"
        />
      </div>
      {key.note && <div className="switch-rule-key-note">{key.note}</div>}
      {web && until > 0 && (
        <p className="field-help switch-rule-off">
          Off {web === 'ai' ? 'in the browser ' : ''}{untilText(until, Date.now())}. <button type="button" className="switch-rule-more" onClick={() => setOff(webSet(off, 0, [web]))}>Turn it on</button>
        </p>
      )}
      <p className={`field-help switch-rule-help ${open ? 'open' : ''}`}>{help}</p>
      {rule === 'aiPrompt' && value && <ClaudeHookLink />}
      <div className="switch-rule-foot">
        <button type="button" className="switch-rule-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Less' : 'More'}</button>
        <ScopeMark k={`autoSwitch.${rule}`} what={label} />
      </div>
    </div>
  )
}

/** When, in a few words: just now, 5 minutes ago, today at 3:12 PM, on Dec 17. */
function heardWhen(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`
  const d = new Date(at)
  if (d.toDateString() === new Date(now).toDateString()) return `today at ${clockHere(at)}`
  return `on ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`
}

/**
 * Whether Claude Code tells Mayorly of your prompts on this computer. Mayorly connects it by itself
 * while the rule is on (asking how it stands is one of the times it tries), so a button shows only
 * when that did not work, with why. The same for Codex, once it has run here (ChatGPT's desktop app
 * brings it): its hook also waits for your trust, which this says until Codex's config trusts the hook
 * as it is now (or a prompt came through since), and says when it is turned off there. On a Mac
 * ChatGPT's app needs no hook, so there this speaks of Codex alone. On a Mac, whether macOS lets Mayorly see a prompt
 * in ChatGPT's, Claude's, Claude Duet's or Gemini's desktop app, or on an AI's page in a browser (Accessibility), with the
 * button that asks. Below them, when
 * the Chrome extension last spoke here (each time Chrome starts it, and whenever it posts), and Add to
 * Chrome, which opens its page in the Chrome Web Store, when it never did or when the one here was
 * loaded by hand and so never updates itself. Without it a prompt in Chrome is still seen while Chrome is in
 * front, by the screen watcher: on a Mac once Accessibility is allowed.
 */
function ClaudeHookLink() {
  const [st, setSt] = useState<ClaudeHookStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [busyCodex, setBusyCodex] = useState(false)
  const link = bridge.claudeHook
  useEffect(() => {
    let live = true
    void link?.get().then((x) => live && setSt(x)).catch(() => {})
    return () => { live = false }
  }, [link])
  if (!link || !st) return null
  const connect = async () => {
    setBusy(true)
    const next = await link.connect().catch(() => ({ connected: false, error: 'That did not work. Try again.' }))
    setSt((prev) => (prev ? { ...prev, ...next } : next))
    setBusy(false)
  }
  const connectCodex = async () => {
    if (!link.connectCodex) return
    setBusyCodex(true)
    const next = await link.connectCodex().catch(() => null)
    setSt((prev) => next ?? (prev?.codex ? { ...prev, codex: { ...prev.codex, error: 'That did not work. Try again.' } } : prev))
    setBusyCodex(false)
  }
  const addToChrome = link.openStore && <button type="button" className="btn" title="Opens its page in the Chrome Web Store" onClick={() => void link.openStore?.()}>Add to Chrome</button>
  const codex = st.codex
  const screen = st.screen
  // ChatGPT's app is seen on a Mac's screen, whatever becomes of the hook, which is then about Codex alone.
  const hooked = IS_MAC || IS_LINUX ? 'Codex' : 'ChatGPT and Codex'
  const have = IS_MAC || IS_LINUX ? 'has' : 'have'
  // Aside is a browser with an AI of its own.
  const apps = screen?.installed.filter((a) => a !== 'aside') ?? []
  const places = screen ? [
    apps.length ? `in the ${listed([...new Set(apps.map((a) => AGENT_NAME[a]))].sort())} desktop app${apps.length > 1 ? 's' : ''}` : '',
    screen.installed.includes('aside') ? 'to Aside itself' : '',
    screen.browsers.length ? `to ChatGPT, Claude or Gemini in ${listed(screen.browsers)}` : '',
  ].filter(Boolean).join(', or ') : ''
  return (
    <>
    {!st.absent && (
      <div className="switch-rule-link" role="status">
        {st.connected ? (
          <><CheckMark size={14} weight="bold" aria-hidden /> Claude Code is connected on this computer</>
        ) : (
          <>
            <span>Claude Code is not connected on this computer</span>
            <button type="button" className="btn" disabled={busy} title="Adds one hook to ~/.claude/settings.json" onClick={() => void connect()}>{busy ? 'Connecting' : st.error ? 'Try again' : 'Connect'}</button>
            {st.error && <span className="field-error">{st.error}</span>}
          </>
        )}
      </div>
    )}
    {codex && (
      <div className="switch-rule-link" role="status">
        {codex.connected && codex.trusted ? (
          <><CheckMark size={14} weight="bold" aria-hidden /> {hooked} {IS_MAC || IS_LINUX ? 'is' : 'are'} connected on this computer{codex.heardAt ? `, last heard from ${heardWhen(codex.heardAt)}` : ''}</>
        ) : codex.connected && codex.off ? (
          IS_LINUX ? <span>Turn on Mayorly’s hook with /hooks in Codex.</span> : <span>{hooked} {have} Mayorly's hook, but it is turned off there: turn it on in ChatGPT's Settings, Hooks.</span>
        ) : codex.connected ? (
          IS_LINUX ? <span>Trust Mayorly’s hook with /hooks in Codex.</span> : IS_MAC
            ? <span>Only if you use Codex in a terminal: it has Mayorly's hook, and skips it until you trust it, with /hooks there or in ChatGPT's Settings, Hooks. ChatGPT's app needs no hook.</span>
            : <span>ChatGPT and Codex have Mayorly's hook, and skip it until you trust it: in ChatGPT, choose Review hooks beside the message box, or open Settings, Hooks.</span>
        ) : (
          <>
            <span>{hooked} {IS_MAC || IS_LINUX ? 'is' : 'are'} not connected on this computer, so a prompt in Codex{IS_MAC ? ' in a terminal' : ''} switches nothing here</span>
            {link.connectCodex && <button type="button" className="btn" disabled={busyCodex} title="Adds one hook to ~/.codex/hooks.json. Codex then asks you to trust it" onClick={() => void connectCodex()}>{busyCodex ? 'Connecting' : codex.error ? 'Try again' : 'Connect'}</button>}
            {codex.error && <span className="field-error">{codex.error}</span>}
          </>
        )}
      </div>
    )}
    {screen && places && (
      <div className="switch-rule-link" role="status">
        {screen.trusted ? (
          <><CheckMark size={14} weight="bold" aria-hidden /> A prompt you send {places} is seen on this computer</>
        ) : (
          <>
            <span>To see a prompt you send {places}, Mayorly needs Accessibility: turn Mayorly on in System Settings, Privacy & Security, Accessibility. It looks only for the Stop button (in Claude Duet, the Stop items of its menus), whether there is a box to type in, and how long ago you pressed a key or the mouse, and tells one chat from another by a number made from its address or title. In a browser it looks at the address or title of the page in front only to know those three apart from every other page. It never reads what you type, and stores nothing it sees.</span>
            {link.openAccessibility && <button type="button" className="btn" onClick={() => void link.openAccessibility?.()}>Open Accessibility</button>}
          </>
        )}
      </div>
    )}
    {st.chrome !== undefined && (
      <div className="switch-rule-link" role="status">
        {!st.chrome ? (
          <>
            <span>
              {IS_LINUX ? 'The Chrome extension has not connected. Mayorly cannot see streams or prompts in Chrome yet.' : IS_MAC
                ? `The Chrome extension has not been heard from on this computer, so no stream is watched; a prompt in Chrome is ${screen?.trusted ? 'still seen while Chrome is in front' : 'seen only once Mayorly has Accessibility'}.`
                : 'The Chrome extension has not been heard from on this computer, so no stream is watched; a prompt in Chrome is still seen while Chrome is in front.'}
            </span>
            {addToChrome}
            <span className="field-help">Added it already? Open it once from Chrome's Extensions menu (the puzzle piece), so it says hello.</span>
          </>
        ) : st.chrome.from === 'folder' || !st.chrome.version ? (
          <>
            <span>
              {st.chrome.version ? `The Chrome extension ${st.chrome.version}` : 'An older Chrome extension'} was last heard from {heardWhen(st.chrome.at)}.
              {' '}It was loaded from a folder, so it never updates itself. Add it from the Chrome Web Store, then remove this one in chrome://extensions.
            </span>
            {addToChrome}
          </>
        ) : (
          <>
            <CheckMark size={14} weight="bold" aria-hidden /> The Chrome extension {st.chrome.version}{st.chrome.from === 'store' ? ', from the Chrome Web Store,' : ''} was last heard from {heardWhen(st.chrome.at)}
            {st.chrome.both && <span className="field-help">Another copy, loaded from a folder, runs beside it and never updates itself: remove that one in chrome://extensions.</span>}
          </>
        )}
      </div>
    )}
    </>
  )
}

const ALLOW: [ClerkAllow, string][] = [['auto', 'Do it'], ['ask', 'Ask first'], ['never', 'Never']]

/** What the clerk may do with an instruction typed into Alt+N, by kind. Done is always undoable from the box. */
function ClerkAllowance({ clerk, set }: { clerk: ClerkSettings; set: (p: Partial<ClerkSettings>) => void }) {
  const row = (scope: 'settings' | 'recipes', label: string, help: string) => (
    <div className="field" key={scope}>
      <span className="field-label caps">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {ALLOW.map(([v, l]) => (
          <button key={v} role="radio" aria-checked={clerk.allow[scope] === v} className={clerk.allow[scope] === v ? 'on' : ''} onClick={() => set({ allow: { ...clerk.allow, [scope]: v } })}>{l}</button>
        ))}
      </div>
      <span className="field-help">{help}</span>
    </div>
  )
  return (
    <Row
      premium="orders"
      scope="clerk.allow"
      title="Instructions"
      desc={<>Type an instruction into Capture, like "set work to weekdays 7am to 4pm" or "every workday add Water the ferns {'{date}'}". Start a line with ! to make sure it is read as one.</>}
      setting="permissions, instructions, auto approve, ask first, what the clerk may do"
    >
      <div className="form-row">
        {row('settings', 'Settings', 'Blocked hours, days off, session lengths.')}
        {row('recipes', 'Recipes and shortcuts', 'Entries it adds on their days, or on a key.')}
      </div>
      <p className="field-help">Do it: done at once, with Undo in the box. Ask first: the box shows Apply.</p>
    </Row>
  )
}

/** When a resting key is tried again, in words. A rest is at most a day, so a time not today is tomorrow. */
function restUntil(at: number): string {
  const left = at - Date.now()
  if (left <= 3 * 60_000) return 'in a few minutes'
  if (left < 60 * 60_000) return `in ${Math.round(left / 60_000)} minutes`
  const d = new Date(at)
  const time = clockHere(at)
  return d.toDateString() === new Date().toDateString() ? `at ${time}` : `tomorrow at ${time}`
}

function plainError(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': /, '').replace(/^Error: /, '')
}

/**
 * The keys on the account's other devices. They sync with the sign-in: the vault's key is kept by
 * the server, so no device asks for a passphrase (shared/ai/keysync.ts). A passphrase is asked for
 * only for an old vault no device has handed over yet, and the field for it stays out of the way.
 */
function KeySyncRow({ sync }: { sync: AiKeySync }) {
  const now = useNow(30_000)
  const [available, setAvailable] = useState(false)
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [withPass, setWithPass] = useState(false)
  // Opening Settings asks main for the AI state, which also looks for keys from another device.
  useEffect(() => {
    void bridge.accountsAvailable().then(setAvailable)
    void bridge.ai.get()
  }, [])
  useEffect(() => setError(null), [sync.phase])

  const unlock = async () => {
    setBusy(true)
    setError(null)
    try {
      await bridge.ai.syncUnlock(pass)
      setPass('')
    } catch (e) {
      setError(plainError(e))
    } finally {
      setBusy(false)
    }
  }

  if (!available) return null
  const ago = sync.at ? Math.round((now - sync.at) / 60_000) : null
  return (
    <Row title="Key sync" desc="The same keys on your other computers and your phone, through your account." setting="Key sync, AI keys between devices, passphrase">
      {sync.phase === 'off' && <p className="field-help">Sign in under Account and data, and these keys reach your other computers and your phone.</p>}
      {(sync.phase === 'checking' || sync.phase === 'none') && <p className="field-help">Checking key sync</p>}
      {sync.phase === 'on' && (
        <p className="field-help">
          Keys sync with your other computers and your phone through your account.{ago === null ? '' : ago < 1 ? ' Synced just now.' : ` Synced ${ago} min ago.`}
        </p>
      )}
      {sync.phase === 'locked' && (
        <>
          <p className="field-help">Your keys come over as soon as a device that has them opens Mayorly. Nothing to type.</p>
          {!withPass ? (
            <button className="btn ghost" onClick={() => setWithPass(true)}>Use my old sync passphrase instead</button>
          ) : (
            <div className="ai-add">
              <input type="password" placeholder="Old sync passphrase" value={pass} autoComplete="current-password" spellCheck={false} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pass && void unlock()} disabled={busy} />
              <button className="btn primary" onClick={() => void unlock()} disabled={busy || !pass}>{busy ? 'Unlocking' : 'Unlock'}</button>
            </div>
          )}
        </>
      )}
      {(error ?? sync.message) && <span className="field-error">{error ?? sync.message}</span>}
    </Row>
  )
}

function EyesRow({ eyes, set, hotkeys }: { eyes: EyeSettings; set: (e: EyeSettings) => void; hotkeys: Settings['hotkeys'] }) {
  const key = useHotkeyCapture('eyes')
  const [says, setSays] = useState('')
  useEffect(() => {
    if (!eyes.on) return setSays('')
    const ask = () => void bridge.eyes?.says().then(setSays)
    ask()
    const id = setInterval(ask, 2000)
    return () => clearInterval(id)
  }, [eyes])
  // Kept for the next time the break is turned on, but nothing comes of it while that is off.
  const { tell } = eyes
  const force = eyes.on && eyes.force
  const films = IS_LINUX ? 'Players that support MPRIS pause during the break, including music.' : `The video you are watching waits for it to be over, whatever plays it${IS_MAC ? '; music goes on' : '; so does music in a browser'}.`
  const how = force
    ? "The timer runs on. Force mode waits for nothing: not for typing, a call, a game or slides. Its 20 minutes run as long as this computer is on and unlocked, whatever you do. To stop it for a while, turn it off here."
    : IS_LINUX && !LINUX.fullscreen ? 'A break waits while you type. Linux cannot detect calls or full screen apps. Turn on gaming mode to hold breaks.'
    : `Any rest fills it in 20 seconds. The timer runs on. A break waits until you stop typing, and never comes in a call, a game or a full screen film.${IS_MAC ? ' Showing slides from a browser on a second screen? Turn on gaming mode first.' : ''}`
  return (
    <Row
      title="Eye break"
      desc={tell
        ? `The 20-20-20 rule: after 20 minutes at the screen, look at something 20 feet away for 20 seconds. The tomato says when, with a chime, and hops until your hands rest, a minute at most, so there is time to pause a game. Then it counts the 20 seconds and chimes again. Nothing goes black, and in a call there is no chime. The eye over it is how rested yours are. ${films}`
        : `The 20-20-20 rule: every 20 minutes the screen goes black for 20 seconds, so your eyes can rest on something 20 feet away. The eye over the tomato is how rested they are: its bar runs out over the 20 minutes. ${how} Esc or Skip ends one, unless you choose No skipping. ${films}`}
      setting="eye break, ibreak, only tell me, notification, gentle, normal mode, pause my game, do not block, hotkey, shortcut, eyes, eye over the tomato, stat, meter, bar, ring, 20-20-20, twenty, black screen, blackout, look away, eye strain, rest my eyes, force mode, mute, sound off, no matter what, no skipping, Esc, way out, youtube, video, film, movie, stream, netflix, twitch, pause, resume, play"
    >
      <div className="checks">
        <div className="switch-rule-head">
          <Check scope="eyes.on" knob={null} label="Rest my eyes for 20 seconds every 20 minutes" value={eyes.on} onChange={(on) => set({ ...eyes, on })} tip={hotkeys.eyes ? tip('hotkey:eyes') : undefined} />
          <button
            type="button"
            {...key.box}
            className={`${key.box.className} hotkey-box-rule`}
            aria-label={`The key that turns the eye break on and off: ${key.value ? hotkeyLabel(key.value) : 'none'}. Click and press the new keys`}
            title="Turns the eye break on and off from any app. Click, then press the keys"
          />
        </div>
        {key.note && <div className="switch-rule-key-note">{key.note}</div>}
        {!tell && <Check scope="eyes.force" label="Force mode: whatever you are doing, and with the sound off" value={force} onChange={(force) => set({ ...eyes, force, on: eyes.on || force })} />}
        <Check scope="eyes.video" label={IS_LINUX ? 'Pause video and music in supported players' : 'Pause the video you are watching'} value={eyes.video} onChange={(video) => set({ ...eyes, video })} />
      </div>
      {says && <p className="field-help">{says}</p>}
      <div className="rules chore-how eye-how">
        <Seg scope="eyes.tell" label="When it is time" value={tell ? 'tell' : 'black'} options={[{ id: 'tell', label: 'The tomato tells me' }, { id: 'black', label: 'The screen goes black' }]} onChange={(v) => set({ ...eyes, tell: v === 'tell' })} />
        {(tell || !force) && <Seg scope="eyes.when" label="When it counts" value={eyes.when} options={[{ id: 'focus', label: 'In focus' }, { id: 'always', label: 'Any time' }]} onChange={(when) => set({ ...eyes, when })} />}
        {!tell && <Seg scope="eyes.everyScreen" label="Screens" value={eyes.everyScreen ? 'every' : 'one'} options={[{ id: 'every', label: 'Every screen' }, { id: 'one', label: "The tomato's" }]} onChange={(v) => set({ ...eyes, everyScreen: v === 'every' })} />}
        {!tell && <Seg scope="eyes.skipped" label="A skipped break counts" value={eyes.skipped} options={[{ id: 'full', label: 'In full' }, { id: 'part', label: 'In part' }, { id: 'never', label: 'No skipping' }]} onChange={(skipped) => set({ ...eyes, skipped })} />}
        <div className="field">
          <span className="field-label caps">See it</span>
          <div className="btn-row"><button type="button" className="btn" onClick={() => bridge.eyes?.now()}><Play size={14} /> Try</button></div>
        </div>
      </div>
    </Row>
  )
}

/** Whether rests ask, and how one is picked. The list itself, and how often each comes up, is the Chores tab's. */
function Lead({ label, value, now, knob, onChange }: { label: string; value: number | null; now: string; knob: string; onChange: (min: number | null) => void }) {
  return (
    <div className="field">
      <span className="field-label caps">{label}<Marks knob={knob} what={label} /></span>
      <select aria-label={label} value={value ?? 'never'} onChange={(e) => onChange(e.target.value === 'never' ? null : Number(e.target.value))}>
        {leadsWith(value).map((min) => <option key={min} value={min}>{leadWord(min, now)}</option>)}
        <option value="never">Never</option>
      </select>
    </div>
  )
}

function RemindersRow({ s, set }: { s: MayorlyState; set: (r: ReminderSettings) => void }) {
  const r = s.settings.reminders
  const mornings = [...new Set([...Array.from({ length: 15 }, (_, i) => (5 + i / 2) * 60), ...(r.morningMin === null ? [] : [r.morningMin])])].sort((a, b) => a - b)
  return (
    <Row
      title="Reminders"
      desc={'What rings on this computer. Say it as you add a task: "remind me to call the plumber at 5pm". A card comes up beside the tomato with Start, Done and later.'}
      setting="reminders, remind me, notification, notify, alert, ring, alarm for a task, before an event, due, snooze, later, morning, daily summary"
    >
      <div className="checks">
        <Check scope="reminders" knob="reminders.on" label="Ring for reminders, events and what is due" value={r.on} onChange={(on) => set({ ...r, on })} />
      </div>
      {r.on && (
        <>
          <div className="lead-fields">
            <Lead label="An event begins" knob="reminders.eventMin" now="As it begins" value={r.eventMin} onChange={(eventMin) => set({ ...r, eventMin })} />
            <Lead label="A task is due at a time" knob="reminders.dueMin" now="When it is due" value={r.dueMin} onChange={(dueMin) => set({ ...r, dueMin })} />
            <div className="field">
              <span className="field-label caps">What the day holds<Marks knob="reminders.morningMin" what="What the day holds" /></span>
              <select aria-label="What the day holds" value={r.morningMin ?? 'never'} onChange={(e) => set({ ...r, morningMin: e.target.value === 'never' ? null : Number(e.target.value) })}>
                {mornings.map((m) => <option key={m} value={m}>Once, at {dayTime(m, true)}</option>)}
                <option value="never">Never</option>
              </select>
            </div>
            <div className="field">
              <span className="field-label caps">Ring again until I answer<Marks knob="reminders.again" what="Ring again until I answer" /></span>
              <select aria-label="Ring again until I answer" value={r.again ?? 'never'} onChange={(e) => set({ ...r, again: e.target.value === 'never' ? null : Number(e.target.value) })}>
                <option value="never">No</option>
                {againsWith(r.again).map((min) => <option key={min} value={min}>After {min} minutes</option>)}
              </select>
            </div>
          </div>
          <div className="checks">
            <Check knob="reminders.outside" label="Events of your outside calendars too" value={r.outside} onChange={(outside) => set({ ...r, outside })} />
            <Check knob="reminders.plan" label="As a session the calendar planned begins" value={r.plan} onChange={(plan) => set({ ...r, plan })} />
          </div>
          <p className="field-help">In a game, in Immersive and with the tomato hidden it is a line and a sound, and the card waits. A task's reminder that rings again does so three times at most, and one answer on any device ends it. What rang while this computer slept shows as missed when you are back.</p>
        </>
      )}
    </Row>
  )
}

function ChoresRow({ s, set }: { s: MayorlyState; set: (chores: ChoreSettings) => void }) {
  const c = s.settings.chores
  const n = choresNow(s, Date.now()).length
  return (
    <Row
      title="Chores"
      desc="Small things around the house. When a rest starts, Mayorly asks for one of them beside the pet: do it and press Done, take another, or leave it. No coins."
      setting="chores, chore list, housework, rest, prompt, cleaning, dishes, laundry, routine, habit, every day, weekly, repeat, next chore, one after another, keep asking, overdue, missed, add up, accumulate, chore debt"
    >
      <div className="checks">
        <Check scope="chores" knob="chores.on" label="Ask for a chore when a rest starts" value={c.on} onChange={(on) => set({ ...c, on })} />
        <Check knob="chores.keep" label="Once it is done, ask for the next, until the rest is over" value={c.keep} onChange={(keep) => set({ ...c, keep })} />
      </div>
      <div className="rules chore-how">
        <Seg knob="chores.pick" label="Which one" value={c.pick} options={[{ id: 'order', label: 'In turn' }, { id: 'random', label: 'Random' }, { id: 'choose', label: 'I pick' }]} onChange={(pick) => set({ ...c, pick })} />
      </div>
      <p className="field-help">{n === 0 ? 'Nothing is on the list now, so rests ask for nothing.' : `${n} on the list now.`} One you add while a rest is on is asked for in that rest. What is on the list, how often each comes up and whether missed ones add up is on the Chores tab. The list is the same on all your devices.</p>
      <button type="button" className="btn" onClick={() => requestDeckTab('Chores')}><Broom size={14} /> Open the chores</button>
    </Row>
  )
}

/**
 * The clerk's standing instructions. Most are learned: move an entry the clerk
 * filed, and the correction is written here as a rule, with the ledger it chose
 * and the one you chose. Edit the wording, add your own, remove what no longer holds.
 */
function HouseRulesRow({ s }: { s: MayorlyState }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    if (!draft.trim()) return
    dispatch({ type: 'rule/add', text: draft })
    setDraft('')
  }
  return (
    <Row
      title="House rules"
      desc="What the clerk reads before every filing, ahead of what each ledger says belongs in it. When you move an entry the clerk filed, the correction is written here on its own."
      setting="house rules, rules, corrections, correct the clerk, mistakes, learned"
    >
      {s.houseRules.length === 0 ? (
        <p className="field-help">No rules yet. Correct the clerk once, or write one below.</p>
      ) : (
        <div className="rules-list">
          {s.houseRules.map((r) => <HouseRuleRow key={r.id} id={r.id} text={r.text} learned={!!r.learnedFrom} />)}
        </div>
      )}
      <div className="ai-add">
        <input
          value={draft}
          placeholder="Anything about the garden goes to Home."
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => isEnter(e) && add()}
        />
        <button className="btn" onClick={add} disabled={!draft.trim()}><Plus size={14} /> Add rule</button>
      </div>
    </Row>
  )
}

function HouseRuleRow({ id, text, learned }: { id: string; text: string; learned: boolean }) {
  const [v, setV] = useState(text)
  useEffect(() => setV(text), [text])
  const keep = () => void (v.trim() && v !== text && dispatch({ type: 'rule/update', id, text: v }))
  useLeave(keep)
  return (
    <div className="rule-row">
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => isEnter(e) && (e.target as HTMLInputElement).blur()}
        aria-label="House rule"
      />
      {learned && <span className="ai-status caps" title="Learned from a correction">learned</span>}
      <button className="icon-btn" aria-label="Remove rule" title="Remove" onClick={() => dispatch({ type: 'rule/delete', id })}><Trash size={14} /></button>
    </div>
  )
}

/** A Mac beside a password box, where macOS holds back every shortcut made of Option and a letter: when the same with Control added answers, and whether that is so now. */
function KeyGuardRow({ s, set }: { s: MayorlyState; set: (patch: Partial<Settings>) => void }) {
  const st = s.settings
  const [is, setIs] = useState<KeyGuardStatus | null>(null)
  useEffect(() => {
    void bridge.keyGuard?.get().then(setIs).catch(() => {})
    return bridge.keyGuard?.onStatus(setIs)
  }, [])
  const all = [st.hotkeys.switch, ...Object.values(st.hotkeys)]
  const held = all.find((a) => twinOf(a))
  // Every one of yours has Control or Cmd in it already.
  if (!held) return null
  const running = is?.running ?? []
  /** One to name, whose twin really answers. */
  const one = answering(all, [...all, ...s.recipes.flatMap((r) => (r.enabled && r.when.kind === 'key' ? [r.when.key] : []))], running)
  const twin = one && hotkeyLabel(twinOf(one)!)
  const others = running.flatMap((id) => CONTROL_OPTION_APPS[id]?.name ?? [])
  const says = {
    guarded: `${twin} works while ${hotkeyLabel(one ?? held)} does not, and for half a minute after. The rest of the time that is another app's key.`,
    always: `${twin} works at any time, and no other app hears it.`,
    never: `${hotkeyLabel(held)} does nothing until that is over.`,
  }[st.controlToo]
  return (
    <Row
      scope="controlToo"
      title="Beside a password box"
      desc={`While any app guards what is typed, for a password box even in a browser without a window, or by Terminal's Secure Keyboard Entry, macOS keeps shortcuts made of Option and a letter from every other app: ${hotkeyLabel(held)} does nothing. With Control added they get through.`}
      setting="shortcuts do nothing, not working, dead keys, password, secure input, control, option"
    >
      <Seg knob="controlToo" label="They answer with Control added" value={st.controlToo} options={[{ id: 'guarded', label: 'Only then' }, { id: 'always', label: 'Always' }, { id: 'never', label: 'Never' }]} onChange={(controlToo) => set({ controlToo })} />
      <p className="field-help">{one || st.controlToo === 'never' ? says : `${others.join(' and ') || 'Something else'} uses Control and Option with these keys itself, so none is added while it runs.`}</p>
      {is?.on !== undefined && is?.on !== null && <p className="field-help">{is.on ? 'macOS is holding them back right now.' : 'Nothing is held back right now.'}</p>}
      {one && st.controlToo !== 'never' && others.length > 0 && <p className="field-help">{others.join(' and ')} {others.length > 1 ? 'use' : 'uses'} Control and Option too: keys of {others.length > 1 ? 'theirs' : 'its own'} stay with {others.length > 1 ? 'them' : 'it'}.</p>}
    </Row>
  )
}

/** A global hotkey in the Hotkeys area: its name, its box, and the way back to its default. */
function DesktopShortcuts() {
  const [copied, setCopied] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  return (
    <Row title="Shortcuts on Wayland" setting="keyboard, wayland, copy, command"
      desc="This desktop does not let Mayorly hear keys from every app. In your desktop’s keyboard settings, add a custom shortcut and paste its command. For an AppImage, replace mayorly with its full path if it is outside your PATH.">
      {GLOBAL_ACTIONS.map(([action, label]) => {
        const command = `mayorly --do=${action}`
        const copy = () => void navigator.clipboard.writeText(command).then(() => {
          setCopied(action)
          setFailed(false)
        }, () => setFailed(true))
        return (
          <div className="field" key={action}>
            <span>{label}</span>
            <div className="btn-row">
              <code>{command}</code>
              <button type="button" className="btn small" aria-label={`Copy ${command}`} onClick={copy}>{copied === action ? 'Copied' : 'Copy'}</button>
            </div>
          </div>
        )
      })}
      {failed && <span role="status">Select the command and press Ctrl+C to copy it.</span>}
    </Row>
  )
}

function HotkeyField({ action, label, onCommit }: {
  action: HotkeyAction
  label: string
  onCommit: (v: string) => void
}) {
  const key = useHotkeyCapture(action)
  const def = DEFAULT_HOTKEYS[action]
  return (
    <div className="field">
      <span className="field-label caps">{label}</span>
      <button type="button" {...key.box} aria-label={`${label}: ${key.value ? hotkeyLabel(key.value) : 'no key'}. Click and press the new keys`} />
      {key.note ??
        (key.value !== def ? (
          <button type="button" className="hotkey-reset" onClick={() => onCommit(def)}>{def ? `Back to ${hotkeyLabel(def)}` : 'Remove the key'}</button>
        ) : null)}
    </div>
  )
}

/** The plan as a calendar Google subscribes to: one secret address per account, from the server. */
function PlanFeed() {
  const account = useAccount()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!account) {
      setUrl(null)
      return
    }
    void bridge.calendar.feed('get').then(setUrl).catch(() => {})
  }, [account])
  const run = async (op: 'create' | 'rotate' | 'drop') => {
    setBusy(true)
    setError(null)
    try {
      setUrl(await bridge.calendar.feed(op))
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error: /, '') : String(e))
    } finally {
      setBusy(false)
    }
  }
  const copy = () => {
    if (!url) return
    void navigator.clipboard.writeText(url).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  if (!account) return null
  return (
    <Row
      title="Your plan in Google Calendar"
      desc="A calendar address Google can subscribe to: the planned blocks, the events made here, and each task on the moment it is due."
      setting="feed, subscribe, google calendar, ical, share the plan"
    >
      <p className="field-help">In Google Calendar, Other calendars, plus, From URL. Google reads it on its own clock, often hours apart; the plan here is always current. Within a minute, and both ways, it goes with a sign-in: Outside calendars, above. One of the two is enough, or you see it twice. Reminders go along for a calendar app that rings those of an address, as Apple's does when you allow it; Google's leaves them out. Anyone with the address can read your plan, so keep it to yourself or make a new one.</p>
      {url ? (
        <>
          <div className="form-row">
            <label className="field grow"><span className="field-label caps">Address</span><input value={url} readOnly onFocus={(e) => e.currentTarget.select()} spellCheck={false} /></label>
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy address'}</button>
            <button type="button" className="btn ghost" disabled={busy} title="The old address stops working at once" onClick={() => void run('rotate')}>New address</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void run('drop')}>Stop sharing</button>
          </div>
        </>
      ) : (
        <div className="form-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => void run('create')}>{busy ? 'Making' : 'Make an address'}</button>
        </div>
      )}
      {error && <span className="field-help field-error">{error}</span>}
    </Row>
  )
}

/** Outside calendars read as busy time: Google's by signing in, any other by its secret iCal address. */
function OutsideCalendars({ s, own }: { s: MayorlyState; own: DatesView }) {
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const [titles, setTitles] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [other, setOther] = useState(false)
  const [accounts, setAccounts] = useState<GoogleAccount[]>([])
  const [waits, setWaits] = useState(false)
  useEffect(() => {
    void bridge.calendar.google().then(setAccounts).catch(() => {})
    return bridge.calendar.onGoogle(setAccounts)
  }, [])
  const feeds = s.calendar.feeds
  const run = async (what: () => Promise<{ ok: boolean; message: string }>, wait: (on: boolean) => void) => {
    wait(true)
    setMsg(null)
    try {
      const r = await what()
      setMsg(r.message)
      return r.ok
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      wait(false)
    }
  }
  const add = async () => {
    if (!(await run(() => bridge.calendar.addSource(url, label, titles), setBusy))) return
    setUrl('')
    setLabel('')
  }
  const connect = () => void run(() => bridge.calendar.connectGoogle(), setWaits)
  const fmt = (t: number) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() }).format(t)
  const google = new Set(accounts.flatMap((a) => a.cals.flatMap((c) => c.feedId ?? [])))
  // Those this Mac reads itself have a row of their own below, with their ticks.
  const mine = new Set(own.cals.flatMap((c) => (c.on && !c.twice ? c.feedId ?? [] : [])))
  const stand = (f: (typeof feeds)[number]) => {
    const n = s.calendar.external.filter((x) => x.feedId === f.id).length
    return f.error ? f.error : f.lastFetchedAt ? `${n} ${n === 1 ? 'event' : 'events'}, read ${fmt(f.lastFetchedAt)}` : 'not read yet'
  }
  const keepTitles = (f: (typeof feeds)[number]) => (
    <label className="check" title="Keep the event titles in your account, or only Busy">
      <input type="checkbox" checked={f.titles} onChange={(e) => dispatch({ type: 'calendar/feed-update', id: f.id, patch: { titles: e.target.checked } })} />
      <span className="check-box" aria-hidden />
      <span>Titles</span>
    </label>
  )
  return (
    <Row
      title="Outside calendars"
      desc="Your Google calendars, read as busy time so the planner routes around it. Mayorly changes nothing on them. Your plan can have a calendar of its own there."
      setting="google calendar, sign in with google, connect calendar, ical, ics, busy, outside calendar, secret address, put my plan into google calendar, two way sync, both ways"
    >
      {accounts.map((a) => (
        <div key={a.id} className="gcal">
          <div className="gcal-head">
            <GoogleLogo size={16} weight="bold" aria-hidden />
            <span className="source-label">{a.email || 'Google account'}</span>
            <button type="button" className="btn ghost" onClick={() => void bridge.calendar.refreshSources()}>Refresh</button>
            <button type="button" className="btn ghost" title="Its calendars go from Mayorly, and Google forgets that you let it in" onClick={() => void bridge.calendar.dropGoogle(a.id)}>Disconnect</button>
          </div>
          {a.error && (
            <div className="gcal-error">
              <span className="field-help field-error">{a.error.says}</span>
              {a.error.again && <button type="button" className="btn" disabled={waits} onClick={connect}>Sign in again</button>}
              {a.error.fix && <button type="button" className="btn" onClick={() => bridge.answers?.open(a.error!.fix!)}>Open Google's page</button>}
            </div>
          )}
          {a.cals.map((c) => {
            const f = feeds.find((x) => x.id === c.feedId)
            return (
              <div key={c.id} className="gcal-cal">
                <label className="check grow">
                  <input type="checkbox" checked={!!f} disabled={!f && feeds.length >= FEEDS_CAP} onChange={(e) => void bridge.calendar.pickGoogle(a.id, c.id, e.target.checked)} />
                  <span className="check-box" aria-hidden />
                  <span>{c.primary ? 'Your calendar' : c.name}</span>
                </label>
                {f && <span className="field-help">{stand(f)}</span>}
                {f && keepTitles(f)}
              </div>
            )
          })}
          <GooglePlan account={a} other={accounts.find((x) => x !== a && x.plan?.on)?.email ?? null} />
        </div>
      ))}
      {feeds.filter((f) => !google.has(f.id) && !mine.has(f.id)).map((f) => (
        <div key={f.id} className="source-row">
          <span className="source-label">{f.label}</span>
          <span className="field-help">{f.own ? `${stand(f)}, ${readOn(f)}` : stand(f)}</span>
          {keepTitles(f)}
          {!f.own && <button type="button" className="btn ghost" onClick={() => void bridge.calendar.refreshSources()}>Refresh</button>}
          <button type="button" className="btn ghost" onClick={() => void bridge.calendar.removeSource(f.id)}>Remove</button>
        </div>
      ))}
      <div className="form-actions">
        <button type="button" className={`btn ${accounts.length ? '' : 'primary'}`} disabled={waits} onClick={connect}>
          <GoogleLogo size={16} weight="bold" aria-hidden />
          {waits ? 'Waiting for the browser' : accounts.length ? 'Add another Google account' : 'Connect Google Calendar'}
        </button>
        {!other && <button type="button" className="btn ghost" onClick={() => setOther(true)}>Another calendar, by its address</button>}
        {msg && <span className="field-help">{msg}</span>}
      </div>
      {other && (
        <>
          <p className="field-help">For any calendar with an address in iCal format, such as the secret one of Outlook or iCloud. The address stays on this machine.</p>
          <div className="form-row source-add">
            <label className="field grow"><span className="field-label caps">Address</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://.../basic.ics" spellCheck={false} /></label>
            <label className="field"><span className="field-label caps">Name</span><input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Outside" maxLength={60} /></label>
          </div>
          <div className="form-actions">
            <label className="check"><input type="checkbox" checked={titles} onChange={(e) => setTitles(e.target.checked)} /><span className="check-box" aria-hidden /><span>Keep titles</span></label>
            <button type="button" className="btn" disabled={busy || !url.trim()} onClick={() => void add()}>{busy ? 'Reading' : 'Add calendar'}</button>
          </div>
        </>
      )}
    </Row>
  )
}

function TextSize({ knob, label, value, onChange }: { knob: string; label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="scoped-field">
    <Slider label={label} min={TEXT_MIN} max={TEXT_MAX} step={0.05} value={value} says={percent} onChange={onChange} />
    <span className="marks"><KeyMark knob={knob} /></span>
    </div>
  )
}

function Num({ label, help, value, min, max, step = 1, scope, onChange }: { label: string; help: string; value: number; min: number; max: number; step?: number; scope: ScopedKey; onChange: (n: number) => void }) {
  // What was typed since the box was entered. Left with nothing typed, it keeps nothing: the value may be another
  // device's change of a moment ago.
  const [typed, setTyped] = useState<string | null>(null)
  const commit = () => {
    setTyped(null)
    if (typed === null) return
    const n = Math.min(max, Math.max(min, Math.round(Number(typed) / step) * step || min))
    if (n !== value) onChange(n)
  }
  useLeave(commit)
  return (
    <div className="scoped-field">
      <label className="field">
        <span className="field-label caps">{label}</span>
        <input
          className="mono num"
          type="number"
          min={min}
          max={max}
          step={step}
          value={typed ?? String(value)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <span className="field-help">{help}</span>
      </label>
      <span className="marks"><KeyMark knob={scope} /><ScopeMark k={scope} what={label} /></span>
    </div>
  )
}

/** "A", "A and B", "A, B and C". */
const listed = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
const birthdaysWord = (n: number) => `${n} birthday${n === 1 ? '' : 's'}`

/**
 * Birthdays from Contacts (MAYOR-58): on a Mac, whether it reads its own and what macOS said; on any
 * computer, how many the calendar has and which devices they came from.
 */
function BirthdayRow({ s }: { s: MayorlyState }) {
  const link = bridge.birthdays
  const [st, setSt] = useState<BirthdayStatus | null>(null)
  const on = s.settings.birthdays
  useEffect(() => {
    let live = true
    void link?.get().then((x) => { if (live) setSt(x) })
    return () => { live = false }
  }, [link, on, s.birthdays])
  const all = birthdayCount(s.birthdays)
  const reads = !!st?.reads
  const from = [...new Set(all.from.map((f) => f.from ?? 'another device'))]
  const allow = () => void link?.ask().then(setSt)
  return (
    <Row
      scope={reads ? 'birthdays' : undefined}
      title="Birthdays"
      desc="Birthdays saved in Contacts on your Mac or iPhone show on the calendar every year. Only each card's name and birthday are read; the year of birth stays out."
      setting="birthdays, contacts, birthday calendar, address book, anniversaries"
    >
      {reads && <Check knob="birthdays" label="Read this Mac's Contacts" value={on} onChange={(v) => dispatch({ type: 'settings/update', patch: { birthdays: v } })} />}
      {reads && on && st && (
        <div className="switch-rule-link" role="status">
          {st.error ? (
            <span>Contacts could not be read: {st.error}</span>
          ) : st.access === 'authorized' || st.access === 'limited' ? (
            <><CheckMark size={14} weight="bold" aria-hidden /> {st.found === null ? "This Mac's Contacts are allowed" : `${birthdaysWord(st.found)} in this Mac's Contacts, read ${heardWhen(st.readAt ?? Date.now())}`}</>
          ) : st.access === 'denied' ? (
            <>
              <span>Contacts are off for Mayorly. Turn Mayorly on in System Settings, Privacy & Security, Contacts.</span>
              {link && <button type="button" className="btn" onClick={() => void link.openSettings()}>Open Contacts settings</button>}
            </>
          ) : st.access === 'restricted' ? (
            <span>Contacts are restricted on this Mac.</span>
          ) : (
            <>
              <span>{st.asked ? 'macOS has not been answered yet.' : 'Mayorly asks for Contacts the first time the calendar opens.'}</span>
              <button type="button" className="btn" onClick={allow}>Allow Contacts</button>
            </>
          )}
        </div>
      )}
      <p className="field-help">
        {all.people > 0
          ? `${birthdaysWord(all.people)} on the calendar, from ${listed(from)}.`
          : reads
            ? 'None on the calendar yet.'
            : 'Birthdays come from Contacts on a Mac or an iPhone signed in to this account, and show here once one has read them.'}
      </p>
    </Row>
  )
}
