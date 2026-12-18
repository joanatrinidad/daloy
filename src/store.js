import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { arrayMove } from '@dnd-kit/sortable'
import { api } from './api'
import { EMOJI_TO_ICON } from './ProjectIcons'
import { STATUSES } from './constants'

export { STATUSES, TYPES, PRIORITIES } from './constants'

// The board lives on the server now. These only remain to find a board saved
// in this browser by an older version, so it can be copied to the server.
const LOCAL_KEY = 'daloy-projects-v1'
const OLD_KEY = 'kanban-projects-v1'
const LEGACY_KEY = 'kanban-board-v1'
// Set once the person has copied (or chosen not to copy) that board
export const MOVED_KEY = 'daloy-moved-to-server'
// Which project was open, so a reload comes back to it
export const ACTIVE_KEY = 'daloy-active-project'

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

// ownerEmail, ownerName: the logged-in user's, who owns a project they make
function emptyProject({ id, name, key, icon, ownerEmail = '', ownerName = '' }) {
  return {
    id,
    name,
    key,
    icon,
    nextNum: 1,
    role: 'owner',
    members: [{ id: null, email: ownerEmail, name: ownerName, role: 'owner', status: 'joined' }],
    columns: STATUSES.map((s) => ({ ...s, cardIds: [] })),
    cards: {},
  }
}

// Only the owner may rename or delete a project and choose its members
export const isOwner = (project) => project?.role === 'owner'

const findColumn = (project, cardId) => project.columns.find((c) => c.cardIds.includes(cardId))

// Actions that change a single project's board
function boardReducer(project, action) {
  switch (action.type) {
    case 'ADD_CARD': {
      const id = action.id
      const card = {
        id,
        // The server picks the real key; this guess is almost always the same
        // and is replaced by CARD_SAVED when the server answers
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
      if (!project.cards[action.id]) return project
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

// Keeps the open project if it still exists, else opens the first one
function withActive(projects, activeId) {
  return { projects, activeId: projects.some((p) => p.id === activeId) ? activeId : (projects[0]?.id ?? null) }
}

export function reducer(state, action) {
  switch (action.type) {
    // The whole board, fresh from the server
    case 'LOADED':
      return withActive(action.projects, action.activeId ?? state.activeId)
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
    // The server's copy of a new card: has the real key
    case 'CARD_SAVED':
      return {
        ...state,
        projects: state.projects.map((p) => {
          if (p.id !== action.projectId || !p.cards[action.card.id]) return p
          const { status: _status, ...card } = action.card
          return { ...p, cards: { ...p.cards, [card.id]: card } }
        }),
      }
    // A drag finished: nothing changes on screen, but the order gets saved
    case 'DRAG_END':
      return state
    // The server's list of a project's members, after an invite
    case 'MEMBERS_SAVED':
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === action.projectId ? { ...p, members: action.members } : p)),
      }
    // Someone was taken out of a project; the server unassigned their cards
    case 'MEMBER_REMOVED':
      return {
        ...state,
        projects: state.projects.map((p) => {
          if (p.id !== action.projectId) return p
          const gone = p.members.find((m) => m.id === action.memberId)
          if (!gone) return p
          const cards = Object.fromEntries(
            Object.entries(p.cards).map(([id, c]) => [id, c.assignee === gone.email ? { ...c, assignee: '' } : c]),
          )
          return { ...p, cards, members: p.members.filter((m) => m.id !== action.memberId) }
        }),
      }
    // How many comments a card has: count sets it, change adds to it
    case 'COMMENT_COUNT':
      return {
        ...state,
        projects: state.projects.map((p) => {
          const card = p.id === action.projectId && p.cards[action.cardId]
          if (!card) return p
          const commentCount = action.count ?? Math.max(0, (card.commentCount ?? 0) + action.change)
          return { ...p, cards: { ...p.cards, [card.id]: { ...card, commentCount } } }
        }),
      }
    // The user left a project: it's no longer theirs to see
    case 'LEFT_PROJECT':
      return withActive(
        state.projects.filter((p) => p.id !== action.projectId),
        state.activeId,
      )
    default: {
      // Board actions apply to the active project
      const projects = state.projects.map((p) => (p.id === state.activeId ? boardReducer(p, action) : p))
      return { ...state, projects }
    }
  }
}

// Gives new projects and cards their id here, before the reducer runs, so the
// same id goes to the screen and to the server
function withNewIds(action) {
  if (action.type === 'CREATE_PROJECT' && !action.project.id) {
    return { ...action, project: { ...action.project, id: uid() } }
  }
  if (action.type === 'ADD_CARD' && !action.id) return { ...action, id: uid() }
  return action
}

// Which server call saves an action. `before` and `after` are the state on
// either side of it. Returns a function that sends the request, or null when
// the action only changes what's on screen. The function may return a
// follow-up action with what the server sent back.
function toRequest(action, before, after) {
  const projectId = before.activeId
  switch (action.type) {
    case 'CREATE_PROJECT': {
      const { id, name, key, icon } = action.project
      return () => api.createProject({ id, name, key, icon })
    }
    case 'UPDATE_PROJECT':
      return () => api.updateProject(action.id, action.patch)
    case 'DELETE_PROJECT':
      return () => api.deleteProject(action.id)
    case 'ADD_CARD':
      return async () => {
        const card = await api.createCard(projectId, { ...action.fields, id: action.id, status: action.columnId })
        return { type: 'CARD_SAVED', projectId, card }
      }
    case 'UPDATE_CARD':
      return () => api.updateCard(action.id, action.patch)
    case 'DELETE_CARD':
      return () => api.deleteCard(action.id)
    // MOVE_OVER and REORDER run many times while dragging; the final order is
    // saved once, when the drag ends
    case 'DRAG_END': {
      const project = after.projects.find((p) => p.id === projectId)
      if (!project) return null
      const columns = project.columns.map(({ id, cardIds }) => ({ id, cardIds }))
      return () => api.saveColumns(projectId, columns)
    }
    default:
      return null
  }
}

function readStorage(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable: only means it isn't remembered */
  }
}

// Bring a board saved by the old single-board version into a project
function migrateLegacy(raw) {
  const old = JSON.parse(raw)
  const map = { todo: 'todo', doing: 'doing', done: 'done' }
  let project = emptyProject({ id: uid(), name: 'My Board', key: 'MB', icon: 'palm' })
  for (const col of old.columns ?? []) {
    for (const id of col.cardIds) {
      const c = old.cards?.[id]
      if (c) {
        project = boardReducer(project, {
          type: 'ADD_CARD',
          id: uid(),
          columnId: map[col.id] ?? 'todo',
          fields: { title: c.title },
        })
      }
    }
  }
  return { projects: [project], activeId: project.id }
}

// A board an older version saved in this browser, waiting to be copied to the
// server: { projects, activeId }, or null if there is none or the person has
// already decided what to do with it.
export function readLocalBoard() {
  if (readStorage(MOVED_KEY)) return null
  try {
    const raw = readStorage(LOCAL_KEY) ?? readStorage(OLD_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed.projects) && parsed.projects.length > 0) {
        // Swap emojis saved by older versions for their drawn icon
        const projects = parsed.projects.map(({ emoji, ...p }) =>
          p.icon ? p : { ...p, icon: EMOJI_TO_ICON[emoji] ?? 'palm' },
        )
        return { projects, activeId: parsed.activeId ?? null }
      }
    }
    const legacy = readStorage(LEGACY_KEY)
    if (legacy) return migrateLegacy(legacy)
  } catch {
    /* unreadable: nothing to copy */
  }
  return null
}

// The board, kept in sync with the server.
//
// Returns [state, dispatch, sync]:
//   state     { projects, activeId }, as before
//   dispatch  same actions as before. The screen updates at once and the
//             change is sent to the server in the background ("optimistic
//             update"). Changes are sent one at a time, in order.
//   sync      { status: 'loading' | 'ready' | 'offline', offlineReason,
//               error, retry, clearError,
//               localBoard, copyLocalBoard, skipLocalBoard,
//               members: { invite, rename, resend, remove, leave, accept },
//               comments: { list, add, edit, remove },
//               refresh }
//             The members and comments functions return a promise that
//             rejects with the server's reason when it says no.
//
// If a save fails, the error is shown and the board is reloaded from the
// server, so the screen never shows changes that weren't saved.
//
// onSessionEnded: called when the server says nobody is logged in any more
// (401), e.g. the session expired. Nothing more is sent after that.
export function useProjects({ onSessionEnded = () => {} } = {}) {
  const [state, setState] = useState({ projects: [], activeId: readStorage(ACTIVE_KEY) })
  const [status, setStatus] = useState('loading')
  // Why the board couldn't be loaded (shown on the 'offline' screen)
  const [offlineReason, setOfflineReason] = useState(null)
  // A save that failed (shown until dismissed)
  const [error, setError] = useState(null)
  const [localBoard, setLocalBoard] = useState(readLocalBoard)

  // The latest state, readable right after a dispatch (React's state updates
  // later), so each change can be sent with exactly what it produced
  const stateRef = useRef(state)
  // The chain of requests: each one starts when the one before has finished
  const queue = useRef(Promise.resolve())
  // Goes up when a save fails, so saves queued before that are dropped
  const round = useRef(0)

  const commit = useCallback((next) => {
    stateRef.current = next
    setState(next)
  }, [])

  const showBoard = useCallback(
    (projects) => {
      commit(reducer(stateRef.current, { type: 'LOADED', projects }))
      setStatus('ready')
    },
    [commit],
  )

  // Not logged in any more: the login screen takes over
  const sessionEndedRef = useRef(onSessionEnded)
  useEffect(() => {
    sessionEndedRef.current = onSessionEnded
  })

  const showOffline = useCallback((err) => {
    if (err.status === 401) return sessionEndedRef.current()
    setError(null)
    setOfflineReason(err.message)
    setStatus('offline')
  }, [])

  // Fetches the board again. Returns the error if it couldn't.
  // quiet: without the loading screen (after a failed save)
  const load = useCallback(
    async ({ quiet = false } = {}) => {
      if (!quiet) setStatus('loading')
      try {
        showBoard(await api.listProjects())
      } catch (err) {
        showOffline(err)
        return err
      }
    },
    [showBoard, showOffline],
  )

  // First load (status already starts as 'loading')
  useEffect(() => {
    api.listProjects().then(showBoard, showOffline)
  }, [showBoard, showOffline])

  useEffect(() => {
    if (state.activeId) writeStorage(ACTIVE_KEY, state.activeId)
  }, [state.activeId])

  // Adds a request to the end of the queue. failMessage starts the error shown
  // if it fails.
  const enqueue = useCallback(
    (send, failMessage = 'Hindi na-save ang iyong pagbabago') => {
      const myRound = round.current
      queue.current = queue.current.then(async () => {
        // An earlier save failed and the board was reloaded since this change
        // was made, so it no longer applies
        if (myRound !== round.current) return
        try {
          const followUp = await send()
          if (followUp) commit(reducer(stateRef.current, followUp))
        } catch (err) {
          round.current++
          if (err.status === 401) return sessionEndedRef.current()
          const offline = await load({ quiet: true })
          if (!offline) setError(`${failMessage}: ${err.message}. Ipinapakita na ngayon ng board ang naka-save.`)
        }
      })
      return queue.current
    },
    [commit, load],
  )

  const dispatch = useCallback(
    (rawAction) => {
      const action = withNewIds(rawAction)
      const before = stateRef.current
      const after = reducer(before, action)
      if (after !== before) commit(after)
      const send = toRequest(action, before, after)
      if (send) enqueue(send)
    },
    [commit, enqueue],
  )

  const remember = () => {
    writeStorage(MOVED_KEY, new Date().toISOString())
    setLocalBoard(null)
  }

  const copyLocalBoard = () => {
    const board = localBoard
    if (!board) return Promise.resolve()
    return enqueue(async () => {
      // The server gives everything new ids, so the first project opens
      const projects = await api.importProjects(board.projects)
      remember()
      return { type: 'LOADED', projects }
    }, 'Hindi nakopya ang board mula sa browser na ito')
  }

  // For changes that can't show on screen before the server agrees (inviting
  // someone, removing them, joining a project): waits its turn after the
  // saves already queued, then applies the action send() returns.
  // Unlike dispatch, a failure is thrown, so the form that asked can say why
  // (e.g. "already invited"); nothing changed, so the board isn't reloaded.
  const ask = useCallback(
    (send) => {
      const run = queue.current.then(async () => {
        const followUp = await send()
        if (followUp) commit(reducer(stateRef.current, followUp))
      })
      queue.current = run.catch(() => {})
      return run.catch((err) => {
        if (err.status === 401) sessionEndedRef.current()
        throw err
      })
    },
    [commit],
  )

  const members = {
    invite: (projectId, email, name = '') =>
      ask(async () => {
        const project = await api.inviteMember(projectId, email, name)
        return { type: 'MEMBERS_SAVED', projectId, members: project.members }
      }),
    // Only for someone who hasn't joined yet
    rename: (projectId, memberId, name) =>
      ask(async () => {
        const project = await api.renameMember(projectId, memberId, name)
        return { type: 'MEMBERS_SAVED', projectId, members: project.members }
      }),
    resend: (projectId, memberId) => ask(() => api.resendInvite(projectId, memberId)),
    remove: (projectId, memberId) =>
      ask(async () => {
        await api.removeMember(projectId, memberId)
        return { type: 'MEMBER_REMOVED', projectId, memberId }
      }),
    leave: (projectId, memberId) =>
      ask(async () => {
        await api.removeMember(projectId, memberId)
        return { type: 'LEFT_PROJECT', projectId }
      }),
    // Joins the project an invite link is for, then opens it
    accept: (token) =>
      ask(async () => {
        const { projectId } = await api.acceptInvite(token)
        return { type: 'LOADED', projects: await api.listProjects(), activeId: projectId }
      }),
  }

  // A card's comments, which aren't part of the board: they are fetched when
  // the card is opened. Each waits for the saves already queued, so a card
  // made a moment ago is on the server before it gets a comment, and keeps
  // the card's comment count on the board up to date. The same functions on
  // every render, so the card window can load comments in an effect.
  const comments = useMemo(
    () => ({
      // Answers the comments, oldest first
      list: async (projectId, cardId) => {
        let list
        await ask(async () => {
          list = await api.listComments(cardId)
          return { type: 'COMMENT_COUNT', projectId, cardId, count: list.length }
        })
        return list
      },
      // Answers the new comment
      add: async (projectId, cardId, body) => {
        let comment
        await ask(async () => {
          comment = await api.addComment(cardId, body)
          return { type: 'COMMENT_COUNT', projectId, cardId, change: 1 }
        })
        return comment
      },
      // Answers the changed comment
      edit: async (commentId, body) => {
        let comment
        await ask(async () => {
          comment = await api.editComment(commentId, body)
        })
        return comment
      },
      remove: (projectId, cardId, commentId) =>
        ask(async () => {
          await api.deleteComment(commentId)
          return { type: 'COMMENT_COUNT', projectId, cardId, change: -1 }
        }),
    }),
    [ask],
  )

  const sync = {
    status,
    offlineReason,
    error,
    retry: () => load(),
    clearError: () => setError(null),
    localBoard,
    copyLocalBoard,
    skipLocalBoard: remember,
    members,
    comments,
    // Loads the board again after the queued saves, e.g. so a new name of
    // the user shows in every project. Rejects if it couldn't.
    refresh: () => ask(async () => ({ type: 'LOADED', projects: await api.listProjects() })),
  }

  return [state, dispatch, sync]
}
