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
import { transaction } from './db.js'
import { HttpError } from './errors.js'

const scryptAsync = promisify(scrypt)

export const SESSION_COOKIE = 'daloy_session'
// "Tandaan ako" ticked: the login lasts SESSION_DAYS, even after the browser
// is closed. Not ticked: it ends when the browser closes, and at the latest
// after SHORT_SESSION_DAYS (a browser that restores its tabs may keep it).
export const SESSION_DAYS = 30
export const SHORT_SESSION_DAYS = 1
export const RESET_MINUTES = 60
const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE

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

// Where the browser loads someone's profile photo from, or '' for none. The
// id changes with every upload, so a browser never shows an old photo from
// its cache.
export const photoUrl = (photoId) => (photoId ? `/api/photos/${photoId}` : '')

// The users columns publicUser needs (not the photo's bytes)
const USER_COLUMNS = 'users.id, users.email, users.name, users.photo_id, users.previous_photo_id'

// What the browser gets to know about a user. name is '' until they set one;
// photo is '' until they upload one, previousPhoto until they replace it.
// Only ever sent to the user themselves.
const publicUser = (row) => ({
  id: row.id,
  email: row.email,
  name: row.name,
  photo: photoUrl(row.photo_id),
  previousPhoto: photoUrl(row.previous_photo_id),
})

const getUser = (db, userId) => publicUser(db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(userId))

export async function createUser(db, { email, password, name = '' }) {
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
    throw new HttpError(409, 'May account na ang email na ito. Mag-log in na lang?')
  }
  const passwordHash = await hashPassword(password)
  const id = randomUUID()
  try {
    db.prepare('INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)').run(id, email, name, passwordHash)
  } catch (err) {
    // Someone signed up with the same email while the password was hashing
    if (/UNIQUE/.test(err.message)) throw new HttpError(409, 'May account na ang email na ito. Mag-log in na lang?')
    throw err
  }
  return { id, email, name, photo: '', previousPhoto: '' }
}

// Changes the name others see. Returns the updated user.
export function setUserName(db, userId, name) {
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, userId)
  return getUser(db, userId)
}

// Sets the profile photo ({ bytes, type } from validate.js) and keeps the one
// it replaces as the previous photo. null deletes the current photo for good,
// leaving the previous one as it is. Returns the updated user.
export function setUserPhoto(db, userId, photo) {
  if (photo) {
    // In an UPDATE, the right-hand sides are the values from before it.
    // With no current photo there is nothing to keep, so the previous stays.
    db.prepare(
      `UPDATE users SET
         previous_photo_id   = CASE WHEN photo_id = '' THEN previous_photo_id   ELSE photo_id   END,
         previous_photo      = CASE WHEN photo_id = '' THEN previous_photo      ELSE photo      END,
         previous_photo_type = CASE WHEN photo_id = '' THEN previous_photo_type ELSE photo_type END,
         photo_id = ?, photo = ?, photo_type = ?
       WHERE id = ?`,
    ).run(randomUUID(), photo.bytes, photo.type, userId)
  } else {
    db.prepare("UPDATE users SET photo_id = '', photo = NULL, photo_type = '' WHERE id = ?").run(userId)
  }
  return getUser(db, userId)
}

// Goes back to the previous photo; the current one, if any, becomes the
// previous. Returns the updated user, or null when there is no previous photo.
export function restoreUserPhoto(db, userId) {
  const { changes } = db
    .prepare(
      `UPDATE users SET
         photo_id = previous_photo_id, photo = previous_photo, photo_type = previous_photo_type,
         previous_photo_id = photo_id, previous_photo = photo, previous_photo_type = photo_type
       WHERE id = ? AND previous_photo_id <> ''`,
    )
    .run(userId)
  return changes ? getUser(db, userId) : null
}

// Goes back to the initials icon, keeping the current photo as the previous
// one. Without a current photo nothing changes. Returns the updated user.
export function hideUserPhoto(db, userId) {
  db.prepare(
    `UPDATE users SET
       previous_photo_id = photo_id, previous_photo = photo, previous_photo_type = photo_type,
       photo_id = '', photo = NULL, photo_type = ''
     WHERE id = ? AND photo_id <> ''`,
  ).run(userId)
  return getUser(db, userId)
}

// { bytes, type } of the photo with this id, or null. A previous photo is
// only found for its owner (userId); others can no longer see it.
export function findPhoto(db, photoId, userId) {
  if (!photoId) return null
  const row =
    db.prepare('SELECT photo AS bytes, photo_type AS type FROM users WHERE photo_id = ?').get(photoId) ??
    db
      .prepare('SELECT previous_photo AS bytes, previous_photo_type AS type FROM users WHERE previous_photo_id = ? AND id = ?')
      .get(photoId, userId)
  return row?.bytes ? { bytes: Buffer.from(row.bytes), type: row.type } : null
}

// The user, or null if the email or password is wrong
export async function findUserByLogin(db, { email, password }) {
  const row = db.prepare(`SELECT ${USER_COLUMNS}, users.password_hash FROM users WHERE email = ?`).get(email)
  if (!row) {
    await checkPassword(password, await getDummyHash())
    return null
  }
  return (await checkPassword(password, row.password_hash)) ? publicUser(row) : null
}

// ----- sessions -------------------------------------------------------------

// 32 random bytes: far too many to guess. Only the hash of a token is stored
// (see db.js). Also used for project invite links (members.js).
export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token) => createHash('sha256').update(token).digest('base64url')

// Returns the token to put in the cookie. remember: false for a short session
// (see SHORT_SESSION_DAYS).
export function startSession(db, userId, { remember = true, now = Date.now() } = {}) {
  const token = newToken()
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    hashToken(token),
    userId,
    now + (remember ? SESSION_DAYS : SHORT_SESSION_DAYS) * DAY,
  )
  return token
}

// The user the token belongs to, or null if it's unknown or expired
export function userForSession(db, token, now = Date.now()) {
  if (!token) return null
  const row = db
    .prepare(
      `SELECT ${USER_COLUMNS} FROM sessions JOIN users ON users.id = sessions.user_id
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

// ----- forgotten passwords --------------------------------------------------
//
// 1. "Forgot password?" makes a reset token that works for RESET_MINUTES and
//    emails a link with it (see mailer.js). Only the newest link works.
// 2. Opening the link and choosing a new password uses the token up, changes
//    the password and ends every session, in case someone else knew the old
//    password. The browser that reset it is then logged in again (app.js).

// { user, token } for the link, or null when no account uses this email
export function startPasswordReset(db, email, now = Date.now()) {
  db.prepare('DELETE FROM password_resets WHERE expires_at <= ?').run(now)
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`).get(email)
  if (!row) return null
  const token = newToken()
  transaction(db, () => {
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(row.id)
    db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
      hashToken(token),
      row.id,
      now + RESET_MINUTES * MINUTE,
    )
  })
  return { user: publicUser(row), token }
}

const findReset = (db, token, now) =>
  db.prepare('SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?').get(hashToken(token), now)

// Sets the new password and returns the user, or null when the token is
// unknown, already used or expired
export async function finishPasswordReset(db, { token, password }, now = Date.now()) {
  if (!findReset(db, token, now)) return null
  const passwordHash = await hashPassword(password)
  return transaction(db, () => {
    // Checked again: the same link may have been used while the password was
    // hashing, and a link only works once
    const reset = findReset(db, token, now)
    if (!reset) return null
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, reset.user_id)
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(reset.user_id)
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(reset.user_id)
    return getUser(db, reset.user_id)
  })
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
// maxAge: how long the browser keeps it. Left out when the login isn't
//   remembered, which makes the browser forget it when it closes.

export function cookieOptions({ remember = true } = {}) {
  const options = {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api',
  }
  return remember ? { ...options, maxAge: SESSION_DAYS * DAY } : options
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
    if (!user) throw new HttpError(401, 'Mag-log in muna')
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
        throw new HttpError(429, `${message} Subukang muli pagkalipas ng ${minutes} minuto.`)
      }
    },
    hit(key, now = Date.now()) {
      const entry = hits.get(key)
      if (!entry || entry.resetAt <= now) hits.set(key, { count: 1, resetAt: now + windowMs })
      else entry.count++
    },
  }
}
