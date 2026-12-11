// Calls the real HTTP API, running on a random free port with a throwaway
// database, the same way the React app will.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app.js'
import { openDatabase } from '../db.js'
import { seedOnFirstRun } from '../seed.js'

let db
let server
let base

beforeEach(async () => {
  db = openDatabase(':memory:')
  seedOnFirstRun(db)
  server = createApp(db).listen(0, 'localhost')
  await new Promise((resolve) => server.once('listening', resolve))
  base = `http://localhost:${server.address().port}/api`
})

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
})

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

const projects = async () => (await call('GET', '/projects')).body

describe('GET /api/health', () => {
  it('says the server is up', async () => {
    expect(await call('GET', '/health')).toEqual({ status: 200, body: { ok: true } })
  })
})

describe('projects', () => {
  it('lists the projects in the shape the React app uses', async () => {
    const [mid] = await projects()
    expect(mid).toMatchObject({ name: 'Midnight Plans', key: 'MID', icon: 'kubo', nextNum: 8 })
    expect(mid.columns.map((c) => c.title)).toEqual(['To Do', 'In Progress', 'In Review', 'Done'])
    const first = mid.cards[mid.columns[0].cardIds[0]]
    expect(first).toMatchObject({ key: 'MID-1', title: 'Design the onboarding screens', labels: ['design'] })
  })

  it('creates a project with 201, and refuses a taken key with 409', async () => {
    const made = await call('POST', '/projects', { name: 'Garden', key: 'GAR', icon: 'palm' })
    expect(made.status).toBe(201)
    expect(made.body).toMatchObject({ name: 'Garden', key: 'GAR', nextNum: 1 })

    const again = await call('POST', '/projects', { name: 'Garden 2', key: 'GAR', icon: 'palm' })
    expect(again).toEqual({ status: 409, body: { error: 'The key GAR is already used by another project' } })
  })

  it('renames a project', async () => {
    const [mid] = await projects()
    const res = await call('PATCH', `/projects/${mid.id}`, { name: 'Night Plans' })
    expect(res.status).toBe(200)
    expect(res.body.name).toBe('Night Plans')
  })

  it('deletes a project with 204, then answers 404 for it', async () => {
    const [mid] = await projects()
    expect(await call('DELETE', `/projects/${mid.id}`)).toEqual({ status: 204, body: null })
    expect((await projects()).map((p) => p.key)).toEqual(['CC'])
    expect((await call('PATCH', `/projects/${mid.id}`, { name: 'X' })).status).toBe(404)
    expect((await call('DELETE', `/projects/${mid.id}`)).status).toBe(404)
  })

  it('saves the card order after a drag and drop', async () => {
    const [, cc] = await projects()
    const all = cc.columns.flatMap((c) => c.cardIds)
    const res = await call('PUT', `/projects/${cc.id}/columns`, { columns: [{ id: 'done', cardIds: all }] })
    expect(res.status).toBe(200)
    expect(res.body.columns.find((c) => c.id === 'done').cardIds).toEqual(all)
  })

  it('answers 409 when the drag and drop order is out of date', async () => {
    const [, cc] = await projects()
    const res = await call('PUT', `/projects/${cc.id}/columns`, { columns: [{ id: 'todo', cardIds: [] }] })
    expect(res.status).toBe(409)
  })
})

describe('cards', () => {
  it('creates a card with the next key', async () => {
    const [, cc] = await projects()
    const res = await call('POST', `/projects/${cc.id}/cards`, { title: 'Buy candy', status: 'review' })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ key: 'CC-3', title: 'Buy candy', status: 'review' })
    const [, after] = await projects()
    expect(after.columns.find((c) => c.id === 'review').cardIds).toEqual([res.body.id])
  })

  it('answers 400 with the reason for a bad card, and saves nothing', async () => {
    const [, cc] = await projects()
    const res = await call('POST', `/projects/${cc.id}/cards`, { title: 'X', priority: 'urgent' })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch('priority must be one of')
    expect((await projects())[1].nextNum).toBe(3)
  })

  it('answers 404 when adding a card to a missing project', async () => {
    expect(await call('POST', '/projects/nope/cards', { title: 'X' })).toEqual({
      status: 404,
      body: { error: 'Project not found' },
    })
  })

  it('updates and deletes a card', async () => {
    const [, cc] = await projects()
    const id = cc.columns[0].cardIds[0]
    const updated = await call('PATCH', `/cards/${id}`, { status: 'done', assignee: 'Joana' })
    expect(updated.status).toBe(200)
    expect(updated.body).toMatchObject({ status: 'done', assignee: 'Joana' })

    expect((await call('DELETE', `/cards/${id}`)).status).toBe(204)
    expect(await call('PATCH', `/cards/${id}`, { title: 'X' })).toEqual({
      status: 404,
      body: { error: 'Card not found' },
    })
  })
})

describe('POST /api/import', () => {
  it('replaces the projects with the ones sent, in the same shape it lists them', async () => {
    const before = await projects()
    const [cc] = before.slice(1)
    const renamed = { ...cc, name: 'Candy Club (from browser)' }
    const res = await call('POST', '/import', { projects: [renamed] })
    expect(res.status).toBe(200)
    expect(res.body).toEqual([{ ...cc, name: 'Candy Club (from browser)' }])
    expect(await projects()).toEqual(res.body)
  })

  it('answers 400 and keeps the projects when the board sent is broken', async () => {
    const before = await projects()
    const res = await call('POST', '/import', { projects: [{ ...before[0], cards: null }] })
    expect(res).toEqual({ status: 400, body: { error: 'Project "Midnight Plans": cards must be an object' } })
    expect(await projects()).toEqual(before)
  })
})

describe('bad requests', () => {
  it('answers 400 for a body that is not valid JSON', async () => {
    expect(await call('POST', '/projects', '{oops')).toEqual({
      status: 400,
      body: { error: 'Request body is not valid JSON' },
    })
  })

  it('answers 400 when the body is missing', async () => {
    const res = await call('POST', '/projects')
    expect(res).toEqual({ status: 400, body: { error: 'Request body must be a JSON object' } })
  })

  it('answers 404 for an unknown API address', async () => {
    expect(await call('GET', '/nothing')).toEqual({ status: 404, body: { error: 'Not found' } })
  })

  it('answers 500 without details when the server breaks', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.close()
    expect(await call('GET', '/projects')).toEqual({
      status: 500,
      body: { error: 'Something went wrong on the server' },
    })
    expect(logged).toHaveBeenCalledOnce()
    logged.mockRestore()
  })
})
