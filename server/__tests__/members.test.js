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
import { openDatabase } from '../db.js'
import { HttpError } from '../errors.js'
import { MAX_MEMBERS, acceptInvite, findInvite, inviteMember, removeMember, renameInvite, resendInvite } from '../members.js'

let db
let project
// OWNER owns `project`; MIKA gets invited; STRANGER is never invited
const OWNER = { id: 'user-owner', email: 'owner@example.com' }
const MIKA = { id: 'user-mika', email: 'mika@example.com' }
const STRANGER = { id: 'user-stranger', email: 'stranger@example.com' }

function expectHttpError(fn, status, message) {
  let err
  try {
    fn()
  } catch (e) {
    err = e
  }
  expect(err).toBeInstanceOf(HttpError)
  expect(err.status).toBe(status)
  if (message) expect(err.message).toContain(message)
}

const memberOf = (p, email) => p.members.find((m) => m.email === email)

// Invites MIKA and returns the invite link's token
function inviteMika() {
  return inviteMember(db, OWNER.id, project.id, MIKA.email).mail.token
}

beforeEach(() => {
  db = openDatabase(':memory:')
  const addUser = db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, 'x')")
  for (const u of [OWNER, MIKA, STRANGER]) addUser.run(u.id, u.email, u === OWNER ? 'Joana' : '')
  project = createProject(db, OWNER.id, { name: 'Midnight Plans', key: 'MID', icon: 'kubo' })
})

describe('inviteMember', () => {
  it('adds the email as a pending member and returns what to email', () => {
    const { project: after, mail } = inviteMember(db, OWNER.id, project.id, MIKA.email)
    expect(after.members).toEqual([
      { id: null, email: OWNER.email, name: 'Joana', photo: '', role: 'owner', status: 'joined' },
      { id: expect.any(String), email: MIKA.email, name: '', photo: '', role: 'member', status: 'pending' },
    ])
    expect(mail).toEqual({
      to: MIKA.email,
      token: expect.stringMatching(/^[\w-]{43}$/),
      projectName: 'Midnight Plans',
      invitedBy: 'Joana',
    })
  })

  it('keeps the name it was invited with until they join and use their own', () => {
    const { project: after, mail } = inviteMember(db, OWNER.id, project.id, MIKA.email, 'Mika S.')
    expect(memberOf(after, MIKA.email).name).toBe('Mika S.')

    acceptInvite(db, MIKA, mail.token)
    // Mika has no name of her own yet, so the invite's stays
    expect(memberOf(getProject(db, OWNER.id, project.id), MIKA.email).name).toBe('Mika S.')
    db.prepare("UPDATE users SET name = 'Mika Santos' WHERE id = ?").run(MIKA.id)
    expect(memberOf(getProject(db, OWNER.id, project.id), MIKA.email).name).toBe('Mika Santos')
  })

  it('lets the owner rename someone who has not joined yet', () => {
    const { project: after } = inviteMember(db, OWNER.id, project.id, 'new@example.com')
    const id = memberOf(after, 'new@example.com').id
    expect(memberOf(renameInvite(db, OWNER.id, project.id, id, 'Ana'), 'new@example.com').name).toBe('Ana')
    expect(renameInvite(db, STRANGER.id, project.id, id, 'X')).toBeNull()
    expect(renameInvite(db, OWNER.id, project.id, 'nope', 'X')).toBeNull()

    acceptInvite(db, MIKA, inviteMika())
    const mikaId = memberOf(getProject(db, OWNER.id, project.id), MIKA.email).id
    expectHttpError(() => renameInvite(db, OWNER.id, project.id, mikaId, 'X'), 409)
    expectHttpError(() => renameInvite(db, MIKA.id, project.id, id, 'X'), 403)
  })

  it('stores only a hash of the link token', () => {
    const token = inviteMika()
    const stored = db.prepare('SELECT token_hash FROM project_members').get().token_hash
    expect(stored).not.toBe(token)
  })

  it('works for an email that has no account yet', () => {
    const { project: after } = inviteMember(db, OWNER.id, project.id, 'new@example.com')
    expect(memberOf(after, 'new@example.com').status).toBe('pending')
  })

  it("does not let a pending invite open the project, even with an account under that email", () => {
    inviteMika()
    expect(listProjects(db, MIKA.id)).toEqual([])
    expect(getProject(db, MIKA.id, project.id)).toBeNull()
  })

  it('refuses the owner, and someone already invited or joined', () => {
    expectHttpError(() => inviteMember(db, OWNER.id, project.id, OWNER.email), 400, 'may-ari')
    const token = inviteMika()
    expectHttpError(() => inviteMember(db, OWNER.id, project.id, MIKA.email), 409, 'Naimbitahan na')
    acceptInvite(db, MIKA, token)
    expectHttpError(() => inviteMember(db, OWNER.id, project.id, MIKA.email), 409, 'Kasali na')
  })

  it(`stops at ${MAX_MEMBERS} members`, () => {
    for (let i = 0; i < MAX_MEMBERS; i++) inviteMember(db, OWNER.id, project.id, `p${i}@example.com`)
    expectHttpError(() => inviteMember(db, OWNER.id, project.id, 'one-more@example.com'), 400, String(MAX_MEMBERS))
  })

  it('is for the owner only: null for a stranger, 403 for a member', () => {
    expect(inviteMember(db, STRANGER.id, project.id, 'x@example.com')).toBeNull()
    acceptInvite(db, MIKA, inviteMika())
    expectHttpError(() => inviteMember(db, MIKA.id, project.id, 'x@example.com'), 403)
  })
})

describe('accepting an invite', () => {
  it('tells what the link is for, before logging in', () => {
    expect(findInvite(db, inviteMika())).toEqual({ email: MIKA.email, name: '', projectName: 'Midnight Plans', invitedBy: 'Joana' })
    expect(findInvite(db, 'x'.repeat(43))).toBeNull()
  })

  it('lets the invited person into the project, after their own projects', () => {
    createProject(db, MIKA.id, { name: 'Mine', key: 'MID', icon: 'palm' })
    expect(acceptInvite(db, MIKA, inviteMika())).toEqual({ projectId: project.id })

    const projects = listProjects(db, MIKA.id)
    expect(projects.map((p) => [p.name, p.role])).toEqual([
      ['Mine', 'owner'],
      ['Midnight Plans', 'member'],
    ])
    expect(memberOf(projects[1], MIKA.email).status).toBe('joined')
    expect(getProject(db, OWNER.id, project.id).role).toBe('owner')
  })

  it('works only once', () => {
    const token = inviteMika()
    acceptInvite(db, MIKA, token)
    expect(acceptInvite(db, MIKA, token)).toBeNull()
    expect(findInvite(db, token)).toBeNull()
  })

  it('refuses someone logged in with another email, and keeps the invite', () => {
    const token = inviteMika()
    expectHttpError(() => acceptInvite(db, STRANGER, token), 403, `Para kay ${MIKA.email}`)
    expect(listProjects(db, STRANGER.id)).toEqual([])
    expect(acceptInvite(db, MIKA, token)).toEqual({ projectId: project.id })
  })

  it('stops the old link working when the invite is sent again', () => {
    const first = inviteMika()
    const memberId = memberOf(getProject(db, OWNER.id, project.id), MIKA.email).id
    const again = resendInvite(db, OWNER.id, project.id, memberId)
    expect(again).toMatchObject({ to: MIKA.email, projectName: 'Midnight Plans' })
    expect(again.token).not.toBe(first)
    expect(acceptInvite(db, MIKA, first)).toBeNull()
    expect(acceptInvite(db, MIKA, again.token)).toEqual({ projectId: project.id })
  })

  it("won't send again to someone who joined, or for a stranger", () => {
    acceptInvite(db, MIKA, inviteMika())
    const memberId = memberOf(getProject(db, OWNER.id, project.id), MIKA.email).id
    expectHttpError(() => resendInvite(db, OWNER.id, project.id, memberId), 409)
    expect(resendInvite(db, STRANGER.id, project.id, memberId)).toBeNull()
    expect(resendInvite(db, OWNER.id, project.id, 'nope')).toBeNull()
  })
})

describe('what a member may do', () => {
  let card

  beforeEach(() => {
    card = createCard(db, OWNER.id, project.id, { title: 'Owner made this' })
    acceptInvite(db, MIKA, inviteMika())
  })

  it('works on the cards: add, change, move, reorder and delete', () => {
    const mine = createCard(db, MIKA.id, project.id, { title: 'Mika made this', assignee: MIKA.email })
    expect(mine.key).toBe('MID-2')
    expect(updateCard(db, MIKA.id, card.id, { title: 'Changed', assignee: OWNER.email })).toMatchObject({ title: 'Changed', assignee: OWNER.email })
    expect(saveColumns(db, MIKA.id, project.id, [{ id: 'done', cardIds: [mine.id, card.id] }]).columns[3].cardIds).toEqual([mine.id, card.id])
    expect(deleteCard(db, MIKA.id, mine.id)).toBe(true)
    expect(getCard(db, OWNER.id, card.id).title).toBe('Changed')
  })

  it("can't rename or delete the project", () => {
    expectHttpError(() => updateProject(db, MIKA.id, project.id, { name: 'Mine now' }), 403)
    expectHttpError(() => deleteProject(db, MIKA.id, project.id), 403)
    expect(getProject(db, OWNER.id, project.id).name).toBe('Midnight Plans')
  })

  it("keeps the owner's own projects when copying a browser board into the member's account", () => {
    replaceAllProjects(db, MIKA.id, [])
    expect(getProject(db, OWNER.id, project.id)).not.toBeNull()
    expect(listProjects(db, MIKA.id).map((p) => p.name)).toEqual(['Midnight Plans'])
  })
})

describe('assigning cards', () => {
  it('can go to a pending invite straight away', () => {
    inviteMember(db, OWNER.id, project.id, 'new@example.com')
    expect(createCard(db, OWNER.id, project.id, { title: 'A', assignee: 'new@example.com' }).assignee).toBe('new@example.com')
  })

  it("can't go to someone outside the project", () => {
    expectHttpError(() => createCard(db, OWNER.id, project.id, { title: 'A', assignee: STRANGER.email }), 400, 'Imbitahan muna')
  })
})

describe('removeMember', () => {
  let memberId
  let card

  beforeEach(() => {
    acceptInvite(db, MIKA, inviteMika())
    memberId = memberOf(getProject(db, OWNER.id, project.id), MIKA.email).id
    card = createCard(db, OWNER.id, project.id, { title: 'For Mika', assignee: MIKA.email })
  })

  it("lets the owner remove someone, who loses the project, and unassigns their cards", () => {
    expect(removeMember(db, OWNER.id, project.id, memberId)).toBe(true)
    expect(listProjects(db, MIKA.id)).toEqual([])
    expect(getCard(db, OWNER.id, card.id).assignee).toBe('')
    expect(getProject(db, OWNER.id, project.id).members).toHaveLength(1)
    expect(removeMember(db, OWNER.id, project.id, memberId)).toBe(false)
  })

  it('lets a member leave, but not remove anyone else', () => {
    const other = inviteMember(db, OWNER.id, project.id, 'new@example.com').project
    expectHttpError(() => removeMember(db, MIKA.id, project.id, memberOf(other, 'new@example.com').id), 403)
    expect(removeMember(db, MIKA.id, project.id, memberId)).toBe(true)
    expect(getProject(db, MIKA.id, project.id)).toBeNull()
  })

  it('takes back a pending invite, so its link stops working', () => {
    const { project: after, mail } = inviteMember(db, OWNER.id, project.id, 'new@example.com')
    removeMember(db, OWNER.id, project.id, memberOf(after, 'new@example.com').id)
    expect(findInvite(db, mail.token)).toBeNull()
  })

  it('treats a stranger as if the project was not there', () => {
    expect(removeMember(db, STRANGER.id, project.id, memberId)).toBe(false)
    expect(memberOf(getProject(db, OWNER.id, project.id), MIKA.email)).toBeDefined()
  })

  it('goes with the project when it is deleted', () => {
    deleteProject(db, OWNER.id, project.id)
    expect(db.prepare('SELECT COUNT(*) AS n FROM project_members').get().n).toBe(0)
  })
})
