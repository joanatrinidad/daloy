// Calls the real HTTP API, running on a random free port with a throwaway
// database, the same way the React app does (cookies included).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app.js'
import { openDatabase } from '../db.js'

let db
let server
let base

beforeEach(async () => {
  db = openDatabase(':memory:')
  server = createApp(db).listen(0, 'localhost')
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
  ])('answers 401 to %s %s', async (method, path, body) => {
    expect(await browser()(method, path, body)).toMatchObject({ status: 401, body: { error: 'Please log in' } })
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
    [{ email: 'joana@example.com', password: 'short' }, 'The password must be at least 8 characters'],
    [{ email: 'not-an-email', password: PASSWORD }, 'Enter an email like name@example.com'],
    [{ email: '', password: PASSWORD }, 'Enter your email'],
    [{ email: 'joana@example.com' }, 'Enter your password'],
  ])('answers 400 for %j', async (body, error) => {
    const res = await browser()('POST', '/register', body)
    expect(res).toMatchObject({ status: 400, body: { error } })
    expect(res.setCookie).toEqual([])
  })

  it('answers 409 for an email that already has an account, whatever its capitals', async () => {
    await signedUp('joana@example.com')
    expect(await browser()('POST', '/register', { email: 'JOANA@example.com', password: PASSWORD })).toMatchObject({
      status: 409,
      body: { error: 'An account with this email already exists. Log in instead?' },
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
    expect((await call('GET', '/me')).status).toBe(200)
  })

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrongPassword = await browser()('POST', '/login', { email: 'joana@example.com', password: 'wrong horse' })
    const unknownEmail = await browser()('POST', '/login', { email: 'nobody@example.com', password: PASSWORD })
    for (const res of [wrongPassword, unknownEmail]) {
      expect(res).toMatchObject({ status: 401, body: { error: 'Wrong email or password' } })
      expect(res.setCookie).toEqual([])
    }
  })

  it('stops answering after 10 wrong passwords, even to the right one', async () => {
    const call = browser()
    for (let i = 0; i < 10; i++) {
      expect((await call('POST', '/login', { email: 'joana@example.com', password: `guess ${i}` })).status).toBe(401)
    }
    const res = await call('POST', '/login', { email: 'joana@example.com', password: PASSWORD })
    expect(res).toMatchObject({ status: 429, body: { error: 'Too many wrong passwords. Try again in 15 minutes.' } })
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
      expect(again).toMatchObject({ status: 409, body: { error: 'The key GAR is already used by another project' } })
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
        body: { error: 'Project not found' },
      })
    })

    it('updates and deletes a card', async () => {
      const [, candy] = await projects()
      const id = candy.columns[0].cardIds[0]
      const updated = await call('PATCH', `/cards/${id}`, { status: 'done', assignee: 'Joana' })
      expect(updated.status).toBe(200)
      expect(updated.body).toMatchObject({ status: 'done', assignee: 'Joana' })

      expect((await call('DELETE', `/cards/${id}`)).status).toBe(204)
      expect(await call('PATCH', `/cards/${id}`, { title: 'X' })).toMatchObject({
        status: 404,
        body: { error: 'Card not found' },
      })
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
      expect(await call('GET', '/nothing')).toMatchObject({ status: 404, body: { error: 'Not found' } })
    })

    it('answers 500 without details when the server breaks', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
      db.close()
      expect(await call('GET', '/health')).toMatchObject({ status: 200 })
      expect(await call('GET', '/projects')).toMatchObject({
        status: 500,
        body: { error: 'Something went wrong on the server' },
      })
      expect(logged).toHaveBeenCalledOnce()
      logged.mockRestore()
    })
  })
})
