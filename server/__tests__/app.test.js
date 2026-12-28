// Calls the real HTTP API, running on a random free port with a throwaway
// database, the same way the React app does (cookies included).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app.js'
import { openDatabase } from '../db.js'

let db
let server
let base
// A pretend mailer: keeps what would have been emailed
let mailer

beforeEach(async () => {
  db = openDatabase(':memory:')
  mailer = { sendPasswordReset: vi.fn(), sendProjectInvite: vi.fn() }
  server = createApp(db, { mailer, appUrl: 'http://daloy.test/' }).listen(0, 'localhost')
  await new Promise((resolve) => server.once('listening', resolve))
  base = `http://localhost:${server.address().port}/api`
})

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
})

// A pretend browser: remembers the session cookie the server sets and sends
// it back, like a real browser does
function browser() {
  let cookie = null
  return async function call(method, path, body) {
    const headers = {}
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (cookie) headers.Cookie = cookie
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const setCookie = res.headers.getSetCookie()
    for (const c of setCookie) {
      const pair = c.split(';')[0]
      if (pair.startsWith('daloy_session=')) cookie = pair === 'daloy_session=' ? null : pair
    }
    // An image (a profile photo) comes back as its bytes
    const type = res.headers.get('content-type') ?? ''
    if (type.startsWith('image/')) {
      return { status: res.status, body: Buffer.from(await res.arrayBuffer()), headers: res.headers, setCookie }
    }
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie }
  }
}

const PASSWORD = 'correct horse'

async function signedUp(email = 'joana@example.com') {
  const call = browser()
  const res = await call('POST', '/register', { email, password: PASSWORD })
  expect(res.status).toBe(201)
  return call
}

describe('without logging in', () => {
  it('answers the health check', async () => {
    expect(await browser()('GET', '/health')).toMatchObject({ status: 200, body: { ok: true } })
  })

  it.each([
    ['GET', '/me'],
    ['GET', '/projects'],
    ['POST', '/projects', { name: 'X', key: 'X', icon: 'palm' }],
    ['PATCH', '/projects/p1', { name: 'X' }],
    ['DELETE', '/projects/p1'],
    ['PUT', '/projects/p1/columns', { columns: [] }],
    ['POST', '/projects/p1/cards', { title: 'X' }],
    ['PATCH', '/cards/c1', { title: 'X' }],
    ['DELETE', '/cards/c1'],
    ['POST', '/import', { projects: [] }],
    ['POST', '/projects/p1/members', { email: 'a@b.co' }],
    ['POST', '/projects/p1/members/m1/resend'],
    ['DELETE', '/projects/p1/members/m1'],
    ['POST', '/invites/accept', { token: 'x'.repeat(43) }],
    ['PATCH', '/me', { name: 'X' }],
    ['PUT', '/me/photo', { photo: 'data:image/png;base64,AAAA' }],
    ['DELETE', '/me/photo'],
    ['POST', '/me/photo/restore'],
    ['POST', '/me/photo/hide'],
    ['GET', '/photos/k1'],
    ['PATCH', '/projects/p1/members/m1', { name: 'X' }],
    ['GET', '/cards/c1/comments'],
    ['POST', '/cards/c1/comments', { body: 'X' }],
    ['PATCH', '/comments/k1', { body: 'X' }],
    ['DELETE', '/comments/k1'],
  ])('answers 401 to %s %s', async (method, path, body) => {
    expect(await browser()(method, path, body)).toMatchObject({ status: 401, body: { error: 'Mag-log in muna' } })
  })

  it('answers 401 to a made-up session cookie', async () => {
    const res = await fetch(`${base}/projects`, { headers: { Cookie: 'daloy_session=made-up' } })
    expect(res.status).toBe(401)
  })
})

describe('POST /api/register', () => {
  it('makes the account, logs it in with a safe cookie, and starts with no projects', async () => {
    const call = browser()
    const res = await call('POST', '/register', { email: '  Joana@Example.COM ', password: PASSWORD })
    expect(res).toMatchObject({ status: 201, body: { user: { id: expect.any(String), email: 'joana@example.com' } } })

    const [cookie] = res.setCookie
    expect(cookie).toMatch(/^daloy_session=[\w-]{43}/)
    expect(cookie).toMatch(/; HttpOnly/)
    expect(cookie).toMatch(/; SameSite=Lax/)
    expect(cookie).toMatch(/; Path=\/api/)
    expect(cookie).toMatch(/; Max-Age=2592000/) // 30 days
    expect(cookie).not.toMatch(/; Secure/)

    expect(await call('GET', '/me')).toMatchObject({ status: 200, body: { user: res.body.user } })
    expect(await call('GET', '/projects')).toMatchObject({ status: 200, body: [] })
  })

  it('marks the cookie Secure in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      const res = await browser()('POST', '/register', { email: 'joana@example.com', password: PASSWORD })
      expect(res.setCookie[0]).toMatch(/; Secure/)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it.each([
    [{ email: 'joana@example.com', password: 'short' }, 'Dapat hindi bababa sa 8 character ang password'],
    [{ email: 'not-an-email', password: PASSWORD }, 'Maglagay ng email na tulad ng pangalan@example.com'],
    [{ email: '', password: PASSWORD }, 'Ilagay ang iyong email'],
    [{ email: 'joana@example.com' }, 'Ilagay ang iyong password'],
  ])('answers 400 for %j', async (body, error) => {
    const res = await browser()('POST', '/register', body)
    expect(res).toMatchObject({ status: 400, body: { error } })
    expect(res.setCookie).toEqual([])
  })

  it('answers 409 for an email that already has an account, whatever its capitals', async () => {
    await signedUp('joana@example.com')
    expect(await browser()('POST', '/register', { email: 'JOANA@example.com', password: PASSWORD })).toMatchObject({
      status: 409,
      body: { error: 'May account na ang email na ito. Mag-log in na lang?' },
    })
  })
})

describe('POST /api/login', () => {
  beforeEach(async () => {
    await signedUp('joana@example.com')
  })

  it('logs in with the right password', async () => {
    const call = browser()
    const res = await call('POST', '/login', { email: 'Joana@example.com', password: PASSWORD })
    expect(res).toMatchObject({ status: 200, body: { user: { email: 'joana@example.com' } } })
    expect(res.setCookie[0]).toMatch(/; Max-Age=2592000/) // remembered for 30 days by default
    expect((await call('GET', '/me')).status).toBe(200)
  })

  it('with "Tandaan ako" off, gives a cookie the browser forgets when it closes', async () => {
    const call = browser()
    const res = await call('POST', '/login', { email: 'joana@example.com', password: PASSWORD, remember: false })
    expect(res.status).toBe(200)
    expect(res.setCookie[0]).toMatch(/^daloy_session=[\w-]{43}/)
    expect(res.setCookie[0]).not.toMatch(/Max-Age|Expires/)
    expect((await call('GET', '/me')).status).toBe(200)
  })

  it('answers 400 when remember is not true or false', async () => {
    const res = await browser()('POST', '/login', { email: 'joana@example.com', password: PASSWORD, remember: 'yes' })
    expect(res).toMatchObject({ status: 400, body: { error: 'remember must be true or false' } })
    expect(res.setCookie).toEqual([])
  })

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrongPassword = await browser()('POST', '/login', { email: 'joana@example.com', password: 'wrong horse' })
    const unknownEmail = await browser()('POST', '/login', { email: 'nobody@example.com', password: PASSWORD })
    for (const res of [wrongPassword, unknownEmail]) {
      expect(res).toMatchObject({ status: 401, body: { error: 'Mali ang email o password' } })
      expect(res.setCookie).toEqual([])
    }
  })

  it('stops answering after 10 wrong passwords, even to the right one', async () => {
    const call = browser()
    for (let i = 0; i < 10; i++) {
      expect((await call('POST', '/login', { email: 'joana@example.com', password: `guess ${i}` })).status).toBe(401)
    }
    const res = await call('POST', '/login', { email: 'joana@example.com', password: PASSWORD })
    expect(res).toMatchObject({ status: 429, body: { error: 'Masyadong maraming maling password. Subukang muli pagkalipas ng 15 minuto.' } })
  })
})

describe('POST /api/logout', () => {
  it('ends only this session and clears its cookie', async () => {
    const laptop = await signedUp('joana@example.com')
    const phone = browser()
    await phone('POST', '/login', { email: 'joana@example.com', password: PASSWORD })

    const res = await laptop('POST', '/logout')
    expect(res.status).toBe(204)
    expect(res.setCookie[0]).toMatch(/^daloy_session=;.*Expires=Thu, 01 Jan 1970/)
    expect((await laptop('GET', '/projects')).status).toBe(401)
    expect((await phone('GET', '/projects')).status).toBe(200)
  })

  it('is fine when not logged in', async () => {
    expect((await browser()('POST', '/logout')).status).toBe(204)
  })
})

describe('forgot password', () => {
  beforeEach(async () => {
    await signedUp('joana@example.com')
  })

  // The token in the link the last email had
  const emailedToken = () => {
    const { link } = mailer.sendPasswordReset.mock.lastCall[0]
    return link.split('#reset=')[1]
  }

  describe('POST /api/forgot-password', () => {
    it('emails a link to the app with a reset token', async () => {
      const res = await browser()('POST', '/forgot-password', { email: ' Joana@Example.com' })
      expect(res).toMatchObject({ status: 204, body: null })
      expect(mailer.sendPasswordReset).toHaveBeenCalledOnce()
      expect(mailer.sendPasswordReset).toHaveBeenCalledWith({
        to: 'joana@example.com',
        link: expect.stringMatching(/^http:\/\/daloy\.test\/#reset=[\w-]{43}$/),
        minutes: 60,
      })
    })

    it('answers the same for an email without an account, and sends nothing', async () => {
      const res = await browser()('POST', '/forgot-password', { email: 'nobody@example.com' })
      expect(res).toMatchObject({ status: 204, body: null })
      expect(mailer.sendPasswordReset).not.toHaveBeenCalled()
    })

    it('answers 400 for a missing or bad email', async () => {
      expect(await browser()('POST', '/forgot-password', {})).toMatchObject({ status: 400, body: { error: 'Ilagay ang iyong email' } })
      expect((await browser()('POST', '/forgot-password', { email: 'joana' })).status).toBe(400)
    })

    it('still answers 204 when the email could not be sent, and logs why', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        mailer.sendPasswordReset.mockRejectedValue(new Error('mail server down'))
        expect((await browser()('POST', '/forgot-password', { email: 'joana@example.com' })).status).toBe(204)
        await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('Could not send the password reset email:', expect.any(Error)))
      } finally {
        logged.mockRestore()
      }
    })

    it('stops after 5 requests in an hour, with or without an account', async () => {
      const call = browser()
      for (let i = 0; i < 5; i++) {
        expect((await call('POST', '/forgot-password', { email: `person${i}@example.com` })).status).toBe(204)
      }
      expect(await call('POST', '/forgot-password', { email: 'joana@example.com' })).toMatchObject({
        status: 429,
        body: { error: 'Masyadong maraming hiningi na reset email. Subukang muli pagkalipas ng 60 minuto.' },
      })
      expect(mailer.sendPasswordReset).not.toHaveBeenCalled()
    })
  })

  describe('POST /api/reset-password', () => {
    it('sets the new password, logs out other browsers and logs this one in', async () => {
      const laptop = browser()
      await laptop('POST', '/login', { email: 'joana@example.com', password: PASSWORD })
      await browser()('POST', '/forgot-password', { email: 'joana@example.com' })

      const phone = browser()
      const res = await phone('POST', '/reset-password', { token: emailedToken(), password: 'brand new password' })
      expect(res).toMatchObject({ status: 200, body: { user: { email: 'joana@example.com' } } })
      expect(res.setCookie[0]).toMatch(/^daloy_session=[\w-]{43};.*HttpOnly/)
      expect((await phone('GET', '/me')).status).toBe(200)
      expect((await laptop('GET', '/me')).status).toBe(401)

      expect((await browser()('POST', '/login', { email: 'joana@example.com', password: PASSWORD })).status).toBe(401)
      expect((await browser()('POST', '/login', { email: 'joana@example.com', password: 'brand new password' })).status).toBe(200)
    })

    it('answers 400 to a link used a second time', async () => {
      await browser()('POST', '/forgot-password', { email: 'joana@example.com' })
      const token = emailedToken()
      await browser()('POST', '/reset-password', { token, password: 'brand new password' })

      const again = await browser()('POST', '/reset-password', { token, password: 'other password' })
      expect(again).toMatchObject({ status: 400, body: { error: "Hindi na gumagana ang reset link na ito. Humingi ng bago." } })
      expect(again.setCookie).toEqual([])
    })

    it('answers 400 to a made-up token', async () => {
      const res = await browser()('POST', '/reset-password', { token: 'x'.repeat(43), password: 'brand new password' })
      expect(res).toMatchObject({ status: 400, body: { error: "Hindi na gumagana ang reset link na ito. Humingi ng bago." } })
    })

    it('refuses a short password and keeps the link working', async () => {
      await browser()('POST', '/forgot-password', { email: 'joana@example.com' })
      const token = emailedToken()
      expect(await browser()('POST', '/reset-password', { token, password: 'short' })).toMatchObject({
        status: 400,
        body: { error: 'Dapat hindi bababa sa 8 character ang password' },
      })
      expect((await browser()('POST', '/reset-password', { token, password: 'long enough now' })).status).toBe(200)
    })
  })
})

// A logged-in user with two projects
describe('with a logged-in user', () => {
  let call
  let mid
  let cc

  beforeEach(async () => {
    call = await signedUp()
    mid = (await call('POST', '/projects', { name: 'Midnight Plans', key: 'MID', icon: 'kubo' })).body
    for (const [title, status] of [
      ['Design the onboarding screens', 'todo'],
      ['Write release notes', 'todo'],
      ['Set up the CI pipeline', 'doing'],
    ]) {
      await call('POST', `/projects/${mid.id}/cards`, { title, status, labels: ['design'] })
    }
    cc = (await call('POST', '/projects', { name: 'Candy Club', key: 'CC', icon: 'mango' })).body
    await call('POST', `/projects/${cc.id}/cards`, { title: 'Order tulip bulbs' })
    await call('POST', `/projects/${cc.id}/cards`, { title: 'Plan the spring meetup', status: 'doing' })
  })

  const projects = async () => (await call('GET', '/projects')).body

  describe('projects', () => {
    it('lists the projects in the shape the React app uses', async () => {
      const [first] = await projects()
      expect(first).toMatchObject({ name: 'Midnight Plans', key: 'MID', icon: 'kubo', nextNum: 4 })
      expect(first.columns.map((c) => c.title)).toEqual(['To Do', 'In Progress', 'In Review', 'Done'])
      expect(first.cards[first.columns[0].cardIds[0]]).toMatchObject({
        key: 'MID-1',
        title: 'Design the onboarding screens',
        labels: ['design'],
      })
    })

    it('creates a project with 201, and refuses a key already used with 409', async () => {
      const made = await call('POST', '/projects', { name: 'Garden', key: 'GAR', icon: 'palm' })
      expect(made.status).toBe(201)
      expect(made.body).toMatchObject({ name: 'Garden', key: 'GAR', nextNum: 1 })

      const again = await call('POST', '/projects', { name: 'Garden 2', key: 'GAR', icon: 'palm' })
      expect(again).toMatchObject({ status: 409, body: { error: 'Ginagamit na ng ibang proyekto ang susi na GAR' } })
    })

    it('renames a project', async () => {
      const res = await call('PATCH', `/projects/${mid.id}`, { name: 'Night Plans' })
      expect(res.status).toBe(200)
      expect(res.body.name).toBe('Night Plans')
    })

    it('deletes a project with 204, then answers 404 for it', async () => {
      expect(await call('DELETE', `/projects/${mid.id}`)).toMatchObject({ status: 204, body: null })
      expect((await projects()).map((p) => p.key)).toEqual(['CC'])
      expect((await call('PATCH', `/projects/${mid.id}`, { name: 'X' })).status).toBe(404)
      expect((await call('DELETE', `/projects/${mid.id}`)).status).toBe(404)
    })

    it('saves the card order after a drag and drop', async () => {
      const [, candy] = await projects()
      const all = candy.columns.flatMap((c) => c.cardIds)
      const res = await call('PUT', `/projects/${cc.id}/columns`, { columns: [{ id: 'done', cardIds: all }] })
      expect(res.status).toBe(200)
      expect(res.body.columns.find((c) => c.id === 'done').cardIds).toEqual(all)
    })

    it('answers 409 when the drag and drop order is out of date', async () => {
      const res = await call('PUT', `/projects/${cc.id}/columns`, { columns: [{ id: 'todo', cardIds: [] }] })
      expect(res.status).toBe(409)
    })
  })

  describe('cards', () => {
    it('creates a card with the next key', async () => {
      const res = await call('POST', `/projects/${cc.id}/cards`, { title: 'Buy candy', status: 'review' })
      expect(res.status).toBe(201)
      expect(res.body).toMatchObject({ key: 'CC-3', title: 'Buy candy', status: 'review' })
      const [, after] = await projects()
      expect(after.columns.find((c) => c.id === 'review').cardIds).toEqual([res.body.id])
    })

    it('answers 400 with the reason for a bad card, and saves nothing', async () => {
      const res = await call('POST', `/projects/${cc.id}/cards`, { title: 'X', priority: 'urgent' })
      expect(res.status).toBe(400)
      expect(res.body.error).toMatch('priority must be one of')
      expect((await projects())[1].nextNum).toBe(3)
    })

    it('answers 404 when adding a card to a missing project', async () => {
      expect(await call('POST', '/projects/nope/cards', { title: 'X' })).toMatchObject({
        status: 404,
        body: { error: 'Hindi nahanap ang proyekto' },
      })
    })

    it('updates and deletes a card', async () => {
      const [, candy] = await projects()
      const id = candy.columns[0].cardIds[0]
      const updated = await call('PATCH', `/cards/${id}`, { status: 'done', assignee: 'Joana@Example.com' })
      expect(updated.status).toBe(200)
      expect(updated.body).toMatchObject({ status: 'done', assignee: 'joana@example.com' })

      expect((await call('DELETE', `/cards/${id}`)).status).toBe(204)
      expect(await call('PATCH', `/cards/${id}`, { title: 'X' })).toMatchObject({
        status: 404,
        body: { error: 'Hindi nahanap ang card' },
      })
    })

    it('answers 400 when assigning someone who is not in the project, or a name with no email', async () => {
      const [, candy] = await projects()
      const id = candy.columns[0].cardIds[0]
      expect(await call('PATCH', `/cards/${id}`, { assignee: 'mika@example.com' })).toMatchObject({
        status: 400,
        body: { error: 'Hindi kasali sa proyektong ito si mika@example.com. Imbitahan muna siya.' },
      })
      expect((await call('PATCH', `/cards/${id}`, { assignee: 'Mika' })).status).toBe(400)
    })
  })

  describe('sharing a project', () => {
    // Invites the email to Midnight Plans and returns the token from the
    // emailed link
    async function invite(email) {
      mailer.sendProjectInvite.mockClear()
      const res = await call('POST', `/projects/${mid.id}/members`, { email })
      expect(res.status).toBe(201)
      await vi.waitFor(() => expect(mailer.sendProjectInvite).toHaveBeenCalledOnce())
      const { link } = mailer.sendProjectInvite.mock.calls[0][0]
      return link.split('#invite=')[1]
    }

    const midFor = async (who) => (await who('GET', '/projects')).body.find((p) => p.id === mid.id)

    it('emails an invite link and lists the person as pending', async () => {
      const res = await call('POST', `/projects/${mid.id}/members`, { email: ' Mika@Example.com ' })
      expect(res.status).toBe(201)
      expect(res.body.members.map((m) => [m.email, m.role, m.status])).toEqual([
        ['joana@example.com', 'owner', 'joined'],
        ['mika@example.com', 'member', 'pending'],
      ])
      await vi.waitFor(() =>
        expect(mailer.sendProjectInvite).toHaveBeenCalledWith({
          to: 'mika@example.com',
          projectName: 'Midnight Plans',
          invitedBy: 'joana@example.com',
          link: expect.stringMatching(/^http:\/\/daloy\.test\/#invite=[\w-]{43}$/),
        }),
      )
    })

    it('lets the invited person see who invited them before logging in, then join', async () => {
      const token = await invite('mika@example.com')
      expect(await browser()('POST', '/invites/check', { token })).toMatchObject({
        status: 200,
        body: { email: 'mika@example.com', projectName: 'Midnight Plans', invitedBy: 'joana@example.com' },
      })

      const mika = await signedUp('mika@example.com')
      expect((await mika('GET', '/projects')).body).toEqual([])
      expect(await mika('POST', '/invites/accept', { token })).toMatchObject({ status: 200, body: { projectId: mid.id } })

      const shared = await midFor(mika)
      expect(shared).toMatchObject({ name: 'Midnight Plans', role: 'member' })
      expect(Object.keys(shared.cards)).toHaveLength(3)

      // Used up
      expect(await mika('POST', '/invites/accept', { token })).toMatchObject({
        status: 400,
        body: { error: 'Hindi na gumagana ang imbitasyong ito. Humingi ng bagong imbitasyon sa may-ari ng proyekto.' },
      })
      expect((await browser()('POST', '/invites/check', { token })).status).toBe(400)
    })

    it('answers 403 to someone logged in with another email', async () => {
      const token = await invite('mika@example.com')
      const other = await signedUp('someone@example.com')
      const res = await other('POST', '/invites/accept', { token })
      expect(res.status).toBe(403)
      expect(res.body.error).toMatch('Para kay mika@example.com')
    })

    it('lets a member work on cards but not change the project or its members', async () => {
      const token = await invite('mika@example.com')
      const mika = await signedUp('mika@example.com')
      await mika('POST', '/invites/accept', { token })

      const made = await mika('POST', `/projects/${mid.id}/cards`, { title: 'From Mika', assignee: 'joana@example.com' })
      expect(made).toMatchObject({ status: 201, body: { key: 'MID-4', assignee: 'joana@example.com' } })

      for (const [method, path, body] of [
        ['PATCH', `/projects/${mid.id}`, { name: 'Taken' }],
        ['DELETE', `/projects/${mid.id}`],
        ['POST', `/projects/${mid.id}/members`, { email: 'friend@example.com' }],
      ]) {
        expect(await mika(method, path, body)).toMatchObject({
          status: 403,
          body: { error: 'Ang may-ari lang ng proyekto ang makakagawa nito' },
        })
      }
      expect((await projects())[0].name).toBe('Midnight Plans')
    })

    it('can assign a pending invite, and unassigns their cards when they are removed', async () => {
      await invite('mika@example.com')
      const card = (await call('POST', `/projects/${mid.id}/cards`, { title: 'For Mika', assignee: 'mika@example.com' })).body
      expect(card.assignee).toBe('mika@example.com')

      const member = (await midFor(call)).members[1]
      expect(await call('DELETE', `/projects/${mid.id}/members/${member.id}`)).toMatchObject({ status: 204 })
      expect((await midFor(call)).cards[card.id].assignee).toBe('')
      expect((await call('DELETE', `/projects/${mid.id}/members/${member.id}`)).status).toBe(404)
    })

    it('lets a member leave', async () => {
      const token = await invite('mika@example.com')
      const mika = await signedUp('mika@example.com')
      await mika('POST', '/invites/accept', { token })
      const me = (await midFor(mika)).members.find((m) => m.email === 'mika@example.com')
      expect((await mika('DELETE', `/projects/${mid.id}/members/${me.id}`)).status).toBe(204)
      expect((await mika('GET', '/projects')).body).toEqual([])
    })

    it('sends a pending invite again with a new link', async () => {
      const first = await invite('mika@example.com')
      const member = (await midFor(call)).members[1]
      mailer.sendProjectInvite.mockClear()
      expect((await call('POST', `/projects/${mid.id}/members/${member.id}/resend`)).status).toBe(204)
      await vi.waitFor(() => expect(mailer.sendProjectInvite).toHaveBeenCalledOnce())
      const second = mailer.sendProjectInvite.mock.calls[0][0].link.split('#invite=')[1]
      expect(second).not.toBe(first)
      expect((await browser()('POST', '/invites/check', { token: first })).status).toBe(400)
      expect((await browser()('POST', '/invites/check', { token: second })).status).toBe(200)
    })

    it('answers 400 for a bad email, and 409 for someone already invited', async () => {
      expect(await call('POST', `/projects/${mid.id}/members`, { email: '' })).toMatchObject({
        status: 400,
        body: { error: 'Ilagay ang email ng iimbitahan' },
      })
      expect((await call('POST', `/projects/${mid.id}/members`, { email: 'not-an-email' })).status).toBe(400)
      await invite('mika@example.com')
      expect((await call('POST', `/projects/${mid.id}/members`, { email: 'mika@example.com' })).status).toBe(409)
      expect(mailer.sendProjectInvite).toHaveBeenCalledOnce()
    })

    it('shows names: the one given when inviting, then the one the person picks', async () => {
      await call('PATCH', '/me', { name: ' Joana T. ' })
      const res = await call('POST', `/projects/${mid.id}/members`, { email: 'mika@example.com', name: 'Mika' })
      expect(res.body.members.map((m) => m.name)).toEqual(['Joana T.', 'Mika'])

      const member = res.body.members[1]
      const renamed = await call('PATCH', `/projects/${mid.id}/members/${member.id}`, { name: 'Mika S.' })
      expect(renamed.body.members[1].name).toBe('Mika S.')

      const token = mailer.sendProjectInvite.mock.calls[0][0].link.split('#invite=')[1]
      expect((await browser()('POST', '/invites/check', { token })).body).toMatchObject({ name: 'Mika S.', invitedBy: 'Joana T.' })

      const mika = (await browser()('POST', '/register', { email: 'mika@example.com', password: PASSWORD, name: 'Mika Santos' }))
      expect(mika.body.user.name).toBe('Mika Santos')
    })

    it('answers 404 to inviting into a project that is not yours to see', async () => {
      const other = await signedUp('mika@example.com')
      expect((await other('POST', `/projects/${mid.id}/members`, { email: 'x@example.com' })).status).toBe(404)
    })
  })

  describe('comments', () => {
    let cardId
    let mika

    // Mika joins Midnight Plans, whose first card gets the comments
    beforeEach(async () => {
      cardId = (await projects())[0].columns[0].cardIds[0]
      await call('POST', `/projects/${mid.id}/members`, { email: 'mika@example.com' })
      await vi.waitFor(() => expect(mailer.sendProjectInvite).toHaveBeenCalledOnce())
      const token = mailer.sendProjectInvite.mock.calls[0][0].link.split('#invite=')[1]
      mika = await signedUp('mika@example.com')
      await mika('POST', '/invites/accept', { token })
    })

    it('adds a comment with 201, lists it, and counts it on the card', async () => {
      const added = await mika('POST', `/cards/${cardId}/comments`, { body: '  Tapos na ang draft.\nPaki-check. ' })
      expect(added).toMatchObject({
        status: 201,
        body: {
          cardId,
          body: 'Tapos na ang draft.\nPaki-check.',
          editedAt: null,
          author: { email: 'mika@example.com', name: '' },
        },
      })
      expect(new Date(added.body.createdAt).toISOString()).toBe(added.body.createdAt)

      expect(await call('GET', `/cards/${cardId}/comments`)).toMatchObject({ status: 200, body: [added.body] })
      expect((await projects())[0].cards[cardId].commentCount).toBe(1)
    })

    it('lets the author change their comment, and nobody else', async () => {
      const { id } = (await mika('POST', `/cards/${cardId}/comments`, { body: 'Typo' })).body
      expect(await call('PATCH', `/comments/${id}`, { body: 'Hindi akin' })).toMatchObject({
        status: 403,
        body: { error: 'Ang sumulat lang ng komento ang makakapagbago nito' },
      })
      const changed = await mika('PATCH', `/comments/${id}`, { body: 'Ayos na' })
      expect(changed).toMatchObject({ status: 200, body: { id, body: 'Ayos na', editedAt: expect.any(String) } })
    })

    it("lets the owner delete a member's comment, but not a member the owner's", async () => {
      const mine = (await call('POST', `/cards/${cardId}/comments`, { body: 'Sa may-ari' })).body
      const theirs = (await mika('POST', `/cards/${cardId}/comments`, { body: 'Kay Mika' })).body
      expect(await mika('DELETE', `/comments/${mine.id}`)).toMatchObject({
        status: 403,
        body: { error: 'Ang sumulat ng komento o ang may-ari ng proyekto lang ang makakapagbura nito' },
      })
      expect(await call('DELETE', `/comments/${theirs.id}`)).toMatchObject({ status: 204, body: null })
      expect((await call('DELETE', `/comments/${theirs.id}`)).status).toBe(404)
      expect((await call('GET', `/cards/${cardId}/comments`)).body.map((c) => c.body)).toEqual(['Sa may-ari'])
    })

    it('answers 400 for an empty comment, and saves nothing', async () => {
      expect(await call('POST', `/cards/${cardId}/comments`, { body: '  ' })).toMatchObject({
        status: 400,
        body: { error: 'Walang laman ang komento' },
      })
      expect((await call('GET', `/cards/${cardId}/comments`)).body).toEqual([])
    })

    it("answers 404 to someone outside the project, as if the card and comment weren't there", async () => {
      const { id } = (await call('POST', `/cards/${cardId}/comments`, { body: 'Sa amin lang' })).body
      const other = await signedUp('someone@example.com')
      for (const [method, path, body] of [
        ['GET', `/cards/${cardId}/comments`],
        ['POST', `/cards/${cardId}/comments`, { body: 'Sneaky' }],
        ['PATCH', `/comments/${id}`, { body: 'Sneaky' }],
        ['DELETE', `/comments/${id}`],
      ]) {
        expect((await other(method, path, body)).status).toBe(404)
      }
      expect(await other('GET', `/cards/${cardId}/comments`)).toMatchObject({ body: { error: 'Hindi nahanap ang card' } })
      expect(await other('DELETE', `/comments/${id}`)).toMatchObject({ body: { error: 'Hindi nahanap ang komento' } })
      expect((await call('GET', `/cards/${cardId}/comments`)).body.map((c) => c.body)).toEqual(['Sa amin lang'])
    })
  })

  describe('another user', () => {
    it("can't see, change or delete this user's projects and cards", async () => {
      const other = await signedUp('mika@example.com')
      const [card] = Object.values((await projects())[0].cards)

      expect(await other('GET', '/projects')).toMatchObject({ status: 200, body: [] })
      for (const [method, path, body] of [
        ['PATCH', `/projects/${mid.id}`, { name: 'Taken' }],
        ['DELETE', `/projects/${mid.id}`],
        ['PUT', `/projects/${mid.id}/columns`, { columns: [] }],
        ['POST', `/projects/${mid.id}/cards`, { title: 'Sneaky' }],
        ['PATCH', `/cards/${card.id}`, { title: 'Taken' }],
        ['DELETE', `/cards/${card.id}`],
      ]) {
        expect((await other(method, path, body)).status).toBe(404)
      }

      const after = await projects()
      expect(after.map((p) => p.name)).toEqual(['Midnight Plans', 'Candy Club'])
      expect(after[0].cards[card.id].title).toBe(card.title)
      expect(Object.keys(after[0].cards)).toHaveLength(3)
    })

    it('can use the same project key', async () => {
      const other = await signedUp('mika@example.com')
      expect((await other('POST', '/projects', { name: 'Also MID', key: 'MID', icon: 'palm' })).status).toBe(201)
    })
  })

  describe('profile photo', () => {
    // A real 1×1 PNG
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const upload = (photo = `data:image/png;base64,${PNG}`) => call('PUT', '/me/photo', { photo })

    it('is uploaded, served to people in the same project, and shown with the user everywhere', async () => {
      const res = await upload()
      expect(res.status).toBe(200)
      const url = res.body.user.photo
      expect(url).toMatch(/^\/api\/photos\/[0-9a-f-]{36}$/)
      expect((await call('GET', '/me')).body.user.photo).toBe(url)

      const path = url.slice('/api'.length)
      const image = await call('GET', path)
      expect(image.status).toBe(200)
      expect(image.headers.get('content-type')).toBe('image/png')
      expect(image.headers.get('cache-control')).toMatch(/immutable/)
      expect(image.body.equals(Buffer.from(PNG, 'base64'))).toBe(true)

      // Mika joins Midnight Plans: she sees the photo on the owner, and on comments
      const mika = await signedUp('mika@example.com')
      await call('POST', `/projects/${mid.id}/members`, { email: 'mika@example.com' })
      const token = mailer.sendProjectInvite.mock.calls[0][0].link.split('#invite=')[1]
      await mika('POST', '/invites/accept', { token })
      const shared = (await mika('GET', '/projects')).body[0]
      expect(shared.members.map((m) => m.photo)).toEqual([url, ''])
      expect((await mika('GET', path)).status).toBe(200)

      const cardId = (await projects())[0].columns[0].cardIds[0]
      const comment = (await call('POST', `/cards/${cardId}/comments`, { body: 'Hi' })).body
      expect(comment.author.photo).toBe(url)
    })

    it('gets a new address when replaced, and only its owner can still open the old one', async () => {
      const first = (await upload()).body.user.photo
      const { photo: second, previousPhoto } = (await upload()).body.user
      expect(second).not.toBe(first)
      expect(previousPhoto).toBe(first)
      expect((await call('GET', first.slice(4))).status).toBe(200)
      expect((await call('GET', second.slice(4))).status).toBe(200)
      const mika = await signedUp('mika@example.com')
      expect((await mika('GET', first.slice(4))).status).toBe(404)

      // Only one previous photo is kept
      await upload()
      expect((await call('GET', first.slice(4))).status).toBe(404)
    })

    it('swaps with the previous one when restored', async () => {
      const first = (await upload()).body.user.photo
      const second = (await upload()).body.user.photo
      expect(await call('POST', '/me/photo/restore')).toMatchObject({
        status: 200,
        body: { user: { photo: first, previousPhoto: second } },
      })
      expect((await call('GET', '/me')).body.user).toMatchObject({ photo: first, previousPhoto: second })
    })

    it('is kept as the previous one when hidden, and can be restored', async () => {
      const { photo } = (await upload()).body.user
      const hidden = { status: 200, body: { user: { photo: '', previousPhoto: photo } } }
      expect(await call('POST', '/me/photo/hide')).toMatchObject(hidden)
      // Hiding again changes nothing
      expect(await call('POST', '/me/photo/hide')).toMatchObject(hidden)
      expect((await call('POST', '/me/photo/restore')).body.user).toMatchObject({ photo, previousPhoto: '' })
    })

    it('can not be restored without a previous one', async () => {
      const { photo } = (await upload()).body.user
      expect((await call('POST', '/me/photo/restore')).status).toBe(404)
      expect((await call('GET', '/me')).body.user.photo).toBe(photo)
    })

    it('keeps the previous one when the current one is removed, or uploaded after that', async () => {
      const first = (await upload()).body.user.photo
      await upload()
      expect((await call('DELETE', '/me/photo')).body.user).toMatchObject({ photo: '', previousPhoto: first })
      expect((await upload()).body.user.previousPhoto).toBe(first)
      await call('DELETE', '/me/photo')
      expect((await call('POST', '/me/photo/restore')).body.user).toMatchObject({ photo: first, previousPhoto: '' })
    })

    it('is removed', async () => {
      const url = (await upload()).body.user.photo
      expect(await call('DELETE', '/me/photo')).toMatchObject({ status: 200, body: { user: { photo: '' } } })
      expect((await call('GET', url.slice(4))).status).toBe(404)
    })

    it.each([
      ['not a data URL', 'https://example.com/me.png'],
      ['a type that is not allowed', `data:image/svg+xml;base64,${PNG}`],
      ['bytes that are not the image type claimed', `data:image/jpeg;base64,${PNG}`],
      ['text pretending to be a PNG', `data:image/png;base64,${Buffer.from('<script>').toString('base64')}`],
    ])('refuses %s', async (_, photo) => {
      expect(await upload(photo)).toMatchObject({ status: 400, body: { error: 'Larawang JPEG, PNG o WebP lang ang puwede' } })
    })

    it('refuses a photo that is too big', async () => {
      const big = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(301 * 1024)]).toString('base64')
      expect(await upload(`data:image/png;base64,${big}`)).toMatchObject({
        status: 400,
        body: { error: 'Hanggang 300 KB lang ang larawan' },
      })
    })
  })

  describe('POST /api/import', () => {
    it("replaces this user's projects with the ones sent, under new ids", async () => {
      const [, candy] = await projects()
      const res = await call('POST', '/import', { projects: [{ ...candy, name: 'Candy Club (from browser)' }] })
      expect(res.status).toBe(200)
      expect(res.body).toHaveLength(1)
      const [copied] = res.body
      expect(copied).toMatchObject({ name: 'Candy Club (from browser)', key: 'CC', nextNum: 3 })
      expect(copied.id).not.toBe(candy.id)
      expect(Object.values(copied.cards).map((c) => c.title)).toEqual(Object.values(candy.cards).map((c) => c.title))
      expect(await projects()).toEqual(res.body)
    })

    it("leaves other users' projects alone", async () => {
      const other = await signedUp('mika@example.com')
      await other('POST', '/projects', { name: 'Theirs', key: 'TH', icon: 'palm' })
      await call('POST', '/import', { projects: [] })
      expect((await other('GET', '/projects')).body.map((p) => p.name)).toEqual(['Theirs'])
    })

    it('answers 400 and keeps the projects when the board sent is broken', async () => {
      const before = await projects()
      const res = await call('POST', '/import', { projects: [{ ...before[0], cards: null }] })
      expect(res).toMatchObject({ status: 400, body: { error: 'Project "Midnight Plans": cards must be an object' } })
      expect(await projects()).toEqual(before)
    })
  })

  describe('bad requests', () => {
    it('answers 400 for a body that is not valid JSON', async () => {
      expect(await call('POST', '/projects', '{oops')).toMatchObject({
        status: 400,
        body: { error: 'Request body is not valid JSON' },
      })
    })

    it('answers 400 when the body is missing', async () => {
      expect(await call('POST', '/projects')).toMatchObject({
        status: 400,
        body: { error: 'Request body must be a JSON object' },
      })
    })

    it('answers 404 for an unknown API address', async () => {
      expect(await call('GET', '/nothing')).toMatchObject({ status: 404, body: { error: 'Hindi nahanap' } })
    })

    it('answers 500 without details when the server breaks', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
      db.close()
      expect(await call('GET', '/health')).toMatchObject({ status: 200 })
      expect(await call('GET', '/projects')).toMatchObject({
        status: 500,
        body: { error: 'Nagkaproblema sa server' },
      })
      expect(logged).toHaveBeenCalledOnce()
      logged.mockRestore()
    })
  })
})
