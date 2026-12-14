// Accounts and logging in.
//
// How a login works:
//   1. The password is checked against the hash saved when the account was made.
//   2. The server makes a random session token and sends it to the browser in
//      a cookie. The browser sends that cookie back with every /api request.
//   3. requireUser (below) looks the token up to know who is asking.
//   4. Logging out deletes the session, so the token stops working.
//
// Only Node's built-in crypto is used: no packages.

import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { HttpError } from './errors.js'

const scryptAsync = promisify(scrypt)

export const SESSION_COOKIE = 'daloy_session'
export const SESSION_DAYS = 30
const DAY = 24 * 60 * 60 * 1000

// ----- passwords ------------------------------------------------------------
//
// A hash turns the password into a fixed jumble that can't be turned back.
// To check a password later we hash it again the same way and compare.
// scrypt is made to be slow and memory-hungry on purpose, so guessing
// passwords from a stolen database takes a very long time. The salt (random
// bytes saved with the hash) makes the same password hash differently for
// every account.

const KEY_LENGTH = 64

// "scrypt$<salt>$<hash>", both base64
export async function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = await scryptAsync(password, salt, KEY_LENGTH)
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`
}

export async function checkPassword(password, saved) {
  const [method, salt, hash] = saved.split('$')
  if (method !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64')
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length)
  // timingSafeEqual takes the same time however many bytes match, so the
  // response time gives nothing away
  return timingSafeEqual(actual, expected)
}

// Checked when an email has no account, so that answer takes as long as a
// wrong password and nobody can tell from timing which emails exist
let dummyHash
const getDummyHash = async () => (dummyHash ??= await hashPassword('not a real password'))

// ----- users ----------------------------------------------------------------

const publicUser = (row) => ({ id: row.id, email: row.email })

export async function createUser(db, { email, password }) {
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
    throw new HttpError(409, 'An account with this email already exists. Log in instead?')
  }
  const passwordHash = await hashPassword(password)
  const id = randomUUID()
  try {
    db.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').run(id, email, passwordHash)
  } catch (err) {
    // Someone signed up with the same email while the password was hashing
    if (/UNIQUE/.test(err.message)) throw new HttpError(409, 'An account with this email already exists. Log in instead?')
    throw err
  }
  return { id, email }
}

// The user, or null if the email or password is wrong
export async function findUserByLogin(db, { email, password }) {
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
  if (!row) {
    await checkPassword(password, await getDummyHash())
    return null
  }
  return (await checkPassword(password, row.password_hash)) ? publicUser(row) : null
}

// ----- sessions -------------------------------------------------------------

// Only the hash of a token is stored (see db.js)
const hashToken = (token) => createHash('sha256').update(token).digest('base64url')

// Returns the token to put in the cookie
export function startSession(db, userId, now = Date.now()) {
  const token = randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    hashToken(token),
    userId,
    now + SESSION_DAYS * DAY,
  )
  return token
}

// The user the token belongs to, or null if it's unknown or expired
export function userForSession(db, token, now = Date.now()) {
  if (!token) return null
  const row = db
    .prepare(
      `SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
    )
    .get(hashToken(token), now)
  return row ? publicUser(row) : null
}

export function endSession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
}

export function deleteExpiredSessions(db, now = Date.now()) {
  return db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now).changes
}

// ----- the cookie -----------------------------------------------------------
//
// httpOnly: page scripts can't read it, so a script injected into the page
//   can't steal it.
// sameSite 'lax': the browser doesn't send it with requests that other
//   websites make, so they can't act as you.
// secure: only sent over HTTPS. Turned on in production; local development
//   uses plain http://localhost.
// path '/api': only sent to the API.

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api',
    maxAge: SESSION_DAYS * DAY,
  }
}

// Reads one cookie from the request's Cookie header ("a=1; b=2")
export function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === name) {
      try {
        return decodeURIComponent(part.slice(at + 1).trim())
      } catch {
        return null
      }
    }
  }
  return null
}

// Route guard: put it before any route that needs a logged-in user. It sets
// req.user ({ id, email }) or answers 401 Unauthorized.
export function requireUser(db) {
  return (req, res, next) => {
    const user = userForSession(db, readCookie(req, SESSION_COOKIE))
    if (!user) throw new HttpError(401, 'Please log in')
    req.user = user
    next()
  }
}

// ----- limiting attempts ----------------------------------------------------
//
// Counts attempts per key (here: per IP address) and refuses more than `max`
// within `windowMs`. Stops someone from trying thousands of passwords.
// Kept in memory, so it starts over when the server restarts.
//
// A successful login doesn't wipe the count: otherwise someone could log into
// their own account now and then to keep guessing someone else's password.

export function createLimiter({ max, windowMs, message }) {
  const hits = new Map() // key -> { count, resetAt }
  return {
    // Throws 429 Too Many Requests once the key has used up its attempts
    check(key, now = Date.now()) {
      const entry = hits.get(key)
      if (entry && entry.resetAt <= now) hits.delete(key)
      const current = hits.get(key)
      if (current && current.count >= max) {
        const minutes = Math.ceil((current.resetAt - now) / 60000)
        throw new HttpError(429, `${message} Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`)
      }
    },
    hit(key, now = Date.now()) {
      const entry = hits.get(key)
      if (!entry || entry.resetAt <= now) hits.set(key, { count: 1, resetAt: now + windowMs })
      else entry.count++
    },
  }
}
