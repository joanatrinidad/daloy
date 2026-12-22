// Checks request bodies before anything touches the database.
//
// Never trust what the browser sends: anyone can call the API with any data
// (curl, Postman, a bug in the app). Each parse* function returns only the
// fields it knows, cleaned up, or throws a 400 Bad Request explaining why.

import { EMAIL_PATTERN, MAX_COMMENT_LENGTH, MAX_PHOTO_BYTES, PRIORITIES, STATUSES, TYPES } from '../src/constants.js'
import { HttpError } from './errors.js'

const STATUS_IDS = STATUSES.map((s) => s.id)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const bad = (message) => new HttpError(400, message)
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

// --- checks for one value -------------------------------------------------

function text(value, field, max, { required = false } = {}) {
  if (typeof value !== 'string') throw bad(`${field} must be text`)
  const v = value.trim()
  if (required && !v) throw bad(`${field} can't be empty`)
  if (v.length > max) throw bad(`${field} must be at most ${max} characters`)
  return v
}

function oneOf(value, field, allowed) {
  if (!allowed.includes(value)) throw bad(`${field} must be one of: ${allowed.join(', ')}`)
  return value
}

function matches(value, field, pattern, hint) {
  if (typeof value !== 'string' || !pattern.test(value)) throw bad(`${field} ${hint}`)
  return value
}

// '' (no due date) or a real date like 2026-12-31
function dueDate(value) {
  if (value === '') return ''
  matches(value, 'dueDate', /^\d{4}-\d{2}-\d{2}$/, 'must look like 2026-12-31')
  const d = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw bad('dueDate is not a real date')
  return value
}

function labels(value) {
  if (!Array.isArray(value)) throw bad('labels must be a list')
  if (value.length > 20) throw bad('a card can have at most 20 labels')
  const cleaned = value.map((l) => text(l, 'each label', 40, { required: true }).toLowerCase())
  return [...new Set(cleaned)]
}

const id = (value) => matches(value, 'id', UUID, 'must be a UUID')

// --- checks for a whole body ----------------------------------------------

// Runs each rule on the field of the same name, if the body has that field.
// Fields without a rule are ignored.
function pick(body, rules, required = []) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  const out = {}
  for (const [field, check] of Object.entries(rules)) {
    if (body[field] !== undefined) out[field] = check(body[field])
  }
  for (const field of required) {
    if (out[field] === undefined) throw bad(`${field} is required`)
  }
  return out
}

const PROJECT_RULES = {
  name: (v) => text(v, 'name', 60, { required: true }),
  icon: (v) => matches(v, 'icon', /^[a-z0-9-]{1,40}$/, 'must be an icon name like "palm"'),
}

// Emails are trimmed and lowercased, so Joana@Mail.com and joana@mail.com
// are the same account. missing: the message when there is no email at all.
function email(value, missing = 'Ilagay ang iyong email') {
  if (typeof value !== 'string' || !value.trim()) throw bad(missing)
  const v = value.trim().toLowerCase()
  if (v.length > 254 || !EMAIL_PATTERN.test(v)) throw bad('Maglagay ng email na tulad ng pangalan@example.com')
  return v
}

// '' (nobody) or the email of someone in the project. Whether they are in the
// project is checked in board.js.
function assignee(value) {
  if (typeof value !== 'string') throw bad('assignee must be text')
  return value.trim() === '' ? '' : email(value)
}

const CARD_RULES = {
  title: (v) => text(v, 'title', 200, { required: true }),
  description: (v) => text(v, 'description', 5000),
  type: (v) => oneOf(v, 'type', TYPES),
  priority: (v) => oneOf(v, 'priority', PRIORITIES),
  assignee,
  dueDate,
  labels,
  status: (v) => oneOf(v, 'status', STATUS_IDS),
}

// Passwords are kept exactly as typed. isNew: a new password must be at least
// 8 characters.
function password(value, { isNew }) {
  if (typeof value !== 'string' || value === '') throw bad('Ilagay ang iyong password')
  if (value.length > 200) throw bad('Hanggang 200 character lang ang password')
  if (isNew && value.length < 8) throw bad('Dapat hindi bababa sa 8 character ang password')
  return value
}

// A person's name, shown instead of their email. Optional: '' means none.
function personName(value) {
  if (value === undefined) return ''
  if (typeof value !== 'string') throw bad('Dapat text ang pangalan')
  const v = value.trim().replace(/\s+/g, ' ')
  if (v.length > 60) throw bad('Hanggang 60 character lang ang pangalan')
  return v
}

// POST /api/register and POST /api/login: body { email, password, remember?, name? }.
// newAccount: the password is a new one, and a name may come with it.
// remember ("Tandaan ako" on the login form) is true unless it is sent as false.
export function parseCredentials(body, { newAccount = false } = {}) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  if (body.remember !== undefined && typeof body.remember !== 'boolean') throw bad('remember must be true or false')
  const credentials = {
    email: email(body.email),
    password: password(body.password, { isNew: newAccount }),
    remember: body.remember ?? true,
  }
  return newAccount ? { ...credentials, name: personName(body.name) } : credentials
}

// PATCH /api/me and PATCH /api/projects/:id/members/:memberId: body { name }
export function parseName(body) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  if (body.name === undefined) throw bad('name is required')
  return { name: personName(body.name) }
}

// How each allowed kind of image starts. The bytes are checked, not only the
// type the browser claims, so nothing but a real image is ever served back.
const IMAGE_STARTS = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
}
export const PHOTO_FAILED = 'Larawang JPEG, PNG o WebP lang ang puwede'

// PUT /api/me/photo: body { photo: 'data:image/jpeg;base64,...' }.
// Returns { bytes, type }.
export function parsePhoto(body) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  const match = typeof body.photo === 'string' && /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.photo)
  if (!match || !IMAGE_STARTS[match[1]]) throw bad(PHOTO_FAILED)
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > MAX_PHOTO_BYTES) throw bad(`Hanggang ${MAX_PHOTO_BYTES / 1024} KB lang ang larawan`)
  if (!IMAGE_STARTS[match[1]](bytes)) throw bad(PHOTO_FAILED)
  return { bytes, type: match[1] }
}

// POST /api/forgot-password: body { email }
export function parseEmail(body) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  return { email: email(body.email) }
}

export const RESET_LINK_FAILED = 'Hindi na gumagana ang reset link na ito. Humingi ng bago.'

// POST /api/reset-password: body { token, password }. The token comes from the
// emailed link; one that couldn't be real gets the same answer as a used one.
export function parsePasswordReset(body) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  if (typeof body.token !== 'string' || !/^[\w-]{43}$/.test(body.token)) throw bad(RESET_LINK_FAILED)
  return { token: body.token, password: password(body.password, { isNew: true }) }
}

// POST /api/projects/:id/members: body { email, name? }
export function parseInvite(body) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  return { email: email(body.email, 'Ilagay ang email ng iimbitahan'), name: personName(body.name) }
}

export const INVITE_LINK_FAILED =
  'Hindi na gumagana ang imbitasyong ito. Humingi ng bagong imbitasyon sa may-ari ng proyekto.'

// POST /api/invites/check and /api/invites/accept: body { token }, from the
// emailed invite link
export function parseInviteToken(body) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  if (typeof body.token !== 'string' || !/^[\w-]{43}$/.test(body.token)) throw bad(INVITE_LINK_FAILED)
  return { token: body.token }
}

// POST /api/projects. id is optional: the app may make its own so it can show
// the project straight away, before the server answers.
export const parseNewProject = (body) =>
  pick(
    body,
    {
      ...PROJECT_RULES,
      id,
      key: (v) => matches(v, 'key', /^[A-Z0-9]{1,10}$/, 'must be 1 to 10 capital letters or digits'),
    },
    ['name', 'key', 'icon'],
  )

// PATCH /api/projects/:id. The key can't change: card keys like MID-3 use it.
export const parseProjectPatch = (body) => pick(body, PROJECT_RULES)

// POST /api/projects/:id/cards
export const parseNewCard = (body) => pick(body, { ...CARD_RULES, id }, ['title'])

// PATCH /api/cards/:id
export const parseCardPatch = (body) => pick(body, CARD_RULES)

// POST /api/cards/:id/comments and PATCH /api/comments/:id: body { body }.
// Line breaks inside are kept; blank lines and spaces at either end are not.
export function parseComment(body) {
  if (!isObject(body)) throw bad('Request body must be a JSON object')
  if (typeof body.body !== 'string' || !body.body.trim()) throw bad('Walang laman ang komento')
  const v = body.body.trim()
  if (v.length > MAX_COMMENT_LENGTH) throw bad(`Hanggang ${MAX_COMMENT_LENGTH} character lang ang komento`)
  return { body: v }
}

// POST /api/import
// Body: { projects: [...] }, every project in the shape the React app keeps
// it (the same shape GET /api/projects sends). Returns a flat list per project:
//   [{ id, name, key, icon, nextNum, cards: [{ id, key, title, ..., status }] }]
// with the cards in board order (top to bottom of each column).
export function parseImport(body) {
  if (!isObject(body) || !Array.isArray(body.projects)) throw bad('projects must be a list')
  if (body.projects.length > 200) throw bad('at most 200 projects can be copied at once')

  const projectIds = new Set()
  const projectKeys = new Set()
  const cardIds = new Set()

  return body.projects.map((raw, i) => {
    const label = isObject(raw) && typeof raw.name === 'string' ? `Project "${raw.name}"` : `Project ${i + 1}`
    try {
      const project = parseNewProject(raw)
      if (!project.id) throw bad('id is required')
      if (projectIds.has(project.id)) throw bad('is listed twice')
      if (projectKeys.has(project.key)) throw bad(`uses the key ${project.key}, like another project`)
      projectIds.add(project.id)
      projectKeys.add(project.key)

      if (!isObject(raw.cards)) throw bad('cards must be an object')
      const columns = parseColumns({ columns: raw.columns })

      const cards = []
      let highest = 0
      for (const col of columns) {
        for (const cardId of col.cardIds) {
          if (!Object.hasOwn(raw.cards, cardId)) throw bad(`card ${cardId} is in a column but has no details`)
          const card = pick(
            raw.cards[cardId],
            {
              ...CARD_RULES,
              id,
              key: (v) => matches(v, 'key', /^[A-Z0-9]{1,10}-\d{1,9}$/, 'must look like MID-12'),
              // A browser board's assignees are typed-in names, not emails.
              // replaceAllProjects keeps only the user's own email.
              assignee: (v) => text(v, 'assignee', 100),
            },
            ['id', 'key', 'title'],
          )
          if (card.id !== cardId) throw bad(`card ${cardId} has a different id inside`)
          if (cardIds.has(cardId)) throw bad(`card ${card.key} appears twice`)
          cardIds.add(cardId)
          highest = Math.max(highest, Number(card.key.split('-').pop()))
          cards.push({ ...card, status: col.id })
        }
      }

      const nextNum = raw.nextNum ?? 1
      if (!Number.isInteger(nextNum) || nextNum < 1) throw bad('nextNum must be a whole number of 1 or more')
      // Never hand out a number a card already has
      return { ...project, nextNum: Math.max(nextNum, highest + 1), cards }
    } catch (err) {
      if (err instanceof HttpError) throw bad(`${label}: ${err.message}`)
      throw err
    }
  })
}

// PUT /api/projects/:id/columns
// Body: { columns: [{ id: 'todo', cardIds: [...] }, { id: 'doing', cardIds: [...] }, ...] }
export function parseColumns(body) {
  if (!isObject(body) || !Array.isArray(body.columns)) throw bad('columns must be a list')
  const seen = new Set()
  return body.columns.map((col) => {
    if (!isObject(col)) throw bad('each column must be an object')
    const status = oneOf(col.id, 'column id', STATUS_IDS)
    if (seen.has(status)) throw bad(`column ${status} is listed twice`)
    seen.add(status)
    if (!Array.isArray(col.cardIds) || !col.cardIds.every((c) => typeof c === 'string')) {
      throw bad(`cardIds of ${status} must be a list of card ids`)
    }
    return { id: status, cardIds: col.cardIds }
  })
}
