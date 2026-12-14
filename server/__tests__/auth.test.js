import { beforeEach, describe, expect, it } from 'vitest'
import {
  SESSION_DAYS,
  checkPassword,
  createLimiter,
  createUser,
  deleteExpiredSessions,
  endSession,
  findUserByLogin,
  hashPassword,
  readCookie,
  startSession,
  userForSession,
} from '../auth.js'
import { openDatabase } from '../db.js'
import { HttpError } from '../errors.js'

const DAY = 24 * 60 * 60 * 1000

async function rejection(promise) {
  try {
    await promise
  } catch (err) {
    return err
  }
  throw new Error('expected it to fail')
}

describe('passwords', () => {
  it('checks the right password and refuses a wrong one', async () => {
    const saved = await hashPassword('correct horse')
    expect(await checkPassword('correct horse', saved)).toBe(true)
    expect(await checkPassword('Correct horse', saved)).toBe(false)
    expect(await checkPassword('', saved)).toBe(false)
  })

  it('never stores the password itself, and salts each hash differently', async () => {
    const a = await hashPassword('correct horse')
    const b = await hashPassword('correct horse')
    expect(a).not.toContain('correct horse')
    expect(a).toMatch(/^scrypt\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/)
    expect(a).not.toBe(b)
  })

  it('refuses a saved value it does not understand', async () => {
    expect(await checkPassword('x', 'plain-text')).toBe(false)
    expect(await checkPassword('x', 'md5$a$b')).toBe(false)
  })
})

describe('users and sessions', () => {
  let db

  beforeEach(() => {
    db = openDatabase(':memory:')
  })

  it('makes a user and logs them in by email and password', async () => {
    const user = await createUser(db, { email: 'joana@example.com', password: 'correct horse' })
    expect(user).toEqual({ id: expect.any(String), email: 'joana@example.com' })
    expect(await findUserByLogin(db, { email: 'joana@example.com', password: 'correct horse' })).toEqual(user)
  })

  it('finds nobody for a wrong password or an unknown email', async () => {
    await createUser(db, { email: 'joana@example.com', password: 'correct horse' })
    expect(await findUserByLogin(db, { email: 'joana@example.com', password: 'wrong horse' })).toBeNull()
    expect(await findUserByLogin(db, { email: 'nobody@example.com', password: 'correct horse' })).toBeNull()
  })

  it('refuses a second account with the same email', async () => {
    await createUser(db, { email: 'joana@example.com', password: 'correct horse' })
    const err = await rejection(createUser(db, { email: 'joana@example.com', password: 'other password' }))
    expect(err).toBeInstanceOf(HttpError)
    expect(err.status).toBe(409)
  })

  it('knows who a session token belongs to until it ends', async () => {
    const user = await createUser(db, { email: 'joana@example.com', password: 'correct horse' })
    const token = startSession(db, user.id)
    expect(token.length).toBeGreaterThanOrEqual(43)
    expect(userForSession(db, token)).toEqual(user)

    endSession(db, token)
    expect(userForSession(db, token)).toBeNull()
  })

  it('keeps only a hash of the token in the database', async () => {
    const user = await createUser(db, { email: 'joana@example.com', password: 'correct horse' })
    const token = startSession(db, user.id)
    const saved = db.prepare('SELECT token_hash FROM sessions').get().token_hash
    expect(saved).not.toBe(token)
    expect(saved).not.toContain(token)
  })

  it('lets a session expire after 30 days, and cleans up expired ones', async () => {
    const user = await createUser(db, { email: 'joana@example.com', password: 'correct horse' })
    const start = Date.UTC(2026, 0, 1)
    const token = startSession(db, user.id, start)
    expect(SESSION_DAYS).toBe(30)
    expect(userForSession(db, token, start + 30 * DAY - 1)).toEqual(user)
    expect(userForSession(db, token, start + 30 * DAY)).toBeNull()

    startSession(db, user.id, start + 10 * DAY)
    expect(deleteExpiredSessions(db, start + 30 * DAY)).toBe(1)
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n).toBe(1)
  })

  it('finds nobody for a missing or made-up token', () => {
    expect(userForSession(db, null)).toBeNull()
    expect(userForSession(db, 'made-up')).toBeNull()
    expect(() => endSession(db, null)).not.toThrow()
  })
})

describe('readCookie', () => {
  const req = (cookie) => ({ headers: cookie === undefined ? {} : { cookie } })

  it('picks one cookie out of the header', () => {
    expect(readCookie(req('theme=dark; daloy_session=abc%2B1; other=x'), 'daloy_session')).toBe('abc+1')
  })

  it('answers null when the cookie is missing, has no header, or is badly encoded', () => {
    expect(readCookie(req('theme=dark'), 'daloy_session')).toBeNull()
    expect(readCookie(req(), 'daloy_session')).toBeNull()
    expect(readCookie(req('daloy_session=%E0%A4%A'), 'daloy_session')).toBeNull()
  })

  it('does not match a cookie whose name only ends the same way', () => {
    expect(readCookie(req('old_daloy_session=abc'), 'daloy_session')).toBeNull()
  })
})

describe('createLimiter', () => {
  const limiter = () => createLimiter({ max: 3, windowMs: 60_000, message: 'Too many tries.' })

  it('allows up to max attempts, then answers 429 with how long to wait', () => {
    const l = limiter()
    const now = 1_000_000
    for (let i = 0; i < 3; i++) {
      l.check('ip', now)
      l.hit('ip', now)
    }
    let err
    try {
      l.check('ip', now + 1000)
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(HttpError)
    expect(err.status).toBe(429)
    expect(err.message).toBe('Too many tries. Try again in 1 minute.')
  })

  it('counts each key on its own and starts over after the window', () => {
    const l = limiter()
    const now = 1_000_000
    for (let i = 0; i < 3; i++) l.hit('a', now)
    expect(() => l.check('b', now)).not.toThrow()
    expect(() => l.check('a', now + 59_999)).toThrow()
    expect(() => l.check('a', now + 60_000)).not.toThrow()
  })
})
