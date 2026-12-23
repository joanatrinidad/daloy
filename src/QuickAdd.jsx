import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EMAIL_PATTERN } from './constants'
import { LOCALE, parseISO, toISO, todayISO } from './dates'
import { TYPES } from './store'
import { Avatar, CalendarIcon, DueChip, TypeIcon, memberNote, nameFor, personLabel, personName, photoFor, typeLabel } from './ui'

/* ---------------------------------------------------------------------
   Popover: rendered into <body> so the column's overflow can't clip it.
   Opens below its anchor, flips above when there's no room, and closes
   on outside click or Escape.
   --------------------------------------------------------------------- */
function Popover({ anchorRef, onClose, label, className = '', children }) {
  const ref = useRef(null)
  const [pos, setPos] = useState(null)
  const closeRef = useRef(onClose)
  useLayoutEffect(() => {
    closeRef.current = onClose
  })

  useLayoutEffect(() => {
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect()
      const el = ref.current
      if (!a || !el) return
      const gap = 6
      const { offsetWidth: w, offsetHeight: h } = el
      let top = a.bottom + gap
      if (top + h > window.innerHeight - 8 && a.top - gap - h > 8) top = a.top - gap - h
      const left = Math.max(8, Math.min(a.left, window.innerWidth - w - 8))
      setPos({ top, left })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(ref.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchorRef])

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current?.contains(e.target) || anchorRef.current?.contains(e.target)) return
      closeRef.current()
    }
    // Capture phase so Escape closes only the popover, not the whole quick-add form
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      closeRef.current()
      anchorRef.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [anchorRef])

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className={`popover ${className}`}
      // Measured off-screen first (not visibility:hidden, so autofocus still lands)
      style={pos ?? { top: -9999, left: -9999 }}
    >
      {children}
    </div>,
    document.body,
  )
}

// Move focus between items with arrow keys
function arrowNav(e, container) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const items = [...container.querySelectorAll('[role="menuitemradio"]')]
  const i = items.indexOf(document.activeElement)
  const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
  items[next]?.focus()
}

/* ---------------- issue type ---------------- */
function TypeMenu({ value, onPick }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.querySelector('[aria-checked="true"]')?.focus()
  }, [])
  return (
    <div ref={ref} role="menu" className="pop-menu" onKeyDown={(e) => arrowNav(e, ref.current)}>
      {[...TYPES].reverse().map((t) => (
        <button
          key={t}
          type="button"
          role="menuitemradio"
          aria-checked={t === value}
          className={`pop-item${t === value ? ' on' : ''}`}
          onClick={() => onPick(t)}
        >
          <TypeIcon type={t} />
          {typeLabel(t)}
        </button>
      ))}
    </div>
  )
}

/* ---------------- due date ---------------- */
const WEEKDAYS = ['Lin', 'Lun', 'Mar', 'Miy', 'Huw', 'Biy', 'Sab']

function DuePanel({ value, onPick }) {
  const inputId = useId()
  const today = todayISO()
  const [view, setView] = useState(() => {
    const d = parseISO(value || today)
    return { y: d.getFullYear(), m: d.getMonth() }
  })
  const shift = (months) =>
    setView(({ y, m }) => {
      const d = new Date(y, m + months, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })

  const offset = new Date(view.y, view.m, 1).getDay()
  const days = Array.from({ length: 42 }, (_, i) => new Date(view.y, view.m, 1 - offset + i))
  const monthName = new Date(view.y, view.m, 1).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' })

  return (
    <div className="due-panel">
      <label className="pop-label" htmlFor={inputId}>
        Takdang petsa
      </label>
      <div className="due-input">
        <input
          id={inputId}
          type="date"
          autoFocus
          value={value}
          onChange={(e) => {
            const v = e.target.value
            if (!v) return onPick('', false)
            const d = parseISO(v)
            setView({ y: d.getFullYear(), m: d.getMonth() })
            onPick(v, false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onPick(value, true)
            }
          }}
        />
        {value && (
          <button type="button" className="due-clear" aria-label="Alisin ang takdang petsa" title="Alisin" onClick={() => onPick('', false)}>
            ✕
          </button>
        )}
      </div>

      <div className="cal-head">
        <button type="button" aria-label="Nakaraang taon" onClick={() => shift(-12)}>«</button>
        <button type="button" aria-label="Nakaraang buwan" onClick={() => shift(-1)}>‹</button>
        <strong aria-live="polite">{monthName}</strong>
        <button type="button" aria-label="Susunod na buwan" onClick={() => shift(1)}>›</button>
        <button type="button" aria-label="Susunod na taon" onClick={() => shift(12)}>»</button>
      </div>
      <div className="cal-grid" role="grid" aria-label={monthName}>
        {WEEKDAYS.map((w) => (
          <span key={w} className="cal-dow" aria-hidden="true">{w}</span>
        ))}
        {days.map((d) => {
          const iso = toISO(d)
          const cls = [
            'cal-day',
            d.getMonth() !== view.m && 'outside',
            iso === today && 'today',
            iso === value && 'on',
          ].filter(Boolean).join(' ')
          return (
            <button
              key={iso}
              type="button"
              className={cls}
              aria-pressed={iso === value}
              aria-label={d.toLocaleDateString(LOCALE, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
              onClick={() => onPick(iso, true)}
            >
              {d.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ---------------- assignee ---------------- */
// people: the project's members. onInvite(email): invites someone new, so
// they can be picked; left out when the user can't invite (not the owner).
function PeoplePanel({ value, people, onPick, onInvite }) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [inviting, setInviting] = useState(false)
  const [error, setError] = useState(null)
  const listId = useId()
  const lower = q.trim().toLowerCase()

  // Found by name or by email; shown by name. An option's `name` is the
  // email the card gets.
  const matches = people.filter((p) => p.email.includes(lower) || personName(p).toLowerCase().includes(lower))
  const canInvite = Boolean(onInvite) && EMAIL_PATTERN.test(lower) && !people.some((p) => p.email === lower)
  const options = [
    ...(lower && !'walang nakatalaga'.includes(lower) ? [] : [{ name: '', text: 'Walang nakatalaga' }]),
    ...matches.map((p) => ({ name: p.email, text: personLabel(p, people), note: memberNote(p), photo: p.photo })),
    ...(canInvite ? [{ name: lower, text: `Imbitahan at italaga kay ${lower}`, add: true }] : []),
  ]
  const current = Math.min(active, options.length - 1)

  const choose = async (option) => {
    if (!option || inviting) return
    if (!option.add) return onPick(option.name)
    setInviting(true)
    setError(null)
    try {
      await onInvite(option.name)
      onPick(option.name)
    } catch (err) {
      setError(err.message)
      setInviting(false)
    }
  }

  // Why nothing matches, and what to do about it
  const hint =
    lower && !canInvite && matches.length === 0
      ? onInvite
        ? 'Ilagay ang buong email para imbitahan siya.'
        : 'Ang may-ari lang ng proyekto ang makakapag-imbita ng bagong tao.'
      : null

  return (
    <div className="people-panel">
      <input
        autoFocus
        className="pop-search"
        placeholder={onInvite ? 'Maghanap o mag-imbita gamit ang email' : 'Maghanap ng tao'}
        aria-label={onInvite ? 'Maghanap ng tao o mag-imbita gamit ang email' : 'Maghanap ng tao'}
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={options.length ? `${listId}-${current}` : undefined}
        value={q}
        readOnly={inviting}
        onChange={(e) => {
          setQ(e.target.value)
          setActive(0)
          setError(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((current + 1) % options.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((current - 1 + options.length) % options.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            choose(options[current])
          }
        }}
      />
      <ul id={listId} role="listbox" aria-label="Mga tao" className="pop-list">
        {options.map((o, i) => (
          <li
            key={`${o.add ? 'add:' : ''}${o.name}`}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === current}
            className={`pop-item${i === current ? ' active' : ''}${o.name === value && !o.add ? ' on' : ''}`}
            onPointerEnter={() => setActive(i)}
            onClick={() => choose(o)}
          >
            {o.add ? <span className="add-person" aria-hidden="true">＋</span> : <Avatar name={o.name && o.text} photo={o.photo} size={26} />}
            <span className="pop-name">
              {o.add && inviting ? 'Nag-iimbita…' : o.text}
              {o.note && <span className="pop-note"> {o.note}</span>}
            </span>
            {o.name === value && !o.add && <span className="pop-check" aria-hidden="true">✓</span>}
          </li>
        ))}
        {options.length === 0 && !hint && <li className="pop-empty">Walang nahanap na tao</li>}
      </ul>
      {hint && <p className="pop-empty">{hint}</p>}
      {error && (
        <p className="pop-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------------
   Quick add: "+ Magdagdag" at the bottom of a column opens a small composer
   with type, due date and assignee pickers.
   people: the project's members. onInvite(email): see PeoplePanel.
   --------------------------------------------------------------------- */
export default function QuickAdd({ people, onAdd, onInvite }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [type, setType] = useState('task')
  const [dueDate, setDueDate] = useState('')
  const [assignee, setAssignee] = useState('')
  const [pop, setPop] = useState(null) // 'type' | 'due' | 'people' | null

  const formRef = useRef(null)
  const textRef = useRef(null)
  const typeRef = useRef(null)
  const dueRef = useRef(null)
  const peopleRef = useRef(null)

  // Clicking away from an empty composer closes it (popovers count as inside)
  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (formRef.current?.contains(e.target) || e.target.closest?.('.popover')) return
      if (!textRef.current?.value.trim()) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  if (!open) {
    return (
      <button className="quick-add-btn" onClick={() => setOpen(true)}>
        <span aria-hidden="true">+</span> Magdagdag
      </button>
    )
  }

  const close = () => {
    setOpen(false)
    setPop(null)
  }

  const submit = () => {
    const t = title.trim()
    if (!t) return
    onAdd({ title: t, type, dueDate, assignee })
    // Keep the type for the next issue; reset the rest
    setTitle('')
    setDueDate('')
    setAssignee('')
    textRef.current?.focus()
  }

  const toggle = (name) => setPop((p) => (p === name ? null : name))
  const done = () => {
    setPop(null)
    textRef.current?.focus()
  }

  return (
    <form
      ref={formRef}
      className="quick-add"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <textarea
        ref={textRef}
        autoFocus
        rows={2}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Ano ang kailangang gawin?"
        aria-label="Pamagat ng bagong gawain"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            submit()
          }
          if (e.key === 'Escape') close()
        }}
      />
      <div className="qa-bar">
        <button
          ref={typeRef}
          type="button"
          className={`qa-tool qa-type${pop === 'type' ? ' open' : ''}`}
          aria-label={`Uri ng gawain: ${typeLabel(type)}`}
          title={`Uri ng gawain: ${typeLabel(type)}`}
          aria-haspopup="menu"
          aria-expanded={pop === 'type'}
          onClick={() => toggle('type')}
        >
          <TypeIcon type={type} />
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <button
          ref={dueRef}
          type="button"
          className={`qa-tool${pop === 'due' ? ' open' : ''}${dueDate ? ' set' : ''}`}
          aria-label={dueDate ? `Takdang petsa: ${dueDate}` : 'Magtakda ng petsa'}
          title={dueDate ? 'Palitan ang takdang petsa' : 'Takdang petsa'}
          aria-haspopup="dialog"
          aria-expanded={pop === 'due'}
          onClick={() => toggle('due')}
        >
          {dueDate ? <DueChip date={dueDate} /> : <CalendarIcon />}
        </button>

        <button
          ref={peopleRef}
          type="button"
          className={`qa-tool${pop === 'people' ? ' open' : ''}`}
          aria-label={assignee ? `Nakatalaga: ${nameFor(people, assignee)}` : 'Nakatalaga: wala'}
          title={assignee ? `Nakatalaga: ${nameFor(people, assignee)}` : 'Nakatalaga'}
          aria-haspopup="dialog"
          aria-expanded={pop === 'people'}
          onClick={() => toggle('people')}
        >
          <Avatar name={nameFor(people, assignee)} photo={photoFor(people, assignee)} size={22} />
        </button>

        <span className="spacer" />
        <button
          type="submit"
          className="qa-submit"
          disabled={!title.trim()}
          aria-label="Gumawa ng gawain"
          title="Gumawa (Enter)"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M12.5 3v5.5a1.5 1.5 0 0 1-1.5 1.5H4M6.5 7.2 3.8 10l2.7 2.8" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {pop === 'type' && (
        <Popover anchorRef={typeRef} onClose={() => setPop(null)} label="Uri ng gawain">
          <TypeMenu
            value={type}
            onPick={(t) => {
              setType(t)
              done()
            }}
          />
        </Popover>
      )}
      {pop === 'due' && (
        <Popover anchorRef={dueRef} onClose={() => setPop(null)} label="Takdang petsa">
          <DuePanel
            value={dueDate}
            onPick={(d, finished) => {
              setDueDate(d)
              if (finished) done()
            }}
          />
        </Popover>
      )}
      {pop === 'people' && (
        <Popover anchorRef={peopleRef} onClose={() => setPop(null)} label="Nakatalaga">
          <PeoplePanel
            value={assignee}
            people={people}
            onInvite={onInvite}
            onPick={(name) => {
              setAssignee(name)
              done()
            }}
          />
        </Popover>
      )}
    </form>
  )
}
