import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCard, createProject, deleteCard, deleteProject, getCard, getProject, listProjects } from '../board.js'
import { AUTHOR_ONLY, AUTHOR_OR_OWNER, addComment, deleteComment, editComment, listComments } from '../comments.js'
import { openDatabase } from '../db.js'
import { HttpError } from '../errors.js'
import { acceptInvite, inviteMember, removeMember } from '../members.js'

let db
let project
let card
// OWNER owns `project`; MIKA and LEA joined it; STRANGER is never invited
const OWNER = { id: 'user-owner', email: 'owner@example.com', name: 'Joana' }
const MIKA = { id: 'user-mika', email: 'mika@example.com', name: 'Mika Santos' }
const LEA = { id: 'user-lea', email: 'lea@example.com', name: '' }
const STRANGER = { id: 'user-stranger', email: 'stranger@example.com', name: '' }

function expectHttpError(fn, status, message) {
  let err
  try {
    fn()
  } catch (e) {
    err = e
  }
  expect(err).toBeInstanceOf(HttpError)
  expect(err.status).toBe(status)
  if (message) expect(err.message).toBe(message)
}

const join = (user) => acceptInvite(db, user, inviteMember(db, OWNER.id, project.id, user.email).mail.token)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T07:00:00Z'))
  db = openDatabase(':memory:')
  const addUser = db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, 'x')")
  for (const u of [OWNER, MIKA, LEA, STRANGER]) addUser.run(u.id, u.email, u.name)
  project = createProject(db, OWNER.id, { name: 'Midnight Plans', key: 'MID', icon: 'kubo' })
  card = createCard(db, OWNER.id, project.id, { title: 'Design the onboarding screens' })
  join(MIKA)
  join(LEA)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('adding and listing comments', () => {
  it('saves a comment with its author and time', () => {
    expect(addComment(db, MIKA.id, card.id, 'Tapos na ang unang draft.')).toEqual({
      id: expect.any(String),
      cardId: card.id,
      body: 'Tapos na ang unang draft.',
      createdAt: '2026-12-18T07:00:00.000Z',
      editedAt: null,
      author: { email: MIKA.email, name: 'Mika Santos', photo: '' },
    })
  })

  it('lists them oldest first, even when written in the same millisecond', () => {
    addComment(db, OWNER.id, card.id, 'Una')
    addComment(db, MIKA.id, card.id, 'Pangalawa')
    vi.setSystemTime(new Date('2026-12-18T08:00:00Z'))
    addComment(db, LEA.id, card.id, 'Pangatlo')
    expect(listComments(db, LEA.id, card.id).map((c) => [c.body, c.author.email])).toEqual([
      ['Una', OWNER.email],
      ['Pangalawa', MIKA.email],
      ['Pangatlo', LEA.email],
    ])
  })

  it('lists an empty card as no comments', () => {
    expect(listComments(db, OWNER.id, card.id)).toEqual([])
  })

  it('treats a card the user cannot open as missing', () => {
    expect(addComment(db, STRANGER.id, card.id, 'Hello')).toBeNull()
    expect(listComments(db, STRANGER.id, card.id)).toBeNull()
    expect(listComments(db, OWNER.id, 'nope')).toBeNull()
    expect(listComments(db, OWNER.id, card.id)).toEqual([])
  })

  it('keeps comments of someone who left the project, and lets them see no more', () => {
    addComment(db, MIKA.id, card.id, 'Bago ako umalis')
    const mikaId = getProject(db, OWNER.id, project.id).members.find((m) => m.email === MIKA.email).id
    removeMember(db, MIKA.id, project.id, mikaId)
    expect(listComments(db, OWNER.id, card.id).map((c) => c.body)).toEqual(['Bago ako umalis'])
    expect(listComments(db, MIKA.id, card.id)).toBeNull()
  })
})

describe('the comment count on cards', () => {
  it('is on every card, from listing projects or reading one card', () => {
    const other = createCard(db, OWNER.id, project.id, { title: 'Other' })
    expect(other.commentCount).toBe(0)
    addComment(db, OWNER.id, card.id, 'Isa')
    addComment(db, MIKA.id, card.id, 'Dalawa')
    const [listed] = listProjects(db, OWNER.id)
    expect(listed.cards[card.id].commentCount).toBe(2)
    expect(listed.cards[other.id].commentCount).toBe(0)
    expect(getCard(db, MIKA.id, card.id).commentCount).toBe(2)
  })
})

describe('editComment', () => {
  it('lets the author change the text, and marks it as changed', () => {
    const comment = addComment(db, MIKA.id, card.id, 'Typo')
    vi.setSystemTime(new Date('2026-12-18T07:05:00Z'))
    expect(editComment(db, MIKA.id, comment.id, 'Ayos na')).toMatchObject({
      body: 'Ayos na',
      createdAt: '2026-12-18T07:00:00.000Z',
      editedAt: '2026-12-18T07:05:00.000Z',
    })
  })

  it('does not mark it as changed when the text is the same', () => {
    const comment = addComment(db, MIKA.id, card.id, 'Pareho')
    expect(editComment(db, MIKA.id, comment.id, 'Pareho').editedAt).toBeNull()
  })

  it("refuses someone else's comment, even the project owner's, with 403", () => {
    const comment = addComment(db, MIKA.id, card.id, 'Akin ito')
    expectHttpError(() => editComment(db, OWNER.id, comment.id, 'Hindi na'), 403, AUTHOR_ONLY)
    expectHttpError(() => editComment(db, LEA.id, comment.id, 'Hindi na'), 403, AUTHOR_ONLY)
    expect(listComments(db, OWNER.id, card.id)[0].body).toBe('Akin ito')
  })

  it('treats a comment the user cannot open as missing', () => {
    const comment = addComment(db, MIKA.id, card.id, 'Akin ito')
    expect(editComment(db, STRANGER.id, comment.id, 'X')).toBeNull()
    expect(editComment(db, MIKA.id, 'nope', 'X')).toBeNull()
  })
})

describe('deleteComment', () => {
  it('lets the author delete their comment', () => {
    const comment = addComment(db, MIKA.id, card.id, 'Mali')
    expect(deleteComment(db, MIKA.id, comment.id)).toBe(true)
    expect(listComments(db, OWNER.id, card.id)).toEqual([])
    expect(deleteComment(db, MIKA.id, comment.id)).toBe(false)
  })

  it("lets the project's owner delete anyone's comment", () => {
    const comment = addComment(db, MIKA.id, card.id, 'Hindi angkop')
    expect(deleteComment(db, OWNER.id, comment.id)).toBe(true)
  })

  it("refuses another member's comment with 403, and a stranger as if it weren't there", () => {
    const comment = addComment(db, MIKA.id, card.id, 'Akin ito')
    expectHttpError(() => deleteComment(db, LEA.id, comment.id), 403, AUTHOR_OR_OWNER)
    expect(deleteComment(db, STRANGER.id, comment.id)).toBe(false)
    expect(listComments(db, OWNER.id, card.id)).toHaveLength(1)
  })

  it('goes with its card, and with the card when its project is deleted', () => {
    addComment(db, MIKA.id, card.id, 'Isa')
    const other = createCard(db, OWNER.id, project.id, { title: 'Other' })
    addComment(db, MIKA.id, other.id, 'Dalawa')
    const count = () => db.prepare('SELECT COUNT(*) AS n FROM card_comments').get().n

    deleteCard(db, OWNER.id, card.id)
    expect(count()).toBe(1)
    deleteProject(db, OWNER.id, project.id)
    expect(count()).toBe(0)
  })
})
