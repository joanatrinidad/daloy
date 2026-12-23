import { useState } from 'react'
import { dueState, formatDue } from './dates'

// "daloy" written in Baybayin (da · lo · y + virama), shown as plain text
export function BaybayinMark({ size = 20 }) {
  return (
    <span className="baybayin" style={{ fontSize: size }} aria-hidden="true">
      ᜇᜎᜓᜌ᜔
    </span>
  )
}

// Muted tints for avatars and labels; text on them is always dark
const PASTELS = ['#cfe3ea', '#d8dff0', '#d5e8df', '#e6dcea', '#efe0d2', '#dfe8d3', '#ece4c9', '#e4dde4']

export function SunIcon({ size = 15 }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function MoonIcon({ size = 15 }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path
        d="M13.5 9.6A5.8 5.8 0 1 1 6.4 2.5a4.6 4.6 0 0 0 7.1 7.1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function SearchIcon({ size = 15 }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function PeopleIcon({ size = 16 }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      <circle cx="7.5" cy="7" r="2.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M2.5 16c.5-2.8 2.5-4.3 5-4.3s4.5 1.5 5 4.3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M13 4.6a2.6 2.6 0 0 1 0 5M14.6 11.9c1.6.5 2.6 1.8 2.9 4.1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function hash(str) {
  let h = 0
  for (const ch of str) h = (h * 31 + ch.codePointAt(0)) | 0
  return Math.abs(h)
}

const pastelFor = (str) => PASTELS[hash(str) % PASTELS.length]

// "Joana Trinidad" -> "JT"; for an email, the part before the @:
// "joana.trinidad@mail.com" -> "JT", "mika@mail.com" -> "M"
const initials = (name) =>
  name
    .trim()
    .split('@')[0]
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

// A note to show after a project member's name, or ''
export const memberNote = (m) => (m.role === 'owner' ? 'may-ari' : m.status === 'pending' ? 'hindi pa sumasali' : '')

// The part of an email before the @: "joanatrinidad2001@gmail.com" -> "joanatrinidad2001"
const emailUser = (email) => email.split('@')[0]

// What to call a project member: their name, or the start of their email
// when they have none
export const personName = (member) => member.name || emailUser(member.email)

// What to call whoever a card is assigned to (an email), or '' for nobody.
// members: the project's members. Someone no longer in the project is shown
// by the start of their email.
export function nameFor(members, email) {
  if (!email) return ''
  const member = members.find((m) => m.email === email)
  return member ? personName(member) : emailUser(email)
}

// personName, plus the email when someone else in the list has the same
// name, so the two can be told apart
export function personLabel(member, members) {
  const name = personName(member)
  const shared = members.some((m) => m !== member && personName(m) === name)
  return shared ? `${name} (${member.email})` : name
}

// The profile photo URL of whoever a card is assigned to (an email), or ''
export function photoFor(members, email) {
  if (!email) return ''
  return members.find((m) => m.email === email)?.photo || ''
}

// A round picture of someone: their photo if they have one, else their
// initials on a colour picked from their name. A photo that can't be loaded
// shows the initials instead. tip is its tooltip (the name by default);
// null leaves it to whatever the avatar sits in.
export function Avatar({ name, photo = '', size = 24, active = false, tip = name }) {
  const [failed, setFailed] = useState(null)
  if (!name) {
    return (
      <span className="avatar empty" style={{ width: size, height: size }} title="Walang nakatalaga" aria-label="Walang nakatalaga">
        <svg viewBox="0 0 16 16" width={size * 0.6} height={size * 0.6} aria-hidden="true">
          <circle cx="8" cy="5.5" r="3" fill="currentColor" />
          <path d="M2.5 14c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5z" fill="currentColor" />
        </svg>
      </span>
    )
  }
  if (photo && failed !== photo) {
    return (
      <span className={`avatar has-photo${active ? ' active' : ''}`} style={{ width: size, height: size }} title={tip ?? undefined}>
        <img src={photo} alt="" width={size} height={size} onError={() => setFailed(photo)} />
      </span>
    )
  }
  return (
    <span
      className={`avatar${active ? ' active' : ''}`}
      style={{ width: size, height: size, background: pastelFor(name), fontSize: size * 0.42 }}
      title={tip ?? undefined}
    >
      {initials(name)}
    </span>
  )
}

const TYPE_META = {
  task: { label: 'Gawain', color: '#5470d6' },
  story: { label: 'Kuwento', color: '#2f9e7a' },
  bug: { label: 'Bug', color: '#d0556f' },
}

// Filipino names for the board's columns. The server and the data keep the
// English titles from constants.js; these are only what the screen shows.
const STATUS_LABELS = { todo: 'Gagawin', doing: 'Ginagawa', review: 'Sinusuri', done: 'Tapos na' }

export const statusLabel = (id) => STATUS_LABELS[id] ?? id

export const typeLabel = (t) => TYPE_META[t]?.label ?? t

export function TypeIcon({ type, size = 16 }) {
  const meta = TYPE_META[type] ?? TYPE_META.task
  return (
    <svg className="type-icon" viewBox="0 0 16 16" width={size} height={size} role="img" aria-label={meta.label}>
      <title>{meta.label}</title>
      <rect width="16" height="16" rx="4.5" fill={meta.color} />
      {type === 'story' && <path d="M5.5 4h5v8L8 10.2 5.5 12z" fill="#fff" />}
      {type === 'bug' && <circle cx="8" cy="8" r="3" fill="#fff" />}
      {(type === 'task' || !TYPE_META[type]) && (
        <path d="M4.6 8.3l2.2 2.2 4.6-4.8" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  )
}

const PRIORITY_META = {
  highest: { label: 'Pinakamataas', color: '#e11d48', d: 'M4 9.5l4-3.5 4 3.5M4 6l4-3.5L12 6' },
  high: { label: 'Mataas', color: '#f43f5e', d: 'M4 10l4-4 4 4' },
  medium: { label: 'Katamtaman', color: '#c2620a', d: 'M3.5 6.5h9M3.5 9.5h9' },
  low: { label: 'Mababa', color: '#2563eb', d: 'M4 6l4 4 4-4' },
  lowest: { label: 'Pinakamababa', color: '#3b82f6', d: 'M4 6.5l4 3.5 4-3.5M4 10l4 3.5 4-3.5' },
}

export const priorityLabel = (p) => PRIORITY_META[p]?.label ?? p

export function PriorityIcon({ priority, size = 16 }) {
  const meta = PRIORITY_META[priority] ?? PRIORITY_META.medium
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} role="img" aria-label={`Prayoridad: ${meta.label}`}>
      <title>{`Prayoridad: ${meta.label}`}</title>
      <path d={meta.d} stroke={meta.color} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function CalendarIcon({ size = 16 }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <rect x="2.5" y="3.5" width="11" height="10" rx="2" stroke="currentColor" strokeWidth="1.6" fill="none" />
      <path d="M2.5 6.8h11M5.5 2v3M10.5 2v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

export function DueChip({ date, done = false }) {
  if (!date) return null
  const state = done ? '' : dueState(date)
  const note = { overdue: ' (lampas na)', today: ' (ngayon)' }[state] ?? ''
  return (
    <span className={`due${state ? ` ${state}` : ''}`} title={`Takda: ${formatDue(date, true)}${note}`}>
      <CalendarIcon size={13} />
      {formatDue(date)}
    </span>
  )
}

export function CommentIcon({ size = 14 }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path
        d="M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}

export function TrashIcon({ size = 14 }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path
        d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.2c.1.7.6 1.3 1.4 1.3h3c.8 0 1.3-.6 1.4-1.3l.6-8.2M7 7v4.5M9 7v4.5"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function CameraIcon({ size = 14 }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path
        d="M2 5.5a1 1 0 0 1 1-1h2l1.2-1.5h3.6L11 4.5h2a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="8" cy="8.6" r="2.4" stroke="currentColor" strokeWidth="1.4" fill="none" />
    </svg>
  )
}

export function CloseIcon({ size = 14 }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </svg>
  )
}

// A button that asks first: the first click arms it, the second runs
// action(), which returns a promise. Errors go to onError.
export function ConfirmButton({ label, confirmLabel, action, onError, className = '' }) {
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    if (!armed) return setArmed(true)
    setBusy(true)
    try {
      await action()
    } catch (err) {
      onError(err.message)
      setBusy(false)
      setArmed(false)
    }
  }
  return (
    <button
      type="button"
      className={`btn small ${armed ? 'danger' : `ghost danger-text ${className}`}`}
      disabled={busy}
      onClick={run}
      onBlur={() => !busy && setArmed(false)}
    >
      {busy ? 'Sandali…' : armed ? confirmLabel : label}
    </button>
  )
}

export function Label({ text }) {
  return (
    <span className="label" style={{ background: pastelFor(text) }}>
      {text}
    </span>
  )
}
