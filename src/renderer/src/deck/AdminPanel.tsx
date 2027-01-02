import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowCounterClockwise, ArrowsClockwise, Crown, MagnifyingGlass, ShieldStar, UserPlus, X } from '@phosphor-icons/react'
import type { AdminCosts as AdminCostsData, AdminPeople, AdminPerson } from '../../../shared/admin'
import { dollars, looksLikeEmail } from '../../../shared/admin'
import { bridge } from '../bridge'
import { sfx } from '../lib/sound'
import { useNow } from '../store'
import { AdminCosts } from './AdminCosts'

/**
 * The admin page: everyone with an account, split into the members, who are given Premium
 * without a limit, and everyone else. An admin adds members by email (several at once, pasted with commas or
 * spaces), before or after they sign up, and removes them with an Undo. Admins come from the
 * server's ADMIN_EMAILS and are always members. Only an admin's session sees this; the server
 * checks every call again.
 */
export function AdminPanel({ open }: { open: boolean }) {
  const [people, setPeople] = useState<AdminPeople | null>(null)
  const [costs, setCosts] = useState<AdminCostsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [costsError, setCostsError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [costsLoading, setCostsLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [find, setFind] = useState('')
  const [notice, setNotice] = useState<{ text: string; undo?: string } | null>(null)
  const now = useNow(60_000)

  const loadPeople = async () => {
    setLoading(true)
    try {
      setPeople(await bridge.admin.people())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  const loadCosts = async () => {
    setCostsLoading(true)
    try {
      setCosts(await bridge.admin.costs())
      setCostsError(null)
    } catch (e) {
      setCostsError(e instanceof Error ? e.message : String(e))
    } finally {
      setCostsLoading(false)
    }
  }

  const load = () => Promise.all([loadPeople(), loadCosts()])

  // Asked when the area opens, never while it sits hidden behind another one.
  useEffect(() => {
    if (open) void load()
  }, [open])

  const typed = draft
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  const bad = typed.filter((e) => !looksLikeEmail(e))

  const add = async (emails: string[]) => {
    const list = emails.filter(looksLikeEmail)
    if (list.length === 0) return
    setBusy('add')
    try {
      for (const email of list) await bridge.admin.add(email)
      sfx.clear()
      setDraft('')
      setNotice({ text: list.length === 1 ? `${list[0]} has Premium now, without a limit` : `${list.length} people have Premium now, without a limit` })
      await load()
    } catch (e) {
      sfx.nope()
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (email: string) => {
    setBusy(email)
    try {
      await bridge.admin.remove(email)
      setNotice({ text: `${email} is not given Premium any more`, undo: email })
      await load()
    } catch (e) {
      sfx.nope()
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const q = find.trim().toLowerCase()
  const match = (p: AdminPerson) => !q || p.email.includes(q) || (p.name ?? '').toLowerCase().includes(q)
  const members = useMemo(() => people?.members.filter(match) ?? [], [people, q])
  const others = useMemo(() => people?.others.filter(match) ?? [], [people, q])

  const all = people ? [...people.members, ...people.others] : []
  const accounts = all.filter((p) => p.signedUp).length
  const waiting = people?.members.filter((p) => !p.signedUp).length ?? 0
  const trial = costs?.trial
  const week = all.filter((p) => p.joinedAt && Date.parse(p.joinedAt) > Date.now() - 7 * 86_400_000).length

  return (
    <div className="admin">
      <AdminCosts costs={costs} error={costsError} loading={costsLoading} onRefresh={() => void loadCosts()} now={now} />

      <h3 className="side-title admin-people-title">People</h3>
      <div className="admin-stats">
        <Stat label="Given Premium" value={people?.members.length} note={waiting ? `${waiting} not signed up yet` : 'members and admins, no limit'} accent />
        <Stat label="Everyone else" value={people?.others.length} note="Mayorly's own AI only with Premium" />
        <Stat label="Accounts" value={people ? accounts : undefined} note={`${week} new this week`} />
        <Stat
          label="Trials"
          value={trial && (trial.seats || trial.began ? `${trial.began} of ${trial.seats}` : 'Off')}
          note={trial?.began ? `${dollars(trial.micro)} spent, ${dollars(trial.mostMicro)} at most` : trial?.seats ? 'nobody has begun one' : 'nobody can begin one'}
        />
      </div>

      <div className="admin-add">
        <label className="field-label" htmlFor="admin-add">Give someone Premium</label>
        <div className="admin-add-row">
          <input
            id="admin-add"
            className="mono"
            type="email"
            placeholder="name@example.com, or several with commas"
            value={draft}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !bad.length && void add(typed)}
            disabled={busy === 'add'}
          />
          <button type="button" className="btn primary" onClick={() => void add(typed)} disabled={busy !== null || typed.length === 0 || bad.length > 0}>
            <UserPlus size={15} /> {typed.length > 1 ? `Add ${typed.length}` : 'Add'}
          </button>
        </div>
        <p className={bad.length ? 'field-error' : 'field-help'}>
          {bad.length ? `Not an email: ${bad.join(', ')}` : 'They need not have signed up yet. Whichever way they sign in, Google or Apple, the email decides.'}
        </p>
      </div>

      {notice && (
        <div className="admin-notice" role="status">
          <span>{notice.text}</span>
          {notice.undo && (
            <button type="button" className="btn ghost" onClick={() => void add([notice.undo!])} disabled={busy !== null}>
              <ArrowCounterClockwise size={14} /> Undo
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setNotice(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      {error && <p className="field-error">{error}</p>}

      <div className="admin-tools">
        <div className="admin-find">
          <MagnifyingGlass size={15} className="admin-find-icon" />
          <input type="search" placeholder="Find by email or name" value={find} spellCheck={false} onChange={(e) => setFind(e.target.value)} />
        </div>
        <button type="button" className="btn ghost" onClick={() => void load()} disabled={loading}>
          <ArrowsClockwise size={14} className={loading ? 'spin' : undefined} /> Refresh
        </button>
      </div>

      <div className="admin-lists">
        <PeopleList
          title="Given Premium"
          icon={<Crown size={16} />}
          count={members.length}
          empty={q ? 'Nobody of them matches.' : 'Nobody yet. Add an email above.'}
          people={members}
          action={(p) =>
            p.admin ? (
              <span className="admin-tag admin" title="Named in ADMIN_EMAILS on the server">
                <ShieldStar size={12} weight="fill" /> Admin
              </span>
            ) : (
              <button type="button" className="btn ghost admin-act" onClick={() => void remove(p.email)} disabled={busy !== null}>
                {busy === p.email ? 'Removing' : 'Remove'}
              </button>
            )
          }
          loading={!people}
        />
        <PeopleList
          title="Everyone else"
          count={others.length}
          empty={q ? 'Nobody else matches.' : 'Everyone is given Premium.'}
          people={others}
          action={(p) => (
            <button type="button" className="btn admin-act" onClick={() => void add([p.email])} disabled={busy !== null}>
              <Crown size={14} /> Give Premium
            </button>
          )}
          loading={!people}
        />
      </div>
      {people?.truncated && <p className="field-help">Showing the first 2000 people.</p>}
    </div>
  )
}

function Stat({ label, value, note, accent }: { label: string; value: number | string | undefined; note: string; accent?: boolean }) {
  return (
    <div className={`admin-stat ${accent ? 'accent' : ''}`}>
      <span className="caps admin-stat-label">{label}</span>
      <span className="admin-stat-value num">{value ?? '–'}</span>
      <span className="admin-stat-note">{note}</span>
    </div>
  )
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : null)

function PeopleList({
  title,
  icon,
  count,
  empty,
  people,
  action,
  loading,
}: {
  title: string
  icon?: ReactNode
  count: number
  empty: string
  people: AdminPerson[]
  action: (p: AdminPerson) => ReactNode
  loading: boolean
}) {
  return (
    <section className="admin-list">
      <h3 className="admin-list-title">
        {icon}
        <span className="caps">{title}</span>
        <span className="admin-count num">{loading ? '' : count}</span>
      </h3>
      {loading ? (
        <p className="field-help">Loading</p>
      ) : people.length === 0 ? (
        <p className="field-help">{empty}</p>
      ) : (
        <ul className="admin-people">
          {people.map((p, i) => (
            <li key={p.email} className="admin-person" style={{ '--i': Math.min(i, 12) } as CSSProperties}>
              <span className="admin-avatar" aria-hidden>
                {(p.name ?? p.email).trim().charAt(0).toUpperCase()}
              </span>
              <span className="admin-who">
                <span className="admin-email mono">{p.email}</span>
                <span className="admin-meta">
                  {[
                    p.name,
                    p.signedUp ? `joined ${day(p.joinedAt)}` : 'not signed up yet',
                    p.addedAt ? `added ${day(p.addedAt)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              {action(p)}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
