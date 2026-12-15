// Every database read and write for projects and cards lives here.
// The routes in app.js check the request, then call one of these functions.
//
// Every function takes the id of the logged-in user (userId) and only ever
// sees that user's projects and cards. Someone else's project id is treated
// exactly like one that doesn't exist, so nobody can even tell it's there.
//
// Projects are sent to the browser in the same shape the React app uses:
//   { id, name, key, icon, nextNum,
//     columns: [{ id: 'todo', title: 'To Do', cardIds: [...] }, ...],
//     cards: { [cardId]: { id, key, title, ... } } }

import { randomUUID } from 'node:crypto'
import { STATUSES } from '../src/constants.js'
import { transaction } from './db.js'
import { HttpError } from './errors.js'

// --- turning database rows into the app's shape ---------------------------

// Database columns use snake_case (due_date); the app uses camelCase (dueDate)
function toCard(row) {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    description: row.description,
    type: row.type,
    priority: row.priority,
    assignee: row.assignee,
    dueDate: row.due_date,
    labels: JSON.parse(row.labels),
  }
}

// cardRows must already be sorted by position
function toProject(row, cardRows) {
  return {
    id: row.id,
    name: row.name,
    key: row.key,
    icon: row.icon,
    nextNum: row.next_num,
    columns: STATUSES.map((s) => ({
      ...s,
      cardIds: cardRows.filter((c) => c.status === s.id).map((c) => c.id),
    })),
    cards: Object.fromEntries(cardRows.map((c) => [c.id, toCard(c)])),
  }
}

// A single card on its own carries its column too, since there is no
// columns list next to it
const toCardWithStatus = (row) => ({ ...toCard(row), status: row.status })

// The opposite of toCard: app fields -> database columns. Only fields present
// in `fields` are returned, so it works for partial updates too.
function toRow(fields) {
  const row = {}
  for (const f of ['title', 'description', 'type', 'priority', 'assignee', 'status']) {
    if (fields[f] !== undefined) row[f] = fields[f]
  }
  if (fields.dueDate !== undefined) row.due_date = fields.dueDate
  if (fields.labels !== undefined) row.labels = JSON.stringify(fields.labels)
  return row
}

const CARD_DEFAULTS = { description: '', type: 'task', priority: 'medium', assignee: '', due_date: '', labels: '[]' }

const INSERT_CARD = `
  INSERT INTO cards (id, project_id, key, title, description, type, priority, assignee, due_date, labels, status, position)
  VALUES (:id, :project_id, :key, :title, :description, :type, :priority, :assignee, :due_date, :labels, :status, :position)`

// Position just below the last card of a column
function endOfColumn(db, projectId, status) {
  return db
    .prepare('SELECT COALESCE(MAX(position) + 1, 0) AS pos FROM cards WHERE project_id = ? AND status = ?')
    .get(projectId, status).pos
}

const ownsProject = (db, userId, id) =>
  Boolean(db.prepare('SELECT 1 FROM projects WHERE id = ? AND user_id = ?').get(id, userId))

// Ids are random, so they only clash if the browser sends one twice
function refuseTakenId(db, table, id) {
  if (db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id)) {
    throw new HttpError(409, `A ${table === 'cards' ? 'card' : 'project'} with this id already exists`)
  }
}

// The card, if it belongs to one of the user's projects
const findOwnCard = (db, userId, id) =>
  db
    .prepare('SELECT cards.* FROM cards JOIN projects ON projects.id = cards.project_id WHERE cards.id = ? AND projects.user_id = ?')
    .get(id, userId)

// --- projects -------------------------------------------------------------

export function listProjects(db, userId) {
  const projects = db.prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY position').all(userId)
  const cards = db
    .prepare(
      'SELECT cards.* FROM cards JOIN projects ON projects.id = cards.project_id WHERE projects.user_id = ? ORDER BY cards.position',
    )
    .all(userId)
  const byProject = Map.groupBy(cards, (c) => c.project_id)
  return projects.map((p) => toProject(p, byProject.get(p.id) ?? []))
}

// null when the user has no such project
export function getProject(db, userId, id) {
  const row = db.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?').get(id, userId)
  if (!row) return null
  const cards = db.prepare('SELECT * FROM cards WHERE project_id = ? ORDER BY position').all(id)
  return toProject(row, cards)
}

export function createProject(db, userId, { id = randomUUID(), name, key, icon }) {
  return transaction(db, () => {
    refuseTakenId(db, 'projects', id)
    if (db.prepare('SELECT 1 FROM projects WHERE user_id = ? AND key = ?').get(userId, key)) {
      throw new HttpError(409, `Ginagamit na ng ibang proyekto ang susi na ${key}`)
    }
    const { pos } = db
      .prepare('SELECT COALESCE(MAX(position) + 1, 0) AS pos FROM projects WHERE user_id = ?')
      .get(userId)
    db.prepare('INSERT INTO projects (id, user_id, name, key, icon, position) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      userId,
      name,
      key,
      icon,
      pos,
    )
    return getProject(db, userId, id)
  })
}

// patch: { name?, icon? }. Returns the updated project, or null if not found.
export function updateProject(db, userId, id, patch) {
  if (!ownsProject(db, userId, id)) return null
  if (patch.name !== undefined) db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(patch.name, id)
  if (patch.icon !== undefined) db.prepare('UPDATE projects SET icon = ? WHERE id = ?').run(patch.icon, id)
  return getProject(db, userId, id)
}

// true if a project was deleted. Its cards go with it (ON DELETE CASCADE).
export function deleteProject(db, userId, id) {
  return db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(id, userId).changes > 0
}

// --- cards ----------------------------------------------------------------

export function getCard(db, userId, id) {
  const row = findOwnCard(db, userId, id)
  return row ? toCardWithStatus(row) : null
}

// Adds a card to the bottom of its column. The server, not the browser, picks
// the card's key (MID-8), so two tabs adding cards at once can't both get the
// same number. Returns null if the project doesn't exist.
export function createCard(db, userId, projectId, { id = randomUUID(), status = 'todo', ...fields }) {
  return transaction(db, () => {
    const project = db
      .prepare('SELECT key, next_num FROM projects WHERE id = ? AND user_id = ?')
      .get(projectId, userId)
    if (!project) return null
    refuseTakenId(db, 'cards', id)

    db.prepare(INSERT_CARD).run({
      ...CARD_DEFAULTS,
      ...toRow(fields),
      id,
      project_id: projectId,
      key: `${project.key}-${project.next_num}`,
      status,
      position: endOfColumn(db, projectId, status),
    })
    db.prepare('UPDATE projects SET next_num = next_num + 1 WHERE id = ?').run(projectId)
    return getCard(db, userId, id)
  })
}

// patch: any card fields, plus status to move the card to the bottom of
// another column. Returns the updated card, or null if not found.
export function updateCard(db, userId, id, patch) {
  return transaction(db, () => {
    const current = findOwnCard(db, userId, id)
    if (!current) return null

    const row = toRow(patch)
    if (row.status === current.status) delete row.status
    if (row.status) row.position = endOfColumn(db, current.project_id, row.status)

    const columns = Object.keys(row)
    if (columns.length > 0) {
      // Column names come from toRow, never from the request, so this is safe
      const sets = columns.map((c) => `${c} = :${c}`).join(', ')
      db.prepare(`UPDATE cards SET ${sets} WHERE id = :id`).run({ ...row, id })
    }
    return getCard(db, userId, id)
  })
}

// true if a card was deleted
export function deleteCard(db, userId, id) {
  return (
    db
      .prepare('DELETE FROM cards WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE user_id = ?)')
      .run(id, userId).changes > 0
  )
}

// Replaces all of the user's projects and cards with the given ones (from
// parseImport). Used once, to move a board that was saved in the browser to
// the server. All or nothing: if any insert fails, the old projects stay.
//
// Everything gets new ids: the same browser board could be copied into two
// accounts, and ids must be unique across everyone.
export function replaceAllProjects(db, userId, projects) {
  return transaction(db, () => {
    db.prepare('DELETE FROM projects WHERE user_id = ?').run(userId) // their cards go too
    const addProject = db.prepare(
      'INSERT INTO projects (id, user_id, name, key, icon, next_num, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    const addCard = db.prepare(INSERT_CARD)
    projects.forEach((p, index) => {
      const projectId = randomUUID()
      addProject.run(projectId, userId, p.name, p.key, p.icon, p.nextNum, index)
      const placed = {} // cards so far in each column
      for (const card of p.cards) {
        const position = placed[card.status] ?? 0
        placed[card.status] = position + 1
        addCard.run({
          ...CARD_DEFAULTS,
          ...toRow(card),
          id: randomUUID(),
          project_id: projectId,
          key: card.key,
          position,
        })
      }
    })
    return listProjects(db, userId)
  })
}

// Saves the board's card order after a drag and drop.
// columns: [{ id: 'todo', cardIds: [...] }, ...] listing every card of the
// project exactly once. Returns the project, or null if not found.
export function saveColumns(db, userId, projectId, columns) {
  return transaction(db, () => {
    if (!ownsProject(db, userId, projectId)) return null

    const actual = db.prepare('SELECT id FROM cards WHERE project_id = ?').all(projectId).map((r) => r.id)
    const sent = columns.flatMap((c) => c.cardIds)
    const actualSet = new Set(actual)
    const sameCards =
      sent.length === actual.length && new Set(sent).size === sent.length && sent.every((cid) => actualSet.has(cid))
    // Usually means the board changed elsewhere (another tab) since it loaded
    if (!sameCards) throw new HttpError(409, 'Hindi tugma ang mga card na ipinadala sa board na ito. I-reload at subukang muli.')

    const move = db.prepare('UPDATE cards SET status = ?, position = ? WHERE id = ?')
    for (const col of columns) {
      col.cardIds.forEach((cardId, index) => move.run(col.id, index, cardId))
    }
    return getProject(db, userId, projectId)
  })
}
