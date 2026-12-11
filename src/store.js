import { useEffect, useReducer } from 'react'
import { arrayMove } from '@dnd-kit/sortable'
import { EMOJI_TO_ICON } from './ProjectIcons'

const KEY = 'daloy-projects-v1'
// Same data under the app's old name; read once, then moved to KEY
const OLD_KEY = 'kanban-projects-v1'
const LEGACY_KEY = 'kanban-board-v1'

export const STATUSES = [
  { id: 'todo', title: 'To Do' },
  { id: 'doing', title: 'In Progress' },
  { id: 'review', title: 'In Review' },
  { id: 'done', title: 'Done' },
]
export const TYPES = ['task', 'story', 'bug']
export const PRIORITIES = ['highest', 'high', 'medium', 'low', 'lowest']

const uid = () => crypto.randomUUID()

// "Bunny Planner" -> "BP", "Garden" -> "GAR"
export function deriveKey(name, taken = []) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean)
  let base = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 4) : (words[0] ?? '').slice(0, 3)
  if (!base) base = 'PRJ'
  let key = base
  for (let n = 2; taken.includes(key); n++) key = `${base}${n}`
  return key
}

function emptyProject({ name, key, icon }) {
  return {
    id: uid(),
    name,
    key,
    icon,
    nextNum: 1,
    columns: STATUSES.map((s) => ({ ...s, cardIds: [] })),
    cards: {},
  }
}

const findColumn = (project, cardId) => project.columns.find((c) => c.cardIds.includes(cardId))

// Actions that change a single project's board
function boardReducer(project, action) {
  switch (action.type) {
    case 'ADD_CARD': {
      const id = uid()
      const card = {
        id,
        key: `${project.key}-${project.nextNum}`,
        title: '',
        description: '',
        type: 'task',
        priority: 'medium',
        assignee: '',
        dueDate: '',
        labels: [],
        ...action.fields,
      }
      return {
        ...project,
        nextNum: project.nextNum + 1,
        cards: { ...project.cards, [id]: card },
        columns: project.columns.map((c) =>
          c.id === action.columnId ? { ...c, cardIds: [...c.cardIds, id] } : c,
        ),
      }
    }
    case 'UPDATE_CARD': {
      const { status, ...patch } = action.patch
      const next = {
        ...project,
        cards: { ...project.cards, [action.id]: { ...project.cards[action.id], ...patch } },
      }
      const from = findColumn(project, action.id)
      if (!status || !from || from.id === status) return next
      next.columns = project.columns.map((c) => {
        if (c.id === from.id) return { ...c, cardIds: c.cardIds.filter((id) => id !== action.id) }
        if (c.id === status) return { ...c, cardIds: [...c.cardIds, action.id] }
        return c
      })
      return next
    }
    case 'DELETE_CARD': {
      const { [action.id]: _removed, ...cards } = project.cards
      return {
        ...project,
        cards,
        columns: project.columns.map((c) => ({
          ...c,
          cardIds: c.cardIds.filter((id) => id !== action.id),
        })),
      }
    }
    // Move a card across columns while dragging (activeId over a card or column)
    case 'MOVE_OVER': {
      const from = findColumn(project, action.activeId)
      const to =
        project.columns.find((c) => c.id === action.overId) ?? findColumn(project, action.overId)
      if (!from || !to || from.id === to.id) return project
      const overIndex = to.cardIds.indexOf(action.overId)
      const insertAt = overIndex >= 0 ? overIndex : to.cardIds.length
      return {
        ...project,
        columns: project.columns.map((c) => {
          if (c.id === from.id) return { ...c, cardIds: c.cardIds.filter((id) => id !== action.activeId) }
          if (c.id === to.id) {
            const next = [...c.cardIds]
            next.splice(insertAt, 0, action.activeId)
            return { ...c, cardIds: next }
          }
          return c
        }),
      }
    }
    // Reorder within the same column on drop
    case 'REORDER': {
      const col = findColumn(project, action.activeId)
      if (!col || !col.cardIds.includes(action.overId)) return project
      const oldI = col.cardIds.indexOf(action.activeId)
      const newI = col.cardIds.indexOf(action.overId)
      if (oldI === newI) return project
      return {
        ...project,
        columns: project.columns.map((c) =>
          c.id === col.id ? { ...c, cardIds: arrayMove(c.cardIds, oldI, newI) } : c,
        ),
      }
    }
    default:
      return project
  }
}

function seedProject(base, cards) {
  return cards.reduce(
    (p, { status, ...fields }) => boardReducer(p, { type: 'ADD_CARD', columnId: status, fields }),
    emptyProject(base),
  )
}

function seed() {
  const bunny = seedProject({ name: 'Midnight Plans', key: 'MID', icon: 'kubo' }, [
    { status: 'todo', title: 'Design the onboarding screens', type: 'story', priority: 'high', assignee: 'Joana', labels: ['design'] },
    { status: 'todo', title: 'Login button does nothing on Safari', type: 'bug', priority: 'highest', assignee: 'Alex Kim', labels: ['frontend'] },
    { status: 'todo', title: 'Write release notes', type: 'task', priority: 'low', labels: ['docs'] },
    { status: 'doing', title: 'Add drag and drop to the board', type: 'story', priority: 'medium', assignee: 'Joana', labels: ['frontend'] },
    { status: 'doing', title: 'Set up the CI pipeline', type: 'task', priority: 'medium', assignee: 'Mika Reyes' },
    { status: 'review', title: 'Pastel color palette', type: 'task', priority: 'low', assignee: 'Alex Kim', labels: ['design'] },
    { status: 'done', title: 'Set up project', type: 'task', priority: 'medium', assignee: 'Joana' },
  ])
  const garden = seedProject({ name: 'Candy Club', key: 'CC', icon: 'mango' }, [
    { status: 'todo', title: 'Order tulip bulbs', type: 'task', priority: 'medium', assignee: 'Mika Reyes' },
    { status: 'doing', title: 'Plan the spring meetup', type: 'story', priority: 'high', labels: ['events'] },
  ])
  return { projects: [bunny, garden], activeId: bunny.id }
}

// Bring a board saved by the old single-board version into a project
function migrateLegacy(raw) {
  const old = JSON.parse(raw)
  const map = { todo: 'todo', doing: 'doing', done: 'done' }
  const cards = []
  for (const col of old.columns ?? []) {
    for (const id of col.cardIds) {
      const c = old.cards?.[id]
      if (c) cards.push({ status: map[col.id] ?? 'todo', title: c.title })
    }
  }
  const p = seedProject({ name: 'My Board', key: 'MB', icon: 'palm' }, cards)
  return { projects: [p], activeId: p.id }
}

function reducer(state, action) {
  switch (action.type) {
    case 'CREATE_PROJECT': {
      const p = emptyProject(action.project)
      return { projects: [...state.projects, p], activeId: p.id }
    }
    case 'UPDATE_PROJECT':
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === action.id ? { ...p, ...action.patch } : p)),
      }
    case 'DELETE_PROJECT': {
      const projects = state.projects.filter((p) => p.id !== action.id)
      const activeId = state.activeId === action.id ? (projects[0]?.id ?? null) : state.activeId
      return { projects, activeId }
    }
    case 'SELECT_PROJECT':
      return { ...state, activeId: action.id }
    case 'RESET':
      return seed()
    default: {
      // Board actions apply to the active project
      const projects = state.projects.map((p) => (p.id === state.activeId ? boardReducer(p, action) : p))
      return { ...state, projects }
    }
  }
}

function load() {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed.projects)) {
        // Swap emojis saved by older versions for their drawn icon
        parsed.projects = parsed.projects.map(({ emoji, ...p }) =>
          p.icon ? p : { ...p, icon: EMOJI_TO_ICON[emoji] ?? 'palm' },
        )
        return parsed
      }
    }
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy) return migrateLegacy(legacy)
  } catch {
    /* fall through to demo data */
  }
  return seed()
}

export function useProjects() {
  const [state, dispatch] = useReducer(reducer, undefined, load)
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
      localStorage.removeItem(OLD_KEY)
    } catch {
      /* storage unavailable: app still works in memory */
    }
  }, [state])
  return [state, dispatch]
}
