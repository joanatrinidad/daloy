import { useEffect, useId, useRef, useState } from 'react'
import Comments from './Comments'
import { EMAIL_PATTERN } from './constants'
import { PHOTO_ACCEPT, preparePhoto } from './photo'
import ProjectIcon, { PROJECT_ICONS, iconLabel } from './ProjectIcons'
import { PRIORITIES, STATUSES, TYPES, deriveKey } from './store'
import {
  Avatar,
  CameraIcon,
  CloseIcon,
  ConfirmButton,
  PriorityIcon,
  TrashIcon,
  TypeIcon,
  memberNote,
  nameFor,
  personLabel,
  personName,
  priorityLabel,
  statusLabel,
  typeLabel,
} from './ui'

// True while Escape is closing an open dropdown's list: our styled <select>
// passes the key on to the page, where the browser's own list never did.
function inOpenSelect(target) {
  try {
    return Boolean(target?.closest?.('select')?.matches(':open'))
  } catch {
    return false // a browser that doesn't know :open has no such list
  }
}

function Modal({ title, onClose, children, wide = false }) {
  const titleId = useId()
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !inOpenSelect(e.target) && onClose()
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

// The red "Oo, burahin…" button with a ✕ at its end that backs out. Two
// buttons in one pill, since a button can't hold another button.
function ConfirmDelete({ label, onConfirm, onCancel }) {
  return (
    <span className="split-btn danger">
      <button type="button" className="split-main" onClick={onConfirm}>
        {label}
      </button>
      <button type="button" className="split-close" aria-label="Huwag burahin" title="Huwag burahin" onClick={onCancel}>
        <CloseIcon size={16} />
      </button>
    </span>
  )
}

// Name and email boxes and an "Imbitahan" button. Not a <form> of its own,
// so it can sit inside another form.
// onInvite(email, name) returns a promise that rejects with the server's
// reason; onInvited(email) runs once it worked. onCancel: shows a cancel button.
export function InviteField({ label = 'Mag-imbita ng tao', onInvite, onInvited, onCancel, autoFocus = false }) {
  const titleId = useId()
  const hintId = useId()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const send = async () => {
    const value = email.trim().toLowerCase()
    if (!value || busy) return
    if (!EMAIL_PATTERN.test(value)) return setError('Maglagay ng email na tulad ng pangalan@example.com')
    setBusy(true)
    setError(null)
    try {
      await onInvite(value, name.trim())
      setName('')
      setEmail('')
      setBusy(false)
      onInvited?.(value)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const keys = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      send()
    }
    if (e.key === 'Escape' && onCancel) {
      // Only closes this box, not the whole modal
      e.stopPropagation()
      onCancel()
    }
  }
  const typed = (setter) => (e) => {
    setter(e.target.value)
    setError(null)
  }

  return (
    <div className="field invite-field" role="group" aria-labelledby={titleId}>
      <span id={titleId}>{label}</span>
      <div className="invite-row">
        <input
          className="invite-name"
          autoFocus={autoFocus}
          maxLength={60}
          placeholder="Pangalan (hindi kailangan)"
          aria-label="Pangalan ng iimbitahan"
          value={name}
          onChange={typed(setName)}
          onKeyDown={keys}
        />
        <input
          className="invite-email"
          type="email"
          placeholder="pangalan@example.com"
          aria-label="Email ng iimbitahan"
          aria-describedby={hintId}
          aria-invalid={Boolean(error)}
          value={email}
          onChange={typed(setEmail)}
          onKeyDown={keys}
        />
        <button type="button" className="btn primary small" disabled={busy || !email.trim()} onClick={send}>
          {busy ? 'Sandali…' : 'Imbitahan'}
        </button>
        {onCancel && (
          <button type="button" className="btn ghost small" onClick={onCancel}>
            Kanselahin
          </button>
        )}
      </div>
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
      <small id={hintId} className="muted">
        Ang pangalan ang makikita sa mga gawain. Padadalhan siya ng link para sumali, at puwede na siyang italaga kahit
        hindi pa siya sumasali.
        {import.meta.env.DEV && ' (Habang dine-develop: lalabas ang link sa terminal ng server.)'}
      </small>
    </div>
  )
}

// The assignee <select>'s option for inviting someone. Has no @, so it can
// never be someone's email.
const INVITE_OPTION = '+invite'

// people: the project's members (see server/board.js). canInvite: whether
// the user owns the project; onInvite(email) is then called to invite.
// comments: what Comments needs to show a saved card's comments
// ({ actions, me, canModerate }); without it there are none.
export function IssueModal({ project, card, status, people, canInvite = false, onInvite, comments, onSave, onDelete, onClose }) {
  const editing = Boolean(card)
  const [inviting, setInviting] = useState(false)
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
      labels: [...new Set(form.labels.split(',').map((l) => l.trim().toLowerCase()).filter(Boolean))],
    })
  }

  // Someone who was taken out of the project after the card was assigned
  const assigneeGone = Boolean(form.assignee) && !people.some((p) => p.email === form.assignee)

  const pickAssignee = (e) => {
    if (e.target.value === INVITE_OPTION) setInviting(true)
    else setForm((f) => ({ ...f, assignee: e.target.value }))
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
            <select value={form.assignee} onChange={pickAssignee}>
              <option value="">Walang nakatalaga</option>
              {people.map((p) => (
                <option key={p.email} value={p.email}>
                  {personLabel(p, people)}
                  {memberNote(p) && ` (${memberNote(p)})`}
                </option>
              ))}
              {assigneeGone && <option value={form.assignee}>{nameFor(people, form.assignee)} (wala na sa proyekto)</option>}
              {canInvite && <option value={INVITE_OPTION}>＋ Mag-imbita gamit ang email…</option>}
            </select>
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

        {inviting && (
          <InviteField
            autoFocus
            label="Imbitahan at italaga sa gawaing ito"
            onInvite={onInvite}
            onInvited={(email) => {
              setForm((f) => ({ ...f, assignee: email }))
              setInviting(false)
            }}
            onCancel={() => setInviting(false)}
          />
        )}

        <label className="field">
          <span>Paglalarawan</span>
          <textarea rows={5} value={form.description} onChange={set('description')} placeholder="Magdagdag ng paglalarawan…" />
        </label>

        <div className="modal-foot">
          {editing &&
            (confirmDelete ? (
              <ConfirmDelete label={`Oo, burahin ang ${card.key}`} onConfirm={onDelete} onCancel={() => setConfirmDelete(false)} />
            ) : (
              <button
                type="button"
                className="icon-btn danger-text"
                aria-label={`Burahin ang ${card.key}: ${card.title}`}
                title={`Burahin ang “${card.title}”`}
                onClick={() => setConfirmDelete(true)}
              >
                <TrashIcon size={18} />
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
      {editing && comments && <Comments cardId={card.id} people={people} {...comments} />}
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
              <ConfirmDelete
                label="Oo, burahin ang proyekto at lahat ng gawain nito"
                onConfirm={onDelete}
                onCancel={() => setConfirmDelete(false)}
              />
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

// The logged-in user's own account: the photo and name everyone sees instead
// of their email. Nothing is saved until I-save. onSave(name) and
// onSavePhoto(photo) return promises that reject with the server's reason;
// onSavePhoto gets a data: URL, user.previousPhoto to go back to that one, ''
// for the initials icon, or null to delete the photo, and is only called when
// the photo was changed.
export function AccountModal({ user, onSave, onSavePhoto, onClose }) {
  const [name, setName] = useState(user.name ?? '')
  // undefined: unchanged; null: deleted; '': the initials icon; else the URL picked
  const [photo, setPhoto] = useState(undefined)
  const [uploaded, setUploaded] = useState('') // a data: URL, not saved yet
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const fileRef = useRef(null)

  const shown = (photo === undefined ? user.photo : photo) || ''
  const photos = [
    { url: uploaded, label: 'Bago' },
    { url: user.photo, label: 'Kasalukuyan' },
    { url: user.previousPhoto, label: 'Nakaraan' },
  ].filter((c) => c.url)
  const choices = [...photos, { url: '', label: 'Orihinal' }]
  const avatarLabel = photos.length ? 'Palitan ang larawan' : 'Mag-upload ng larawan'
  const pickFile = () => fileRef.current?.click()

  const choose = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = '' // so choosing the same file again still counts
    if (!file) return
    setError(null)
    try {
      const url = await preparePhoto(file)
      setUploaded(url)
      setPhoto(url)
    } catch (err) {
      setError(err.message)
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (photo !== undefined) {
        await onSavePhoto(photo)
        setPhoto(undefined) // saved: user.photo is the new one now
        setUploaded('')
      }
      await onSave(name.trim())
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept={PHOTO_ACCEPT}
      hidden
      aria-label="Pumili ng larawan"
      onChange={choose}
    />
  )
  const errorNote = error && (
    <p className="error" role="alert">
      {error}
    </p>
  )

  // Only the photo choices, in place of the form. What is picked here is
  // saved with the rest, by I-save.
  if (choosing) {
    return (
      <Modal title="Larawan sa profile" onClose={onClose}>
        <div className="form">
          {fileInput}
          <div className="photo-choices" role="group" aria-label="Mga larawan">
            {choices.map(({ url, label }) => (
              <button
                key={label}
                type="button"
                className="photo-choice"
                aria-label={label}
                aria-pressed={shown === url}
                onClick={() => setPhoto(url === (user.photo || '') ? undefined : url)}
              >
                <Avatar name={name.trim() || user.email} photo={url} size={64} tip={null} />
                <span>{label}</span>
              </button>
            ))}
            <button type="button" className="photo-choice" onClick={pickFile}>
              <span className="photo-upload">
                <CameraIcon size={22} />
              </span>
              <span>Mag-upload</span>
            </button>
          </div>
          {errorNote}
          <div className="modal-foot">
            <span className="spacer" />
            <button type="button" className="btn primary" autoFocus onClick={() => setChoosing(false)}>
              Bumalik
            </button>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title="Iyong account" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {fileInput}
        <div className="photo-field">
          <button
            type="button"
            className="photo-avatar"
            title={avatarLabel}
            aria-label={avatarLabel}
            // With no photo to choose from, go straight to the file picker
            onClick={() => (photos.length ? setChoosing(true) : pickFile())}
          >
            <Avatar name={name.trim() || user.email} photo={shown} size={72} tip={null} />
            <span className="photo-overlay" aria-hidden="true">
              <CameraIcon size={24} />
            </span>
          </button>
          <div className="photo-actions">
            <div className="photo-buttons">
              {shown && (
                <button type="button" className="btn small ghost danger-text" onClick={() => setPhoto(null)}>
                  Alisin
                </button>
              )}
            </div>
            <small className="muted">JPEG, PNG, WebP o GIF. Gagawin itong parisukat.</small>
          </div>
        </div>
        <label className="field">
          <span>Pangalan</span>
          <input autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hal. Joana Trinidad" />
          <small className="muted">Ito ang makikita ng iba sa mga gawain, sa halip na ang iyong email.</small>
        </label>
        <label className="field">
          <span>Email</span>
          <input value={user.email} disabled />
        </label>
        {errorNote}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Kanselahin
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Sandali…' : 'I-save'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// A name box with save and cancel, in place of a name. onSave(name) returns
// a promise; errors go to onError.
function NameEditor({ initial, label, onSave, onDone, onError }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await onSave(name.trim())
      onDone()
    } catch (err) {
      onError(err.message)
      setBusy(false)
    }
  }
  return (
    <span className="name-editor">
      <input
        autoFocus
        maxLength={60}
        aria-label={label}
        placeholder="Pangalan"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            save()
          }
          if (e.key === 'Escape') {
            e.stopPropagation()
            onDone()
          }
        }}
      />
      <button type="button" className="btn primary small" disabled={busy} onClick={save}>
        {busy ? 'Sandali…' : 'I-save'}
      </button>
      <button type="button" className="btn ghost small" onClick={onDone}>
        Kanselahin
      </button>
    </span>
  )
}

// One person's row in MembersModal: their name, with their email below
function MemberRow({ member, me, canManage, actions, onError }) {
  const [resent, setResent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const isMe = member.email === me
  const note = memberNote(member)
  // The owner names people who haven't joined; once in, people name themselves
  const canRename = (canManage && member.status === 'pending') || isMe

  const resend = async () => {
    setBusy(true)
    try {
      await actions.resend(member.id)
      setResent(true)
    } catch (err) {
      onError(err.message)
    }
    setBusy(false)
  }

  const rename = (name) => (isMe ? actions.renameMe(name) : actions.rename(member.id, name))

  return (
    <li className="member-row">
      <Avatar name={personName(member)} photo={member.photo} size={30} />
      {renaming ? (
        <span className="member-name">
          <NameEditor
            initial={member.name}
            label={`Pangalan ni ${member.email}`}
            onSave={rename}
            onDone={() => setRenaming(false)}
            onError={onError}
          />
          <span className="member-sub">{member.email}</span>
        </span>
      ) : (
        <span className="member-name">
          <span className="member-display">
            {member.name || <span className="muted">Walang pangalan</span>}
            {isMe && <span className="muted"> (ikaw)</span>}
            {canRename && (
              <button
                type="button"
                className="link-btn member-rename"
                aria-label={isMe ? 'Palitan ang iyong pangalan' : `Palitan ang pangalan ni ${member.email}`}
                onClick={() => setRenaming(true)}
              >
                Palitan
              </button>
            )}
          </span>
          <span className="member-sub" title={member.email}>
            {member.email}
            {note && <span className={`member-note${member.status === 'pending' ? ' pending' : ''}`}> · {note}</span>}
          </span>
        </span>
      )}
      {member.role === 'member' && !renaming && (
        <span className="member-actions">
          {canManage && member.status === 'pending' && (
            <button type="button" className="btn ghost small" disabled={busy || resent} onClick={resend}>
              {resent ? 'Naipadala' : busy ? 'Sandali…' : 'Ipadala muli'}
            </button>
          )}
          {canManage && !isMe && (
            <ConfirmButton
              label={member.status === 'pending' ? 'Bawiin' : 'Alisin'}
              confirmLabel={member.status === 'pending' ? 'Oo, bawiin' : 'Oo, alisin'}
              action={() => actions.remove(member.id)}
              onError={onError}
            />
          )}
          {isMe && <ConfirmButton label="Umalis" confirmLabel="Oo, umalis sa proyekto" action={() => actions.leave(member.id)} onError={onError} />}
        </span>
      )}
    </li>
  )
}

// Who is in a project. The owner invites people, names people who haven't
// joined, sends invites again and removes people; a member can leave.
// Everyone can change their own name here.
// me: the logged-in user's email. actions: { invite(email, name),
// rename(memberId, name), renameMe(name), resend(memberId),
// remove(memberId), leave(memberId) }, each returning a promise that rejects
// with the server's reason.
export function MembersModal({ project, me, actions, onClose }) {
  const [error, setError] = useState(null)
  const canManage = project.role === 'owner'
  const owner = project.members.find((m) => m.role === 'owner')

  return (
    <Modal
      onClose={onClose}
      title={
        <span className="title-with-icon">
          Mga miyembro ng <ProjectIcon icon={project.icon} size={22} /> {project.name}
        </span>
      }
    >
      <div className="form">
        {canManage ? (
          <InviteField onInvite={actions.invite} autoFocus />
        ) : (
          <p className="muted members-intro">
            Si {owner ? personName(owner) : 'ang may-ari'} lang, ang may-ari, ang makakapag-imbita o makakapag-alis ng miyembro.
          </p>
        )}

        <ul className="member-list" aria-label="Mga miyembro">
          {project.members.map((m) => (
            <MemberRow
              key={m.id ?? 'owner'}
              member={m}
              me={me}
              canManage={canManage}
              actions={actions}
              onError={setError}
            />
          ))}
        </ul>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Isara
          </button>
        </div>
      </div>
    </Modal>
  )
}
