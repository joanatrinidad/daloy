import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../api'

let fetchMock

const reply = (status, body) =>
  new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status })

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function failure(promise) {
  try {
    await promise
  } catch (err) {
    return err
  }
  throw new Error('expected the request to fail')
}

describe('api', () => {
  it('returns the JSON the server sends', async () => {
    fetchMock.mockResolvedValue(reply(200, [{ id: 'p1' }]))
    expect(await api.listProjects()).toEqual([{ id: 'p1' }])
    expect(fetchMock).toHaveBeenCalledWith('/api/projects', { method: 'GET', headers: undefined, body: undefined })
  })

  it('sends a JSON body with its content type', async () => {
    fetchMock.mockResolvedValue(reply(201, { id: 'c1', key: 'MID-1' }))
    await api.createCard('p 1', { title: 'Hi' })
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p%201/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"title":"Hi"}',
    })
  })

  it.each([
    ['updateProject', ['p1', { name: 'X' }], 'PATCH', '/api/projects/p1', { name: 'X' }],
    ['deleteProject', ['p1'], 'DELETE', '/api/projects/p1', undefined],
    ['saveColumns', ['p1', [{ id: 'todo', cardIds: [] }]], 'PUT', '/api/projects/p1/columns', { columns: [{ id: 'todo', cardIds: [] }] }],
    ['updateCard', ['c1', { title: 'X' }], 'PATCH', '/api/cards/c1', { title: 'X' }],
    ['deleteCard', ['c1'], 'DELETE', '/api/cards/c1', undefined],
    ['importProjects', [[{ id: 'p1' }]], 'POST', '/api/import', { projects: [{ id: 'p1' }] }],
    ['createProject', [{ name: 'X' }], 'POST', '/api/projects', { name: 'X' }],
    ['me', [], 'GET', '/api/me', undefined],
    ['register', ['a@b.co', 'secret12', 'Ana'], 'POST', '/api/register', { email: 'a@b.co', password: 'secret12', name: 'Ana' }],
    ['updateMe', ['Ana'], 'PATCH', '/api/me', { name: 'Ana' }],
    ['uploadPhoto', ['data:image/jpeg;base64,AAAA'], 'PUT', '/api/me/photo', { photo: 'data:image/jpeg;base64,AAAA' }],
    ['removePhoto', [], 'DELETE', '/api/me/photo', undefined],
    ['restorePhoto', [], 'POST', '/api/me/photo/restore', undefined],
    ['hidePhoto', [], 'POST', '/api/me/photo/hide', undefined],
    ['inviteMember', ['p1', 'a@b.co', 'Ana'], 'POST', '/api/projects/p1/members', { email: 'a@b.co', name: 'Ana' }],
    ['renameMember', ['p1', 'm1', 'Ana'], 'PATCH', '/api/projects/p1/members/m1', { name: 'Ana' }],
    ['login', ['a@b.co', 'secret12'], 'POST', '/api/login', { email: 'a@b.co', password: 'secret12', remember: true }],
    ['login', ['a@b.co', 'secret12', false], 'POST', '/api/login', { email: 'a@b.co', password: 'secret12', remember: false }],
    ['logout', [], 'POST', '/api/logout', undefined],
    ['forgotPassword', ['a@b.co'], 'POST', '/api/forgot-password', { email: 'a@b.co' }],
    ['resetPassword', ['tok', 'secret12'], 'POST', '/api/reset-password', { token: 'tok', password: 'secret12' }],
    ['listComments', ['c 1'], 'GET', '/api/cards/c%201/comments', undefined],
    ['addComment', ['c1', 'Ayos!'], 'POST', '/api/cards/c1/comments', { body: 'Ayos!' }],
    ['editComment', ['k1', 'Ayos na'], 'PATCH', '/api/comments/k1', { body: 'Ayos na' }],
    ['deleteComment', ['k1'], 'DELETE', '/api/comments/k1', undefined],
  ])('%s sends %s to the right address', async (fn, args, method, url, body) => {
    fetchMock.mockResolvedValue(reply(200, {}))
    await api[fn](...args)
    const [calledUrl, options] = fetchMock.mock.calls[0]
    expect(calledUrl).toBe(url)
    expect(options.method).toBe(method)
    expect(options.body === undefined ? undefined : JSON.parse(options.body)).toEqual(body)
  })

  it('returns null for 204 No Content', async () => {
    fetchMock.mockResolvedValue(reply(204))
    expect(await api.deleteCard('c1')).toBeNull()
  })

  it("throws the server's error message with its status", async () => {
    fetchMock.mockResolvedValue(reply(409, { error: 'Ginagamit na ng ibang proyekto ang susi na MID' }))
    const err = await failure(api.createProject({}))
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, message: 'Ginagamit na ng ibang proyekto ang susi na MID' })
  })

  it("says it can't reach the server when the request doesn't get through", async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await failure(api.listProjects())).toMatchObject({ status: 0, message: "Hindi maabot ang server" })
  })

  it("treats a 5xx without our { error } as the server being off (Vite's proxy)", async () => {
    fetchMock.mockResolvedValue(reply(502, 'Bad Gateway'))
    expect(await failure(api.listProjects())).toMatchObject({ status: 0, message: "Hindi maabot ang server" })
  })

  it('names the status of other failures without a message', async () => {
    fetchMock.mockResolvedValue(reply(404, 'nope'))
    expect(await failure(api.listProjects())).toMatchObject({ status: 404, message: 'Hindi natuloy ang request (404)' })
  })
})
