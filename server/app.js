// The API: which URL + HTTP method runs which code.
//
// Every route does the same few things:
//   1. check who is asking        (auth.js: requireUser, shown as `auth` below)
//   2. check the request          (validate.js)
//   3. read or change the data    (board.js)
//   4. send back JSON and a status code
//
// Status codes used:
//   200 OK                here is what you asked for
//   201 Created           the new thing is in the response
//   204 No Content        done, nothing to send back (after a delete)
//   400 Bad Request       the data sent is wrong (or a used-up reset link); "error" says why
//   401 Unauthorized      not logged in, or wrong email or password
//   404 Not Found         no project/card with that id (for you)
//   409 Conflict          clashes with what's already saved (e.g. key taken)
//   429 Too Many Requests too many attempts; wait a bit

import express from 'express'
import {
  RESET_MINUTES,
  SESSION_COOKIE,
  cookieOptions,
  createLimiter,
  createUser,
  deleteExpiredSessions,
  endSession,
  findUserByLogin,
  finishPasswordReset,
  readCookie,
  requireUser,
  startPasswordReset,
  startSession,
  userForSession,
} from './auth.js'
import {
  createCard,
  createProject,
  deleteCard,
  deleteProject,
  listProjects,
  replaceAllProjects,
  saveColumns,
  updateCard,
  updateProject,
} from './board.js'
import { HttpError } from './errors.js'
import { consoleMailer } from './mailer.js'
import {
  RESET_LINK_FAILED,
  parseCardPatch,
  parseColumns,
  parseCredentials,
  parseEmail,
  parseImport,
  parseNewCard,
  parseNewProject,
  parsePasswordReset,
  parseProjectPatch,
} from './validate.js'

const notFound = (what) => new HttpError(404, `Hindi nahanap ang ${what}`)

// db is passed in (not opened here) so the tests can use a throwaway database.
// mailer: sends emails (see mailer.js).
// appUrl: the address of the React app, which the emailed links point to.
//   It is a setting, not taken from the request, so nobody can make the
//   server email a link to their own website.
export function createApp(db, { mailer = consoleMailer, appUrl = 'http://localhost:5173' } = {}) {
  const app = express()
  const appBase = appUrl.replace(/\/+$/, '')

  // Turns a JSON request body into req.body. 1mb leaves room for copying a
  // big board in one go (POST /api/import).
  app.use(express.json({ limit: '1mb' }))

  // Per IP address: 10 wrong passwords, 10 new accounts, or 5 reset emails,
  // then a pause
  const loginLimit = createLimiter({ max: 10, windowMs: 15 * 60 * 1000, message: 'Masyadong maraming maling password.' })
  const signupLimit = createLimiter({ max: 10, windowMs: 60 * 60 * 1000, message: 'Masyadong maraming bagong account.' })
  const resetLimit = createLimiter({ max: 5, windowMs: 60 * 60 * 1000, message: 'Masyadong maraming hiningi na reset email.' })

  // Logs the browser in: saves a session and hands over its cookie.
  // remember: false ends it when the browser closes (see auth.js).
  function logIn(res, user, { remember = true } = {}) {
    res.cookie(SESSION_COOKIE, startSession(db, user.id, { remember }), cookieOptions({ remember }))
  }

  // Quick check that the server is up: open http://localhost:3001/api/health
  app.get('/api/health', (req, res) => {
    res.json({ ok: true })
  })

  // ----- accounts -----

  // Make an account and log in: body { email, password }
  app.post('/api/register', async (req, res) => {
    signupLimit.check(req.ip)
    const credentials = parseCredentials(req.body, { newAccount: true })
    signupLimit.hit(req.ip)
    const user = await createUser(db, credentials)
    logIn(res, user)
    res.status(201).json({ user })
  })

  // Log in: body { email, password, remember? }. remember: false (the
  // "Tandaan ako" box not ticked) ends the login when the browser closes.
  app.post('/api/login', async (req, res) => {
    loginLimit.check(req.ip)
    const credentials = parseCredentials(req.body)
    const user = await findUserByLogin(db, credentials)
    if (!user) {
      loginLimit.hit(req.ip)
      // The same message either way, so this can't be used to find out
      // which emails have an account
      throw new HttpError(401, 'Mali ang email o password')
    }
    deleteExpiredSessions(db)
    logIn(res, user, { remember: credentials.remember })
    res.json({ user })
  })

  // Log out: ends this browser's session. Fine to call when not logged in.
  app.post('/api/logout', (req, res) => {
    endSession(db, readCookie(req, SESSION_COOKIE))
    const { maxAge: _maxAge, ...options } = cookieOptions()
    res.clearCookie(SESSION_COOKIE, options)
    res.status(204).end()
  })

  // Forgot password: body { email }. Emails a link for choosing a new one.
  // Answers 204 whether or not an account uses the email, so this can't be
  // used to find out who has an account.
  app.post('/api/forgot-password', (req, res) => {
    resetLimit.check(req.ip)
    const { email } = parseEmail(req.body)
    resetLimit.hit(req.ip)
    const reset = startPasswordReset(db, email)
    if (reset) {
      // Not waited for: a real email takes a moment to send, and waiting
      // would make emails with an account answer more slowly than others
      const link = `${appBase}/#reset=${reset.token}`
      Promise.resolve()
        .then(() => mailer.sendPasswordReset({ to: reset.user.email, link, minutes: RESET_MINUTES }))
        .catch((err) => console.error('Could not send the password reset email:', err))
    }
    res.status(204).end()
  })

  // Choose a new password with the emailed link: body { token, password }.
  // Logs out every browser, then logs this one in: { user }
  app.post('/api/reset-password', async (req, res) => {
    const user = await finishPasswordReset(db, parsePasswordReset(req.body))
    if (!user) throw new HttpError(400, RESET_LINK_FAILED)
    logIn(res, user)
    res.json({ user })
  })

  // Who is logged in: { user: { id, email } }, or 401
  app.get('/api/me', (req, res) => {
    const user = userForSession(db, readCookie(req, SESSION_COOKIE))
    if (!user) throw new HttpError(401, 'Mag-log in muna')
    res.json({ user })
  })

  // Everything below needs a logged-in user, available as req.user
  const auth = requireUser(db)

  // ----- projects -----

  // Read: every project with its columns and cards
  app.get('/api/projects', auth, (req, res) => {
    res.json(listProjects(db, req.user.id))
  })

  // Create: body { name, key, icon, id? }
  app.post('/api/projects', auth, (req, res) => {
    const project = createProject(db, req.user.id, parseNewProject(req.body))
    res.status(201).json(project)
  })

  // Update: body { name?, icon? }
  app.patch('/api/projects/:id', auth, (req, res) => {
    const project = updateProject(db, req.user.id, req.params.id, parseProjectPatch(req.body))
    if (!project) throw notFound('proyekto')
    res.json(project)
  })

  // Delete: also deletes the project's cards
  app.delete('/api/projects/:id', auth, (req, res) => {
    if (!deleteProject(db, req.user.id, req.params.id)) throw notFound('proyekto')
    res.status(204).end()
  })

  // Save card order after drag and drop: body { columns: [{ id, cardIds }] }
  app.put('/api/projects/:id/columns', auth, (req, res) => {
    const project = saveColumns(db, req.user.id, req.params.id, parseColumns(req.body))
    if (!project) throw notFound('proyekto')
    res.json(project)
  })

  // ----- cards -----

  // Create: body { title, status?, type?, priority?, assignee?, dueDate?, labels?, description?, id? }
  app.post('/api/projects/:id/cards', auth, (req, res) => {
    const card = createCard(db, req.user.id, req.params.id, parseNewCard(req.body))
    if (!card) throw notFound('proyekto')
    res.status(201).json(card)
  })

  // Update: body has only the fields to change; status moves it to another column
  app.patch('/api/cards/:id', auth, (req, res) => {
    const card = updateCard(db, req.user.id, req.params.id, parseCardPatch(req.body))
    if (!card) throw notFound('card')
    res.json(card)
  })

  app.delete('/api/cards/:id', auth, (req, res) => {
    if (!deleteCard(db, req.user.id, req.params.id)) throw notFound('card')
    res.status(204).end()
  })

  // ----- moving a browser-saved board to the server -----

  // Replaces ALL of the user's projects with the ones sent: body
  // { projects: [...] } in the same shape GET /api/projects returns. The app
  // calls this once, and only after asking.
  app.post('/api/import', auth, (req, res) => {
    res.json(replaceAllProjects(db, req.user.id, parseImport(req.body)))
  })

  // Any other /api URL
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Hindi nahanap' })
  })

  // Errors thrown in any route end up here. Express knows this is the error
  // handler because it takes 4 arguments, so _next must stay even if unused.
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' })
    if (err.status && err.status < 500 && err.expose) return res.status(err.status).json({ error: err.message })
    // A real bug: log the details here, but don't show them to the browser
    console.error(err)
    res.status(500).json({ error: 'Nagkaproblema sa server' })
  })

  return app
}
