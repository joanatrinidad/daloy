// Every database read and write for projects and cards lives here.
// The routes in app.js check the request, then call one of these functions.
//
// Projects are sent to the browser in the same shape the React app already
// uses, so the app needs few changes:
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

// Position just below the last card of a column
function endOfColumn(db, projectId, status) {
  return db
    .prepare('SELECT COALESCE(MAX(position) + 1, 0) AS pos FROM cards WHERE project_id = ? AND status = ?')
    .get(projectId, status).pos
}

const exists = (db, table, id) => Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id))

// --- projects -------------------------------------------------------------

export function listProjects(db) {
  const projects = db.prepare('SELECT * FROM projects ORDER BY position').all()
  const cards = db.prepare('SELECT * FROM cards ORDER BY position').all()
  const byProject = Map.groupBy(cards, (c) => c.project_id)
  return projects.map((p) => toProject(p, byProject.get(p.id) ?? []))
}

// null when there is no such project
export function getProject(db, id) {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
  if (!row) return null
  const cards = db.prepare('SELECT * FROM cards WHERE project_id = ? ORDER BY position').all(id)
  return toProject(row, cards)
}

export function createProject(db, { id = randomUUID(), name, key, icon }) {
  return transaction(db, () => {
    if (exists(db, 'projects', id)) throw new HttpError(409, 'A project with this id already exists')
    if (db.prepare('SELECT 1 FROM projects WHERE key = ?').get(key)) {
      throw new HttpError(409, `The key ${key} is already used by another project`)
    }
    const { pos } = db.prepare('SELECT COALESCE(MAX(position) + 1, 0) AS pos FROM projects').get()
    db.prepare('INSERT INTO projects (id, name, key, icon, position) VALUES (?, ?, ?, ?, ?)').run(
      id,
      name,
      key,
      icon,
      pos,
    )
    return getProject(db, id)
  })
}

// patch: { name?, icon? }. Returns the updated project, or null if not found.
export function updateProject(db, id, patch) {
  if (!exists(db, 'projects', id)) return null
  if (patch.name !== undefined) db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(patch.name, id)
  if (patch.icon !== undefined) db.prepare('UPDATE projects SET icon = ? WHERE id = ?').run(patch.icon, id)
  return getProject(db, id)
}

// true if a project was deleted. Its cards go with it (ON DELETE CASCADE).
export function deleteProject(db, id) {
  return db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes > 0
}

// --- cards ----------------------------------------------------------------

export function getCard(db, id) {
  const row = db.prepare('SELECT * FROM cards WHERE id = ?').get(id)
  return row ? toCardWithStatus(row) : null
}

// Adds a card to the bottom of its column. The server, not the browser, picks
// the card's key (MID-8), so two tabs adding cards at once can't both get the
// same number. Returns null if the project doesn't exist.
export function createCard(db, projectId, { id = randomUUID(), status = 'todo', ...fields }) {
  return transaction(db, () => {
    const project = db.prepare('SELECT key, next_num FROM projects WHERE id = ?').get(projectId)
    if (!project) return null
    if (exists(db, 'cards', id)) throw new HttpError(409, 'A card with this id already exists')

    const row = {
      description: '',
      type: 'task',
      priority: 'medium',
      assignee: '',
      due_date: '',
      labels: '[]',
      ...toRow(fields),
      id,
      project_id: projectId,
      key: `${project.key}-${project.next_num}`,
      status,
      position: endOfColumn(db, projectId, status),
    }
    db.prepare(
      `INSERT INTO cards (id, project_id, key, title, description, type, priority, assignee, due_date, labels, status, position)
       VALUES (:id, :project_id, :key, :title, :description, :type, :priority, :assignee, :due_date, :labels, :status, :position)`,
    ).run(row)
    db.prepare('UPDATE projects SET next_num = next_num + 1 WHERE id = ?').run(projectId)
    return getCard(db, id)
  })
}

// patch: any card fields, plus status to move the card to the bottom of
// another column. Returns the updated card, or null if not found.
export function updateCard(db, id, patch) {
  return transaction(db, () => {
    const current = db.prepare('SELECT project_id, status FROM cards WHERE id = ?').get(id)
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
    return getCard(db, id)
  })
}

// true if a card was deleted
export function deleteCard(db, id) {
  return db.prepare('DELETE FROM cards WHERE id = ?').run(id).changes > 0
}

// Replaces every project and card with the given ones (from parseImport).
// Used once, to move a board that was saved in the browser to the server.
// All or nothing: if any insert fails, the old projects stay.
export function replaceAllProjects(db, projects) {
  return transaction(db, () => {
    db.exec('DELETE FROM projects') // their cards go too (ON DELETE CASCADE)
    const addProject = db.prepare(
      'INSERT INTO projects (id, name, key, icon, next_num, position) VALUES (?, ?, ?, ?, ?, ?)',
    )
    const addCard = db.prepare(
      `INSERT INTO cards (id, project_id, key, title, description, type, priority, assignee, due_date, labels, status, position)
       VALUES (:id, :project_id, :key, :title, :description, :type, :priority, :assignee, :due_date, :labels, :status, :position)`,
    )
    projects.forEach((p, index) => {
      addProject.run(p.id, p.name, p.key, p.icon, p.nextNum, index)
      const placed = {} // cards so far in each column
      for (const card of p.cards) {
        const position = placed[card.status] ?? 0
        placed[card.status] = position + 1
        addCard.run({
          description: '',
          type: 'task',
          priority: 'medium',
          assignee: '',
          due_date: '',
          labels: '[]',
          ...toRow(card),
          id: card.id,
          project_id: p.id,
          key: card.key,
          position,
        })
      }
    })
    return listProjects(db)
  })
}

// Saves the board's card order after a drag and drop.
// columns: [{ id: 'todo', cardIds: [...] }, ...] listing every card of the
// project exactly once. Returns the project, or null if not found.
export function saveColumns(db, projectId, columns) {
  return transaction(db, () => {
    if (!exists(db, 'projects', projectId)) return null

    const actual = db.prepare('SELECT id FROM cards WHERE project_id = ?').all(projectId).map((r) => r.id)
    const sent = columns.flatMap((c) => c.cardIds)
    const actualSet = new Set(actual)
    const sameCards =
      sent.length === actual.length && new Set(sent).size === sent.length && sent.every((cid) => actualSet.has(cid))
    // Usually means the board changed elsewhere (another tab) since it loaded
    if (!sameCards) throw new HttpError(409, "The cards sent don't match this board. Reload and try again.")

    const move = db.prepare('UPDATE cards SET status = ?, position = ? WHERE id = ?')
    for (const col of columns) {
      col.cardIds.forEach((cardId, index) => move.run(col.id, index, cardId))
    }
    return getProject(db, projectId)
  })
}
