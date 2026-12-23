// Every database read and write for projects and cards lives here.
// The routes in app.js check the request, then call one of these functions.
//
// Every function takes the id of the logged-in user (userId) and only ever
// sees the projects that user may open: their own, and the ones they joined
// through an invite (see members.js). Any other project id is treated exactly
// like one that doesn't exist, so nobody can even tell it's there.
//
// Who may do what:
//   owner   everything
//   member  add, change, move and delete cards. Renaming or deleting the
//           project, and choosing its members, is left to the owner (403).
//
// Projects are sent to the browser in the same shape the React app uses:
//   { id, name, key, icon, nextNum,
//     role: 'owner' | 'member',   (what the logged-in user is)
//     members: [{ id, email, name, photo, role: 'owner' | 'member', status: 'joined' | 'pending' }, ...],
//     columns: [{ id: 'todo', title: 'To Do', cardIds: [...] }, ...],
//     cards: { [cardId]: { id, key, title, ..., commentCount } } }
// commentCount is how many comments the card has (see comments.js).
// members starts with the owner (whose id is null), then everyone invited.
// Cards can be assigned to any of them, including people who haven't
// accepted their invite yet ('pending'). A card's assignee is their email,
// which never changes; name ('' if none) is what the app shows. photo is the
// URL of their profile photo, or '' (see auth.js).

import { randomUUID } from 'node:crypto'
import { STATUSES } from '../src/constants.js'
import { photoUrl } from './auth.js'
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
    commentCount: row.comment_count,
  }
}

// Card rows are read with this next to cards.*, for toCard's commentCount
const CARD_COLUMNS = 'cards.*, (SELECT COUNT(*) FROM card_comments WHERE card_id = cards.id) AS comment_count'

// row comes from PROJECT_SELECT. cardRows must already be sorted by position,
// memberRows in the order they were invited.
function toProject(row, cardRows, memberRows, userId) {
  return {
    id: row.id,
    name: row.name,
    key: row.key,
    icon: row.icon,
    nextNum: row.next_num,
    role: row.user_id === userId ? 'owner' : 'member',
    members: [
      { id: null, email: row.owner_email, name: row.owner_name, photo: photoUrl(row.owner_photo_id), role: 'owner', status: 'joined' },
      ...memberRows.map((m) => ({
        id: m.id,
        email: m.email,
        // The name they gave their account, else the one they were invited with
        name: m.account_name || m.name,
        // Someone who hasn't joined yet has no account, so no photo
        photo: photoUrl(m.account_photo_id),
        role: 'member',
        status: m.user_id ? 'joined' : 'pending',
      })),
    ],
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

// --- who may open a project ------------------------------------------------

// SQL that is true when the user may open the row of `projects`: they own it
// or joined it. Needs the user id twice.
export const CAN_OPEN = '(projects.user_id = ? OR projects.id IN (SELECT project_id FROM project_members WHERE user_id = ?))'

export const OWNER_ONLY = 'Ang may-ari lang ng proyekto ang makakagawa nito'

// 'owner', 'member', or null when the user can't open the project (or there
// is no such project)
export function roleIn(db, userId, projectId) {
  const row = db.prepare(`SELECT user_id FROM projects WHERE id = ? AND ${CAN_OPEN}`).get(projectId, userId, userId)
  if (!row) return null
  return row.user_id === userId ? 'owner' : 'member'
}

// For what only the owner may do: true for the owner, false when the user
// can't open the project, and a 403 for a member, who can see it's there
export function checkOwner(db, userId, projectId) {
  const role = roleIn(db, userId, projectId)
  if (role === 'member') throw new HttpError(403, OWNER_ONLY)
  return role === 'owner'
}

// A card can only go to someone in its project: the owner or anyone invited
function checkAssignee(db, projectId, email) {
  if (!email) return
  const inProject = db
    .prepare(
      `SELECT 1 FROM projects JOIN users ON users.id = projects.user_id WHERE projects.id = ? AND users.email = ?
       UNION ALL SELECT 1 FROM project_members WHERE project_id = ? AND email = ?`,
    )
    .get(projectId, email, projectId, email)
  if (!inProject) throw new HttpError(400, `Hindi kasali sa proyektong ito si ${email}. Imbitahan muna siya.`)
}

// Ids are random, so they only clash if the browser sends one twice
function refuseTakenId(db, table, id) {
  if (db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id)) {
    throw new HttpError(409, `A ${table === 'cards' ? 'card' : 'project'} with this id already exists`)
  }
}

// The card, if it is in a project the user may open
const findCard = (db, userId, id) =>
  db
    .prepare(`SELECT ${CARD_COLUMNS} FROM cards JOIN projects ON projects.id = cards.project_id WHERE cards.id = ? AND ${CAN_OPEN}`)
    .get(id, userId, userId)

// --- projects -------------------------------------------------------------

// A project row with its owner's email, name and photo
const PROJECT_SELECT =
  'SELECT projects.*, users.email AS owner_email, users.name AS owner_name, users.photo_id AS owner_photo_id FROM projects JOIN users ON users.id = projects.user_id'

function withCardsAndMembers(db, userId, rows) {
  if (rows.length === 0) return []
  const ids = JSON.stringify(rows.map((p) => p.id))
  const cards = db
    .prepare(`SELECT ${CARD_COLUMNS} FROM cards WHERE project_id IN (SELECT value FROM json_each(?)) ORDER BY position`)
    .all(ids)
  const members = db
    .prepare(
      `SELECT m.*, users.name AS account_name, users.photo_id AS account_photo_id
       FROM project_members m LEFT JOIN users ON users.id = m.user_id
       WHERE m.project_id IN (SELECT value FROM json_each(?)) ORDER BY m.rowid`,
    )
    .all(ids)
  const cardsOf = Map.groupBy(cards, (c) => c.project_id)
  const membersOf = Map.groupBy(members, (m) => m.project_id)
  return rows.map((p) => toProject(p, cardsOf.get(p.id) ?? [], membersOf.get(p.id) ?? [], userId))
}

// The user's own projects in the order they were made, then the ones they
// joined, in the order they joined them
export function listProjects(db, userId) {
  const own = db.prepare(`${PROJECT_SELECT} WHERE projects.user_id = ? ORDER BY projects.position`).all(userId)
  const joined = db
    .prepare(`${PROJECT_SELECT} JOIN project_members m ON m.project_id = projects.id WHERE m.user_id = ? ORDER BY m.rowid`)
    .all(userId)
  return withCardsAndMembers(db, userId, [...own, ...joined])
}

// null when the user can't open such a project
export function getProject(db, userId, id) {
  const row = db.prepare(`${PROJECT_SELECT} WHERE projects.id = ? AND ${CAN_OPEN}`).get(id, userId, userId)
  return row ? withCardsAndMembers(db, userId, [row])[0] : null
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
// Owner only.
export function updateProject(db, userId, id, patch) {
  if (!checkOwner(db, userId, id)) return null
  if (patch.name !== undefined) db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(patch.name, id)
  if (patch.icon !== undefined) db.prepare('UPDATE projects SET icon = ? WHERE id = ?').run(patch.icon, id)
  return getProject(db, userId, id)
}

// true if a project was deleted. Its cards and members go with it (ON DELETE
// CASCADE). Owner only.
export function deleteProject(db, userId, id) {
  if (!checkOwner(db, userId, id)) return false
  return db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes > 0
}

// --- cards ----------------------------------------------------------------

export function getCard(db, userId, id) {
  const row = findCard(db, userId, id)
  return row ? toCardWithStatus(row) : null
}

// Adds a card to the bottom of its column. The server, not the browser, picks
// the card's key (MID-8), so two tabs adding cards at once can't both get the
// same number. Returns null if the project doesn't exist.
export function createCard(db, userId, projectId, { id = randomUUID(), status = 'todo', ...fields }) {
  return transaction(db, () => {
    const project = db
      .prepare(`SELECT key, next_num FROM projects WHERE id = ? AND ${CAN_OPEN}`)
      .get(projectId, userId, userId)
    if (!project) return null
    refuseTakenId(db, 'cards', id)
    checkAssignee(db, projectId, fields.assignee)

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
    const current = findCard(db, userId, id)
    if (!current) return null
    checkAssignee(db, current.project_id, patch.assignee)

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
      .prepare(`DELETE FROM cards WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE ${CAN_OPEN})`)
      .run(id, userId, userId).changes > 0
  )
}

// Replaces all of the user's projects and cards with the given ones (from
// parseImport). Used once, to move a board that was saved in the browser to
// the server. All or nothing: if any insert fails, the old projects stay.
//
// Everything gets new ids: the same browser board could be copied into two
// accounts, and ids must be unique across everyone.
//
// Projects the user joined are someone else's, so they are kept. A browser
// board's assignees are typed-in names; the copied projects have nobody in
// them but the user, so only cards assigned to the user's own email keep it.
export function replaceAllProjects(db, userId, projects) {
  return transaction(db, () => {
    const { email } = db.prepare('SELECT email FROM users WHERE id = ?').get(userId)
    db.prepare('DELETE FROM projects WHERE user_id = ?').run(userId) // their cards and members go too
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
          assignee: card.assignee?.trim().toLowerCase() === email ? email : '',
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
    if (!roleIn(db, userId, projectId)) return null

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
