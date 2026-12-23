// Comments on cards.
//
// Who may do what:
//   anyone in the project  read a card's comments and add their own
//   the author             change or delete their comment
//   the project's owner    delete any comment in the project
// Like the rest of the board, a card or comment in a project the user can't
// open is treated as if it weren't there.
//
// A comment stays when its author leaves the project (it is still part of
// the conversation), and goes when its card is deleted.
//
// Sent to the browser as:
//   { id, cardId, body, createdAt, editedAt, author: { email, name, photo } }
// createdAt and editedAt are ISO dates; editedAt is null until it is changed.
// author.name is the name on their account ('' if none); author.photo is the
// URL of their profile photo ('' if none).

import { randomUUID } from 'node:crypto'
import { photoUrl } from './auth.js'
import { CAN_OPEN, getCard } from './board.js'
import { HttpError } from './errors.js'

export const AUTHOR_ONLY = 'Ang sumulat lang ng komento ang makakapagbago nito'
export const AUTHOR_OR_OWNER = 'Ang sumulat ng komento o ang may-ari ng proyekto lang ang makakapagbura nito'

const iso = (ms) => (ms == null ? null : new Date(ms).toISOString())

function toComment(row) {
  return {
    id: row.id,
    cardId: row.card_id,
    body: row.body,
    createdAt: iso(row.created_at),
    editedAt: iso(row.edited_at),
    author: { email: row.author_email, name: row.author_name, photo: photoUrl(row.author_photo_id) },
  }
}

// A comment row with its author's email, name and photo
const COMMENT_SELECT = `
  SELECT card_comments.*, users.email AS author_email, users.name AS author_name, users.photo_id AS author_photo_id
  FROM card_comments JOIN users ON users.id = card_comments.user_id`

const getComment = (db, id) => toComment(db.prepare(`${COMMENT_SELECT} WHERE card_comments.id = ?`).get(id))

// The comment with who owns its project, if it is in a project the user may open
const findComment = (db, userId, id) =>
  db
    .prepare(
      `SELECT card_comments.user_id, projects.user_id AS owner_id
       FROM card_comments
       JOIN cards ON cards.id = card_comments.card_id
       JOIN projects ON projects.id = cards.project_id
       WHERE card_comments.id = ? AND ${CAN_OPEN}`,
    )
    .get(id, userId, userId)

// Every comment on the card, oldest first, or null when the user can't open
// the card
export function listComments(db, userId, cardId) {
  if (!getCard(db, userId, cardId)) return null
  return db
    .prepare(`${COMMENT_SELECT} WHERE card_comments.card_id = ? ORDER BY card_comments.created_at, card_comments.rowid`)
    .all(cardId)
    .map(toComment)
}

// body: already checked (parseComment). Returns the new comment, or null
// when the user can't open the card.
export function addComment(db, userId, cardId, body) {
  if (!getCard(db, userId, cardId)) return null
  const id = randomUUID()
  db.prepare('INSERT INTO card_comments (id, card_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    cardId,
    userId,
    body,
    Date.now(),
  )
  return getComment(db, id)
}

// Changes the text of the user's own comment. Returns the comment, or null
// when there is no such comment (for this user).
export function editComment(db, userId, id, body) {
  const found = findComment(db, userId, id)
  if (!found) return null
  if (found.user_id !== userId) throw new HttpError(403, AUTHOR_ONLY)
  // Saving the same text again doesn't mark it as changed
  db.prepare('UPDATE card_comments SET body = ?, edited_at = ? WHERE id = ? AND body <> ?').run(body, Date.now(), id, body)
  return getComment(db, id)
}

// Deletes a comment: the user's own, or any in a project they own.
// true if one was deleted.
export function deleteComment(db, userId, id) {
  const found = findComment(db, userId, id)
  if (!found) return false
  if (found.user_id !== userId && found.owner_id !== userId) throw new HttpError(403, AUTHOR_OR_OWNER)
  return db.prepare('DELETE FROM card_comments WHERE id = ?').run(id).changes > 0
}
