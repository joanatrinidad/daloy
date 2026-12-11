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
import { seedOnFirstRun } from '../seed.js'

let db
let project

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

beforeEach(() => {
  db = openDatabase(':memory:')
  project = createProject(db, { name: 'Midnight Plans', key: 'MID', icon: 'kubo' })
})

describe('projects', () => {
  it('starts a new project with four empty columns', () => {
    expect(project).toMatchObject({ name: 'Midnight Plans', key: 'MID', icon: 'kubo', nextNum: 1, cards: {} })
    expect(project.columns.map((c) => [c.id, c.cardIds.length])).toEqual([
      ['todo', 0],
      ['doing', 0],
      ['review', 0],
      ['done', 0],
    ])
  })

  it('lists projects in the order they were created', () => {
    createProject(db, { name: 'Candy Club', key: 'CC', icon: 'mango' })
    expect(listProjects(db).map((p) => p.key)).toEqual(['MID', 'CC'])
  })

  it('refuses a key or id that is already taken', () => {
    expectConflict(() => createProject(db, { name: 'Other', key: 'MID', icon: 'palm' }))
    expectConflict(() => createProject(db, { id: project.id, name: 'Other', key: 'OTH', icon: 'palm' }))
    expect(listProjects(db)).toHaveLength(1)
  })

  it('updates only the fields given', () => {
    expect(updateProject(db, project.id, { icon: 'palm' })).toMatchObject({ name: 'Midnight Plans', icon: 'palm' })
  })

  it('returns null or false for a project that does not exist', () => {
    expect(getProject(db, 'nope')).toBeNull()
    expect(updateProject(db, 'nope', { name: 'X' })).toBeNull()
    expect(deleteProject(db, 'nope')).toBe(false)
    expect(saveColumns(db, 'nope', [])).toBeNull()
    expect(createCard(db, 'nope', { title: 'X' })).toBeNull()
  })

  it('deletes the cards of a deleted project', () => {
    const card = createCard(db, project.id, { title: 'A' })
    expect(deleteProject(db, project.id)).toBe(true)
    expect(getCard(db, card.id)).toBeNull()
  })
})

describe('createCard', () => {
  it('gives cards the next key and fills in defaults', () => {
    const a = createCard(db, project.id, { title: 'A' })
    const b = createCard(db, project.id, { title: 'B', status: 'doing', labels: ['design'], dueDate: '2026-12-24' })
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
    expect(getProject(db, project.id).nextNum).toBe(3)
  })

  it('adds cards to the bottom of their column', () => {
    for (const title of ['A', 'B', 'C']) createCard(db, project.id, { title })
    expect(keysIn(getProject(db, project.id), 'todo')).toEqual(['MID-1', 'MID-2', 'MID-3'])
  })

  it('keeps the number count unchanged when the id is already taken', () => {
    const a = createCard(db, project.id, { title: 'A' })
    expectConflict(() => createCard(db, project.id, { id: a.id, title: 'B' }))
    expect(getProject(db, project.id).nextNum).toBe(2)
  })
})

describe('updateCard', () => {
  it('changes only the fields given', () => {
    const a = createCard(db, project.id, { title: 'A', assignee: 'Joana', labels: ['x'] })
    expect(updateCard(db, a.id, { priority: 'high' })).toMatchObject({
      title: 'A',
      assignee: 'Joana',
      labels: ['x'],
      priority: 'high',
      status: 'todo',
    })
  })

  it('moves a card to the bottom of its new column', () => {
    const a = createCard(db, project.id, { title: 'A' })
    createCard(db, project.id, { title: 'B', status: 'done' })
    updateCard(db, a.id, { status: 'done' })
    const p = getProject(db, project.id)
    expect(keysIn(p, 'todo')).toEqual([])
    expect(keysIn(p, 'done')).toEqual(['MID-2', 'MID-1'])
  })

  it('keeps the place of a card whose status is set to the column it is already in', () => {
    const a = createCard(db, project.id, { title: 'A' })
    createCard(db, project.id, { title: 'B' })
    updateCard(db, a.id, { status: 'todo', title: 'A2' })
    expect(keysIn(getProject(db, project.id), 'todo')).toEqual(['MID-1', 'MID-2'])
  })

  it('returns the card unchanged for an empty patch, and null for a missing card', () => {
    const a = createCard(db, project.id, { title: 'A' })
    expect(updateCard(db, a.id, {})).toEqual(a)
    expect(updateCard(db, 'nope', { title: 'X' })).toBeNull()
  })
})

describe('deleteCard', () => {
  it('removes the card from its column', () => {
    const a = createCard(db, project.id, { title: 'A' })
    expect(deleteCard(db, a.id)).toBe(true)
    expect(deleteCard(db, a.id)).toBe(false)
    expect(column(getProject(db, project.id), 'todo')).toEqual([])
  })
})

describe('saveColumns', () => {
  let ids

  beforeEach(() => {
    ids = ['A', 'B', 'C'].map((title) => createCard(db, project.id, { title }).id)
  })

  it('saves the new order and columns of the cards', () => {
    const p = saveColumns(db, project.id, [
      { id: 'todo', cardIds: [ids[2], ids[0]] },
      { id: 'review', cardIds: [ids[1]] },
    ])
    expect(keysIn(p, 'todo')).toEqual(['MID-3', 'MID-1'])
    expect(keysIn(p, 'review')).toEqual(['MID-2'])
    expect(getCard(db, ids[1]).status).toBe('review')
  })

  it.each([
    ['a card is missing', (i) => [i[0], i[1]]],
    ['a card is listed twice', (i) => [i[0], i[1], i[2], i[2]]],
    ['an extra unknown card is included', (i) => [i[0], i[1], i[2], 'stranger']],
    ['a card is swapped for an unknown one', (i) => [i[0], i[1], 'stranger']],
  ])('refuses the order and changes nothing when %s', (_, make) => {
    expectConflict(() => saveColumns(db, project.id, [{ id: 'done', cardIds: make(ids) }]))
    expect(keysIn(getProject(db, project.id), 'todo')).toEqual(['MID-1', 'MID-2', 'MID-3'])
  })

  it('refuses cards that belong to another project', () => {
    const other = createProject(db, { name: 'Candy Club', key: 'CC', icon: 'mango' })
    const theirs = createCard(db, other.id, { title: 'X' })
    expectConflict(() => saveColumns(db, project.id, [{ id: 'todo', cardIds: [ids[0], ids[1], theirs.id] }]))
    expect(getCard(db, theirs.id).status).toBe('todo')
  })
})

describe('transaction', () => {
  it('undoes every change when something fails partway', () => {
    expect(() =>
      transaction(db, () => {
        createCard(db, project.id, { title: 'A' })
        throw new Error('boom')
      }),
    ).toThrow('boom')
    const p = getProject(db, project.id)
    expect(p.cards).toEqual({})
    expect(p.nextNum).toBe(1)
  })
})

describe('seedOnFirstRun', () => {
  it('adds the demo projects to a new database only once', () => {
    const fresh = openDatabase(':memory:')
    expect(seedOnFirstRun(fresh)).toBe(true)
    const projects = listProjects(fresh)
    expect(projects.map((p) => [p.key, Object.keys(p.cards).length])).toEqual([
      ['MID', 7],
      ['CC', 2],
    ])
    expect(keysIn(projects[0], 'doing')).toEqual(['MID-4', 'MID-5'])

    for (const p of projects) deleteProject(fresh, p.id)
    expect(seedOnFirstRun(fresh)).toBe(false)
    expect(listProjects(fresh)).toEqual([])
  })
})

describe('replaceAllProjects', () => {
  const card = (id, key, status, extra = {}) => ({ id, key, title: key, status, ...extra })
  const ID = (n) => `00000000-0000-4000-8000-00000000000${n}`

  it('replaces every project and card, keeping order, keys and numbers', () => {
    createCard(db, project.id, { title: 'Old' })
    const projects = replaceAllProjects(db, [
      {
        id: ID(1),
        name: 'First',
        key: 'FIR',
        icon: 'palm',
        nextNum: 7,
        cards: [
          card(ID(3), 'FIR-2', 'todo', { labels: ['x'], dueDate: '2026-12-20' }),
          card(ID(4), 'FIR-6', 'done'),
          card(ID(5), 'FIR-1', 'todo'),
        ],
      },
      { id: ID(2), name: 'Second', key: 'SEC', icon: 'mango', nextNum: 1, cards: [] },
    ])

    expect(projects.map((p) => p.key)).toEqual(['FIR', 'SEC'])
    expect(getProject(db, project.id)).toBeNull()
    const [first] = projects
    expect(first.nextNum).toBe(7)
    expect(keysIn(first, 'todo')).toEqual(['FIR-2', 'FIR-1'])
    expect(keysIn(first, 'done')).toEqual(['FIR-6'])
    expect(first.cards[ID(3)]).toMatchObject({ labels: ['x'], dueDate: '2026-12-20', type: 'task', priority: 'medium' })

    // New cards carry on from nextNum
    expect(createCard(db, ID(1), { title: 'New' }).key).toBe('FIR-7')
  })

  it('keeps the old projects when the new ones cannot be saved', () => {
    expect(() =>
      replaceAllProjects(db, [
        { id: ID(1), name: 'A', key: 'AAA', icon: 'palm', nextNum: 1, cards: [] },
        { id: ID(1), name: 'B', key: 'BBB', icon: 'palm', nextNum: 1, cards: [] },
      ]),
    ).toThrow()
    expect(listProjects(db).map((p) => p.key)).toEqual(['MID'])
  })
})
