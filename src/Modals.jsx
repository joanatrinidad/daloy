import { useEffect, useId, useState } from 'react'
import ProjectIcon, { PROJECT_ICONS, iconLabel } from './ProjectIcons'
import { PRIORITIES, STATUSES, TYPES, deriveKey } from './store'
import { PriorityIcon, TypeIcon, priorityLabel, statusLabel, typeLabel } from './ui'

function Modal({ title, onClose, children, wide = false }) {
  const titleId = useId()
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" aria-label="Isara" onClick={onClose}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function IssueModal({ project, card, status, assignees, onSave, onDelete, onClose }) {
  const editing = Boolean(card)
  const [form, setForm] = useState(() => ({
    title: card?.title ?? '',
    description: card?.description ?? '',
    type: card?.type ?? 'task',
    priority: card?.priority ?? 'medium',
    assignee: card?.assignee ?? '',
    dueDate: card?.dueDate ?? '',
    labels: (card?.labels ?? []).join(', '),
    status: status ?? 'todo',
  }))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = (e) => {
    e.preventDefault()
    const title = form.title.trim()
    if (!title) return
    onSave({
      ...form,
      title,
      description: form.description.trim(),
      assignee: form.assignee.trim(),
      labels: [...new Set(form.labels.split(',').map((l) => l.trim().toLowerCase()).filter(Boolean))],
    })
  }

  return (
    <Modal
      wide
      onClose={onClose}
      title={
        editing ? (
          <span className="modal-key">
            <TypeIcon type={form.type} /> {card.key}
          </span>
        ) : (
          <span className="title-with-icon">
            Bagong gawain sa <ProjectIcon icon={project.icon} size={22} /> {project.name}
          </span>
        )
      }
    >
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Buod</span>
          <input autoFocus required value={form.title} onChange={set('title')} placeholder="Ano ang kailangang gawin?" />
        </label>

        <div className="grid-3">
          <label className="field">
            <span>Katayuan</span>
            <select value={form.status} onChange={set('status')}>
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {statusLabel(s.id)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>
              Uri <TypeIcon type={form.type} size={14} />
            </span>
            <select value={form.type} onChange={set('type')}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>
              Prayoridad <PriorityIcon priority={form.priority} size={14} />
            </span>
            <select value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {priorityLabel(p)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid-3">
          <label className="field">
            <span>Nakatalaga</span>
            <input value={form.assignee} onChange={set('assignee')} placeholder="Walang nakatalaga" list="assignee-options" />
            <datalist id="assignee-options">
              {assignees.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Takdang petsa</span>
            <input type="date" value={form.dueDate} onChange={set('dueDate')} />
          </label>
          <label className="field">
            <span>Mga label</span>
            <input value={form.labels} onChange={set('labels')} placeholder="disenyo, frontend" />
          </label>
        </div>

        <label className="field">
          <span>Paglalarawan</span>
          <textarea rows={5} value={form.description} onChange={set('description')} placeholder="Magdagdag ng paglalarawan…" />
        </label>

        <div className="modal-foot">
          {editing &&
            (confirmDelete ? (
              <button type="button" className="btn danger" onClick={onDelete}>
                Oo, burahin ang {card.key}
              </button>
            ) : (
              <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}>
                Burahin
              </button>
            ))}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Kanselahin
          </button>
          <button type="submit" className="btn primary">
            {editing ? 'I-save' : 'Gumawa'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function ProjectModal({ project, takenKeys, onSave, onDelete, onClose }) {
  const editing = Boolean(project)
  const [name, setName] = useState(project?.name ?? '')
  const [key, setKey] = useState(project?.key ?? '')
  const [keyTouched, setKeyTouched] = useState(editing)
  const [icon, setIcon] = useState(project?.icon ?? PROJECT_ICONS[0])
  const [confirmDelete, setConfirmDelete] = useState(false)

  const shownKey = keyTouched ? key : deriveKey(name, takenKeys)
  const keyTaken = !editing && takenKeys.includes(shownKey)

  const submit = (e) => {
    e.preventDefault()
    if (!name.trim() || !shownKey || keyTaken) return
    onSave(editing ? { name: name.trim(), icon } : { name: name.trim(), icon, key: shownKey })
  }

  return (
    <Modal title={editing ? 'Mga setting ng proyekto' : 'Gumawa ng proyekto'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="icon-pick" role="radiogroup" aria-label="Icon ng proyekto">
          {PROJECT_ICONS.map((id) => (
            <button
              type="button"
              key={id}
              role="radio"
              aria-checked={id === icon}
              aria-label={iconLabel(id)}
              title={iconLabel(id)}
              className={id === icon ? 'on' : ''}
              onClick={() => setIcon(id)}
            >
              <ProjectIcon icon={id} size={28} />
            </button>
          ))}
        </div>
        <label className="field">
          <span>Pangalan</span>
          <input autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder="Aking bagong proyekto" />
        </label>
        <label className="field">
          <span>Susi {editing && <em className="muted">(hindi na mababago)</em>}</span>
          <input
            value={shownKey}
            disabled={editing}
            maxLength={6}
            onChange={(e) => {
              setKeyTouched(true)
              setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
            }}
            aria-invalid={keyTaken}
          />
          {keyTaken ? (
            <small className="error">May ibang proyekto nang gumagamit ng {shownKey}.</small>
          ) : (
            <small className="muted">Bibilangin ang mga gawain bilang {shownKey || 'SUSI'}-1, {shownKey || 'SUSI'}-2…</small>
          )}
        </label>

        <div className="modal-foot">
          {editing &&
            (confirmDelete ? (
              <button type="button" className="btn danger" onClick={onDelete}>
                Oo, burahin ang proyekto at lahat ng gawain nito
              </button>
            ) : (
              <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}>
                Burahin ang proyekto
              </button>
            ))}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Kanselahin
          </button>
          <button type="submit" className="btn primary">
            {editing ? 'I-save' : 'Gumawa ng proyekto'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
