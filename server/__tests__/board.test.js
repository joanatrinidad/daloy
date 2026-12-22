import { beforeEach, describe, expect, it } from 'vitest'
import {
  createCard,
  createProject,
  deleteCard,
  deleteProject,
  getCard,
  getProject,
  listProjects,
  replaceAllProjects,
  saveColumns,
  updateCard,
  updateProject,
} from '../board.js'
import { openDatabase, transaction } from '../db.js'
import { HttpError } from '../errors.js'

let db
let project
// Two accounts: ME owns `project`, OTHER is someone else
const ME = 'user-me'
const OTHER = 'user-other'

const column = (p, id) => p.columns.find((c) => c.id === id).cardIds
const keysIn = (p, id) => column(p, id).map((cid) => p.cards[cid].key)

function expectConflict(fn) {
  let err
  try {
    fn()
  } catch (e) {
    err = e
  }
  expect(err).toBeInstanceOf(HttpError)
  expect(err.status).toBe(409)
}

function expectBadRequest(fn, message) {
  expect(fn).toThrow(HttpError)
  expect(fn).toThrow(message)
}

beforeEach(() => {
  db = openDatabase(':memory:')
  const addUser = db.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, 'x')")
  addUser.run(ME, 'me@example.com')
  addUser.run(OTHER, 'other@example.com')
  project = createProject(db, ME, { name: 'Midnight Plans', key: 'MID', icon: 'kubo' })
})

describe('projects', () => {
  it('starts a new project with four empty columns, and its owner as the only member', () => {
    expect(project).toMatchObject({ name: 'Midnight Plans', key: 'MID', icon: 'kubo', nextNum: 1, cards: {}, role: 'owner' })
    expect(project.members).toEqual([{ id: null, email: 'me@example.com', name: '', photo: '', role: 'owner', status: 'joined' }])
    expect(project.columns.map((c) => [c.id, c.cardIds.length])).toEqual([
      ['todo', 0],
      ['doing', 0],
      ['review', 0],
      ['done', 0],
    ])
  })

  it('lists projects in the order they were created', () => {
    createProject(db, ME, { name: 'Candy Club', key: 'CC', icon: 'mango' })
    expect(listProjects(db, ME).map((p) => p.key)).toEqual(['MID', 'CC'])
  })

  it('refuses a key the user already uses, or an id that is taken', () => {
    expectConflict(() => createProject(db, ME, { name: 'Other', key: 'MID', icon: 'palm' }))
    expectConflict(() => createProject(db, ME, { id: project.id, name: 'Other', key: 'OTH', icon: 'palm' }))
    expect(listProjects(db, ME)).toHaveLength(1)
  })

  it('updates only the fields given', () => {
    expect(updateProject(db, ME, project.id, { icon: 'palm' })).toMatchObject({ name: 'Midnight Plans', icon: 'palm' })
  })

  it('returns null or false for a project that does not exist', () => {
    expect(getProject(db, ME, 'nope')).toBeNull()
    expect(updateProject(db, ME, 'nope', { name: 'X' })).toBeNull()
    expect(deleteProject(db, ME, 'nope')).toBe(false)
    expect(saveColumns(db, ME, 'nope', [])).toBeNull()
    expect(createCard(db, ME, 'nope', { title: 'X' })).toBeNull()
  })

  it('deletes the cards of a deleted project', () => {
    const card = createCard(db, ME, project.id, { title: 'A' })
    expect(deleteProject(db, ME, project.id)).toBe(true)
    expect(getCard(db, ME, card.id)).toBeNull()
  })
})

describe('createCard', () => {
  it('gives cards the next key and fills in defaults', () => {
    const a = createCard(db, ME, project.id, { title: 'A' })
    const b = createCard(db, ME, project.id, { title: 'B', status: 'doing', labels: ['design'], dueDate: '2026-12-24' })
    expect(a).toMatchObject({
      key: 'MID-1',
      status: 'todo',
      type: 'task',
      priority: 'medium',
      assignee: '',
      dueDate: '',
      labels: [],
    })
    expect(b).toMatchObject({ key: 'MID-2', status: 'doing', labels: ['design'], dueDate: '2026-12-24' })
    expect(getProject(db, ME, project.id).nextNum).toBe(3)
  })

  it('adds cards to the bottom of their column', () => {
    for (const title of ['A', 'B', 'C']) createCard(db, ME, project.id, { title })
    expect(keysIn(getProject(db, ME, project.id), 'todo')).toEqual(['MID-1', 'MID-2', 'MID-3'])
  })

  it('keeps the number count unchanged when the id is already taken', () => {
    const a = createCard(db, ME, project.id, { title: 'A' })
    expectConflict(() => createCard(db, ME, project.id, { id: a.id, title: 'B' }))
    expect(getProject(db, ME, project.id).nextNum).toBe(2)
  })
})

describe('updateCard', () => {
  it('changes only the fields given', () => {
    const a = createCard(db, ME, project.id, { title: 'A', assignee: 'me@example.com', labels: ['x'] })
    expect(updateCard(db, ME, a.id, { priority: 'high' })).toMatchObject({
      title: 'A',
      assignee: 'me@example.com',
      labels: ['x'],
      priority: 'high',
      status: 'todo',
    })
  })

  it('moves a card to the bottom of its new column', () => {
    const a = createCard(db, ME, project.id, { title: 'A' })
    createCard(db, ME, project.id, { title: 'B', status: 'done' })
    updateCard(db, ME, a.id, { status: 'done' })
    const p = getProject(db, ME, project.id)
    expect(keysIn(p, 'todo')).toEqual([])
    expect(keysIn(p, 'done')).toEqual(['MID-2', 'MID-1'])
  })

  it('keeps the place of a card whose status is set to the column it is already in', () => {
    const a = createCard(db, ME, project.id, { title: 'A' })
    createCard(db, ME, project.id, { title: 'B' })
    updateCard(db, ME, a.id, { status: 'todo', title: 'A2' })
    expect(keysIn(getProject(db, ME, project.id), 'todo')).toEqual(['MID-1', 'MID-2'])
  })

  it('only assigns cards to someone in the project', () => {
    const a = createCard(db, ME, project.id, { title: 'A' })
    expectBadRequest(() => updateCard(db, ME, a.id, { assignee: 'other@example.com' }), 'Hindi kasali sa proyektong ito si other@example.com')
    expectBadRequest(() => createCard(db, ME, project.id, { title: 'B', assignee: 'other@example.com' }), 'Hindi kasali')
    expect(getCard(db, ME, a.id).assignee).toBe('')
    expect(getProject(db, ME, project.id).nextNum).toBe(2)
    expect(updateCard(db, ME, a.id, { assignee: '' }).assignee).toBe('')
  })

  it('returns the card unchanged for an empty patch, and null for a missing card', () => {
    const a = createCard(db, ME, project.id, { title: 'A' })
    expect(updateCard(db, ME, a.id, {})).toEqual(a)
    expect(updateCard(db, ME, 'nope', { title: 'X' })).toBeNull()
  })
})

describe('deleteCard', () => {
  it('removes the card from its column', () => {
    const a = createCard(db, ME, project.id, { title: 'A' })
    expect(deleteCard(db, ME, a.id)).toBe(true)
    expect(deleteCard(db, ME, a.id)).toBe(false)
    expect(column(getProject(db, ME, project.id), 'todo')).toEqual([])
  })
})

describe('saveColumns', () => {
  let ids

  beforeEach(() => {
    ids = ['A', 'B', 'C'].map((title) => createCard(db, ME, project.id, { title }).id)
  })

  it('saves the new order and columns of the cards', () => {
    const p = saveColumns(db, ME, project.id, [
      { id: 'todo', cardIds: [ids[2], ids[0]] },
      { id: 'review', cardIds: [ids[1]] },
    ])
    expect(keysIn(p, 'todo')).toEqual(['MID-3', 'MID-1'])
    expect(keysIn(p, 'review')).toEqual(['MID-2'])
    expect(getCard(db, ME, ids[1]).status).toBe('review')
  })

  it.each([
    ['a card is missing', (i) => [i[0], i[1]]],
    ['a card is listed twice', (i) => [i[0], i[1], i[2], i[2]]],
    ['an extra unknown card is included', (i) => [i[0], i[1], i[2], 'stranger']],
    ['a card is swapped for an unknown one', (i) => [i[0], i[1], 'stranger']],
  ])('refuses the order and changes nothing when %s', (_, make) => {
    expectConflict(() => saveColumns(db, ME, project.id, [{ id: 'done', cardIds: make(ids) }]))
    expect(keysIn(getProject(db, ME, project.id), 'todo')).toEqual(['MID-1', 'MID-2', 'MID-3'])
  })

  it('refuses cards that belong to another project', () => {
    const other = createProject(db, ME, { name: 'Candy Club', key: 'CC', icon: 'mango' })
    const theirs = createCard(db, ME, other.id, { title: 'X' })
    expectConflict(() => saveColumns(db, ME, project.id, [{ id: 'todo', cardIds: [ids[0], ids[1], theirs.id] }]))
    expect(getCard(db, ME, theirs.id).status).toBe('todo')
  })
})

describe('accounts', () => {
  let card

  beforeEach(() => {
    card = createCard(db, ME, project.id, { title: 'Mine' })
  })

  it("never shows one user another user's projects or cards", () => {
    createProject(db, OTHER, { name: 'Theirs', key: 'TH', icon: 'palm' })
    expect(listProjects(db, ME).map((p) => p.name)).toEqual(['Midnight Plans'])
    expect(listProjects(db, OTHER).map((p) => p.name)).toEqual(['Theirs'])
    expect(getProject(db, OTHER, project.id)).toBeNull()
    expect(getCard(db, OTHER, card.id)).toBeNull()
  })

  it("treats another user's project and card as not there, and leaves them alone", () => {
    expect(updateProject(db, OTHER, project.id, { name: 'Taken' })).toBeNull()
    expect(createCard(db, OTHER, project.id, { title: 'Sneaky' })).toBeNull()
    expect(saveColumns(db, OTHER, project.id, [{ id: 'done', cardIds: [card.id] }])).toBeNull()
    expect(updateCard(db, OTHER, card.id, { title: 'Taken' })).toBeNull()
    expect(deleteCard(db, OTHER, card.id)).toBe(false)
    expect(deleteProject(db, OTHER, project.id)).toBe(false)

    const mine = getProject(db, ME, project.id)
    expect(mine.name).toBe('Midnight Plans')
    expect(Object.values(mine.cards).map((c) => [c.title, c.key])).toEqual([['Mine', 'MID-1']])
    expect(keysIn(mine, 'todo')).toEqual(['MID-1'])
  })

  it('lets each user use the same project key', () => {
    expect(createProject(db, OTHER, { name: 'Also MID', key: 'MID', icon: 'palm' }).key).toBe('MID')
  })

  it('numbers new projects per user', () => {
    createProject(db, OTHER, { name: 'First of theirs', key: 'F', icon: 'palm' })
    createProject(db, ME, { name: 'Second of mine', key: 'S', icon: 'palm' })
    expect(db.prepare('SELECT key, position FROM projects ORDER BY key').all().map((r) => [r.key, r.position])).toEqual([
      ['F', 0],
      ['MID', 0],
      ['S', 1],
    ])
  })

  it("deletes a user's projects and cards with the user", () => {
    db.prepare('DELETE FROM users WHERE id = ?').run(ME)
    expect(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n).toBe(0)
    expect(db.prepare('SELECT COUNT(*) AS n FROM cards').get().n).toBe(0)
  })
})

describe('transaction', () => {
  it('undoes every change when something fails partway', () => {
    expect(() =>
      transaction(db, () => {
        createCard(db, ME, project.id, { title: 'A' })
        throw new Error('boom')
      }),
    ).toThrow('boom')
    const p = getProject(db, ME, project.id)
    expect(p.cards).toEqual({})
    expect(p.nextNum).toBe(1)
  })
})

describe('replaceAllProjects', () => {
  const card = (key, status, extra = {}) => ({ id: 'ignored', key, title: key, status, ...extra })

  it("replaces only the user's projects, keeping order, keys and numbers", () => {
    createCard(db, ME, project.id, { title: 'Old' })
    const theirs = createProject(db, OTHER, { name: 'Theirs', key: 'TH', icon: 'palm' })
    const projects = replaceAllProjects(db, ME, [
      {
        id: 'ignored',
        name: 'First',
        key: 'FIR',
        icon: 'palm',
        nextNum: 7,
        cards: [card('FIR-2', 'todo', { labels: ['x'], dueDate: '2026-12-20' }), card('FIR-6', 'done'), card('FIR-1', 'todo')],
      },
      { id: 'ignored', name: 'Second', key: 'SEC', icon: 'mango', nextNum: 1, cards: [] },
    ])

    expect(projects.map((p) => p.key)).toEqual(['FIR', 'SEC'])
    expect(getProject(db, ME, project.id)).toBeNull()
    expect(getProject(db, OTHER, theirs.id)).not.toBeNull()
    const [first] = projects
    expect(first.nextNum).toBe(7)
    expect(keysIn(first, 'todo')).toEqual(['FIR-2', 'FIR-1'])
    expect(keysIn(first, 'done')).toEqual(['FIR-6'])
    const fir2 = Object.values(first.cards).find((c) => c.key === 'FIR-2')
    expect(fir2).toMatchObject({ labels: ['x'], dueDate: '2026-12-20', type: 'task', priority: 'medium' })

    // New cards carry on from nextNum
    expect(createCard(db, ME, first.id, { title: 'New' }).key).toBe('FIR-7')
  })

  it("keeps only assignees that are the user's own email, since nobody else is in the copied projects", () => {
    const [copied] = replaceAllProjects(db, ME, [
      {
        id: 'ignored',
        name: 'Names',
        key: 'NAM',
        icon: 'palm',
        nextNum: 4,
        cards: [
          card('NAM-1', 'todo', { assignee: 'Joana' }),
          card('NAM-2', 'todo', { assignee: ' Me@Example.com ' }),
          card('NAM-3', 'todo', { assignee: 'other@example.com' }),
        ],
      },
    ])
    expect(Object.values(copied.cards).map((c) => [c.key, c.assignee])).toEqual([
      ['NAM-1', ''],
      ['NAM-2', 'me@example.com'],
      ['NAM-3', ''],
    ])
  })

  it('gives everything new ids, so the same board can be copied into two accounts', () => {
    const board = [{ id: 'same', name: 'Shared', key: 'SH', icon: 'palm', nextNum: 2, cards: [card('SH-1', 'todo')] }]
    const [mine] = replaceAllProjects(db, ME, board)
    const [theirs] = replaceAllProjects(db, OTHER, board)
    expect(mine.id).not.toBe(theirs.id)
    expect(Object.keys(mine.cards)).not.toEqual(Object.keys(theirs.cards))
    expect(mine.id).not.toBe('same')
  })

  it('keeps the old projects when the new ones cannot be saved', () => {
    expect(() =>
      replaceAllProjects(db, ME, [
        { id: 'a', name: 'A', key: 'AAA', icon: 'palm', nextNum: 1, cards: [] },
        { id: 'b', name: 'B', key: 'AAA', icon: 'palm', nextNum: 1, cards: [] },
      ]),
    ).toThrow()
    expect(listProjects(db, ME).map((p) => p.key)).toEqual(['MID'])
  })
})
