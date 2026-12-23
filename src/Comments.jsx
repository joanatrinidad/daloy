import { useEffect, useId, useState } from 'react'
import { MAX_COMMENT_LENGTH } from './constants'
import { formatFullTime, formatWhen } from './dates'
import { Avatar, ConfirmButton, personName } from './ui'

// A box to write a comment in, with its button. Ctrl+Enter (⌘+Enter on a Mac)
// sends it too. onSubmit(body) returns a promise that rejects with the
// server's reason, shown under the box.
// onCancel: shows a cancel button, also run by Escape (for changing a
// comment). Without it, Escape in a box with text only leaves the box, so
// the card window doesn't close and lose what was written.
function CommentBox({ initial = '', label, placeholder, submitLabel, onSubmit, onCancel, autoFocus = false }) {
  const hintId = useId()
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const submit = async () => {
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    setError(null)
    try {
      await onSubmit(body)
      // A new comment's box starts empty again; a changed one goes away
      if (!onCancel) setText('')
      setBusy(false)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const keys = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      submit()
    }
    if (e.key === 'Escape' && (onCancel || text.trim())) {
      // Only this box, not the whole card window
      e.stopPropagation()
      if (onCancel) onCancel()
      else e.currentTarget.blur()
    }
  }

  return (
    <div className="comment-box">
      <textarea
        autoFocus={autoFocus}
        rows={onCancel ? 3 : 2}
        maxLength={MAX_COMMENT_LENGTH}
        aria-label={label}
        aria-describedby={hintId}
        aria-invalid={Boolean(error)}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setError(null)
        }}
        onKeyDown={keys}
      />
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
      <div className="comment-box-foot">
        <small id={hintId} className="muted">
          Ctrl+Enter para {onCancel ? 'i-save' : 'ipadala'}
        </small>
        <span className="spacer" />
        {onCancel && (
          <button type="button" className="btn ghost small" onClick={onCancel}>
            Kanselahin
          </button>
        )}
        <button type="button" className="btn primary small" disabled={busy || !text.trim()} onClick={submit}>
          {busy ? 'Sandali…' : submitLabel}
        </button>
      </div>
    </div>
  )
}

// One comment: who wrote it and when, what they wrote, and what the user may
// do with it
function Comment({ comment, name, photo, mine, canDelete, onEdit, onDelete, onError }) {
  const [editing, setEditing] = useState(false)

  return (
    <li className="comment">
      <Avatar name={name} photo={photo} size={28} />
      <div className="comment-main">
        <div className="comment-head">
          <strong className="comment-author">
            {name}
            {mine && <span className="muted"> (ikaw)</span>}
          </strong>
          <time dateTime={comment.createdAt} title={formatFullTime(comment.createdAt)}>
            {formatWhen(comment.createdAt)}
          </time>
          {comment.editedAt && (
            <span className="muted" title={`Binago noong ${formatFullTime(comment.editedAt)}`}>
              · binago
            </span>
          )}
        </div>
        {editing ? (
          <CommentBox
            autoFocus
            initial={comment.body}
            label="Baguhin ang komento"
            submitLabel="I-save"
            onSubmit={async (body) => {
              await onEdit(body)
              setEditing(false)
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <>
            <p className="comment-body">{comment.body}</p>
            {(mine || canDelete) && (
              <div className="comment-actions">
                {mine && (
                  <button type="button" className="btn ghost small" onClick={() => setEditing(true)}>
                    Baguhin
                  </button>
                )}
                {canDelete && <ConfirmButton label="Burahin" confirmLabel="Oo, burahin" action={onDelete} onError={onError} />}
              </div>
            )}
          </>
        )}
      </div>
    </li>
  )
}

// The comments on a card, under its details in the card window. Anyone in
// the project reads them and adds their own; people change and delete their
// own, and the project's owner can delete any. Each is saved as soon as it is
// sent, apart from the card's own "I-save".
//
// actions: { list(cardId), add(cardId, body), edit(commentId, body),
// remove(cardId, commentId) }, each returning a promise that rejects with the
// server's reason. list must be the same function from render to render.
// me: the logged-in user's email. canModerate: whether they own the project.
// people: the project's members, for the names to show.
export default function Comments({ cardId, actions, me, canModerate = false, people = [] }) {
  const headingId = useId()
  // null while loading
  const [comments, setComments] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // A change or delete that didn't work
  const [error, setError] = useState(null)

  const { list } = actions
  useEffect(() => {
    let current = true
    list(cardId).then(
      (found) => current && setComments(found),
      (err) => current && setLoadError(err.message),
    )
    return () => {
      current = false
    }
  }, [list, cardId, attempt])

  const retry = () => {
    setLoadError(null)
    setAttempt((n) => n + 1)
  }

  // Someone still in the project is called what the board calls them;
  // someone who left, by the name on their account
  // (and the same for their photo)
  const personOf = (author) => people.find((p) => p.email === author.email) ?? author
  const nameOf = (author) => personName(personOf(author))
  const photoOf = (author) => personOf(author).photo || ''
  const myName = nameOf({ email: me, name: '' })
  const myPhoto = photoOf({ email: me, photo: '' })

  const replace = (changed) => setComments((cs) => cs.map((c) => (c.id === changed.id ? changed : c)))

  return (
    <section className="comments" aria-labelledby={headingId}>
      <h3 id={headingId} className="comments-title">
        Mga komento{' '}
        {comments && comments.length > 0 && <span className="comments-count">{comments.length}</span>}
      </h3>

      {loadError ? (
        <p className="comments-note">
          <span className="error" role="alert">
            Hindi makuha ang mga komento: {loadError}
          </span>{' '}
          <button type="button" className="btn ghost small" onClick={retry}>
            Subukang muli
          </button>
        </p>
      ) : comments === null ? (
        <p className="comments-note muted">Kinukuha ang mga komento…</p>
      ) : comments.length === 0 ? (
        <p className="comments-note muted">Wala pang komento. Ikaw na ang mauna.</p>
      ) : (
        <ul className="comment-list">
          {comments.map((c) => {
            const mine = c.author.email === me
            return (
              <Comment
                key={c.id}
                comment={c}
                name={nameOf(c.author)}
                photo={photoOf(c.author)}
                mine={mine}
                canDelete={mine || canModerate}
                onEdit={async (body) => replace(await actions.edit(c.id, body))}
                onDelete={async () => {
                  setError(null)
                  await actions.remove(cardId, c.id)
                  setComments((cs) => cs.filter((x) => x.id !== c.id))
                }}
                onError={setError}
              />
            )
          })}
        </ul>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {comments !== null && (
        <div className="comment comment-new">
          <Avatar name={myName} photo={myPhoto} size={28} />
          <div className="comment-main">
            <CommentBox
              label="Bagong komento"
              placeholder="Magsulat ng komento…"
              submitLabel="Magkomento"
              onSubmit={async (body) => {
                const added = await actions.add(cardId, body)
                setComments((cs) => [...cs, added])
              }}
            />
          </div>
        </div>
      )}
    </section>
  )
}
