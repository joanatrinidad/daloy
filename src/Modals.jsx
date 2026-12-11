import { useEffect, useId, useState } from 'react'
import ProjectIcon, { PROJECT_ICONS, iconLabel } from './ProjectIcons'
import { PRIORITIES, STATUSES, TYPES, deriveKey } from './store'
import { PriorityIcon, TypeIcon, priorityLabel, typeLabel } from './ui'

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
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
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
            Create issue in <ProjectIcon icon={project.icon} size={22} /> {project.name}
          </span>
        )
      }
    >
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Summary</span>
          <input autoFocus required value={form.title} onChange={set('title')} placeholder="What needs to get done?" />
        </label>

        <div className="grid-3">
          <label className="field">
            <span>Status</span>
            <select value={form.status} onChange={set('status')}>
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>
              Type <TypeIcon type={form.type} size={14} />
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
              Priority <PriorityIcon priority={form.priority} size={14} />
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
            <span>Assignee</span>
            <input value={form.assignee} onChange={set('assignee')} placeholder="Unassigned" list="assignee-options" />
            <datalist id="assignee-options">
              {assignees.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Due date</span>
            <input type="date" value={form.dueDate} onChange={set('dueDate')} />
          </label>
          <label className="field">
            <span>Labels</span>
            <input value={form.labels} onChange={set('labels')} placeholder="design, frontend" />
          </label>
        </div>

        <label className="field">
          <span>Description</span>
          <textarea rows={5} value={form.description} onChange={set('description')} placeholder="Add a description…" />
        </label>

        <div className="modal-foot">
          {editing &&
            (confirmDelete ? (
              <button type="button" className="btn danger" onClick={onDelete}>
                Yes, delete {card.key}
              </button>
            ) : (
              <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            ))}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            {editing ? 'Save' : 'Create'}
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
    <Modal title={editing ? 'Project settings' : 'Create a project'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="icon-pick" role="radiogroup" aria-label="Project icon">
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
          <span>Name</span>
          <input autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder="My new project" />
        </label>
        <label className="field">
          <span>Key {editing && <em className="muted">(can't be changed)</em>}</span>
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
            <small className="error">Another project already uses {shownKey}.</small>
          ) : (
            <small className="muted">Issues will be numbered {shownKey || 'KEY'}-1, {shownKey || 'KEY'}-2…</small>
          )}
        </label>

        <div className="modal-foot">
          {editing &&
            (confirmDelete ? (
              <button type="button" className="btn danger" onClick={onDelete}>
                Yes, delete project and all its issues
              </button>
            ) : (
              <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}>
                Delete project
              </button>
            ))}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            {editing ? 'Save' : 'Create project'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
