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
//   403 Forbidden         you can open the project, but only its owner may do this
//                         (or: the invite is for another email, or the
//                         comment is someone else's)
//   404 Not Found         no project/card/member/comment with that id (for you)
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
  findPhoto,
  hideUserPhoto,
  findUserByLogin,
  finishPasswordReset,
  readCookie,
  requireUser,
  setUserName,
  restoreUserPhoto,
  setUserPhoto,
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
import { addComment, deleteComment, editComment, listComments } from './comments.js'
import { HttpError } from './errors.js'
import { consoleMailer } from './mailer.js'
import { acceptInvite, findInvite, inviteMember, removeMember, renameInvite, resendInvite } from './members.js'
import {
  INVITE_LINK_FAILED,
  RESET_LINK_FAILED,
  parseCardPatch,
  parseColumns,
  parseComment,
  parseCredentials,
  parseEmail,
  parseImport,
  parseInvite,
  parseInviteToken,
  parseName,
  parseNewCard,
  parseNewProject,
  parsePasswordReset,
  parsePhoto,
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
  // Per user: 30 invite emails (new or sent again) an hour, so Daloy can't be
  // used to flood someone's inbox
  const inviteLimit = createLimiter({ max: 30, windowMs: 60 * 60 * 1000, message: 'Masyadong maraming imbitasyon.' })

  // Logs the browser in: saves a session and hands over its cookie.
  // remember: false ends it when the browser closes (see auth.js).
  function logIn(res, user, { remember = true } = {}) {
    res.cookie(SESSION_COOKIE, startSession(db, user.id, { remember }), cookieOptions({ remember }))
  }

  // Not waited for, like the reset email: the answer doesn't depend on it
  function emailInvite({ token, ...mail }) {
    const link = `${appBase}/#invite=${token}`
    Promise.resolve()
      .then(() => mailer.sendProjectInvite({ ...mail, link }))
      .catch((err) => console.error('Could not send the invite email:', err))
  }

  // Quick check that the server is up: open http://localhost:3001/api/health
  app.get('/api/health', (req, res) => {
    res.json({ ok: true })
  })

  // ----- accounts -----

  // Make an account and log in: body { email, password, name? }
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

  // Who is logged in: { user: { id, email, name } }, or 401
  app.get('/api/me', (req, res) => {
    const user = userForSession(db, readCookie(req, SESSION_COOKIE))
    if (!user) throw new HttpError(401, 'Mag-log in muna')
    res.json({ user })
  })

  // What an emailed invite link is for: body { token }. Needs no login, so the
  // login screen can say "X invited you to Y; log in as Z".
  // { email, projectName, invitedBy }, or 400 when the link no longer works.
  app.post('/api/invites/check', (req, res) => {
    const invite = findInvite(db, parseInviteToken(req.body).token)
    if (!invite) throw new HttpError(400, INVITE_LINK_FAILED)
    res.json(invite)
  })

  // Everything below needs a logged-in user, available as req.user
  const auth = requireUser(db)

  // Change the name others see: body { name } ('' to show the email again).
  // { user }
  app.patch('/api/me', auth, (req, res) => {
    res.json({ user: setUserName(db, req.user.id, parseName(req.body).name) })
  })

  // Upload a profile photo: body { photo } (a data: URL of a JPEG, PNG or
  // WebP). The one it replaces is kept as the previous photo. { user }, whose
  // photo is the new one's URL.
  app.put('/api/me/photo', auth, (req, res) => {
    res.json({ user: setUserPhoto(db, req.user.id, parsePhoto(req.body)) })
  })

  // Go back to the previous photo, which swaps places with the current one.
  // 404 when there is none. { user }
  app.post('/api/me/photo/restore', auth, (req, res) => {
    const user = restoreUserPhoto(db, req.user.id)
    if (!user) throw notFound('larawan')
    res.json({ user })
  })

  // Show the initials icon instead; the photo becomes the previous one. { user }
  app.post('/api/me/photo/hide', auth, (req, res) => {
    res.json({ user: hideUserPhoto(db, req.user.id) })
  })

  // Delete the profile photo for good; the previous one stays. { user }
  app.delete('/api/me/photo', auth, (req, res) => {
    res.json({ user: setUserPhoto(db, req.user.id, null) })
  })

  // A profile photo, from the photo URL in a user, member or comment author.
  // Needs a login. The id is random and only handed to people who share a
  // project with the photo's owner, so it can't be guessed. A previous photo is
  // only served to its owner. A new upload gets
  // a new id, so the browser may keep this one for good.
  app.get('/api/photos/:id', auth, (req, res) => {
    const photo = findPhoto(db, req.params.id, req.user.id)
    if (!photo) throw notFound('larawan')
    res.set({
      'Content-Type': photo.type,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    })
    res.send(photo.bytes)
  })

  // ----- invites -----

  // Join the project an invite link is for: body { token }. Must be logged in
  // with the invited email (403 if not). { projectId }
  app.post('/api/invites/accept', auth, (req, res) => {
    const joined = acceptInvite(db, req.user, parseInviteToken(req.body).token)
    if (!joined) throw new HttpError(400, INVITE_LINK_FAILED)
    res.json(joined)
  })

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

  // ----- members -----

  // Invite someone: body { email, name? }. Owner only. Emails them a link and
  // answers 201 with the project, whose members now include them ('pending').
  app.post('/api/projects/:id/members', auth, (req, res) => {
    const { email, name } = parseInvite(req.body)
    inviteLimit.check(req.user.id)
    const invited = inviteMember(db, req.user.id, req.params.id, email, name)
    if (!invited) throw notFound('proyekto')
    inviteLimit.hit(req.user.id)
    emailInvite(invited.mail)
    res.status(201).json(invited.project)
  })

  // Email a pending invite again, with a new link. Owner only.
  app.post('/api/projects/:id/members/:memberId/resend', auth, (req, res) => {
    inviteLimit.check(req.user.id)
    const mail = resendInvite(db, req.user.id, req.params.id, req.params.memberId)
    if (!mail) throw notFound('miyembro')
    inviteLimit.hit(req.user.id)
    emailInvite(mail)
    res.status(204).end()
  })

  // Rename someone who hasn't joined yet: body { name }. Owner only.
  // Answers with the project.
  app.patch('/api/projects/:id/members/:memberId', auth, (req, res) => {
    const project = renameInvite(db, req.user.id, req.params.id, req.params.memberId, parseName(req.body).name)
    if (!project) throw notFound('miyembro')
    res.json(project)
  })

  // Remove a member (owner), or leave the project (the member themself).
  // Their cards there become unassigned.
  app.delete('/api/projects/:id/members/:memberId', auth, (req, res) => {
    if (!removeMember(db, req.user.id, req.params.id, req.params.memberId)) throw notFound('miyembro')
    res.status(204).end()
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

  // ----- comments -----

  // A card's comments, oldest first
  app.get('/api/cards/:id/comments', auth, (req, res) => {
    const comments = listComments(db, req.user.id, req.params.id)
    if (!comments) throw notFound('card')
    res.json(comments)
  })

  // Add a comment: body { body }. Anyone in the project.
  app.post('/api/cards/:id/comments', auth, (req, res) => {
    const comment = addComment(db, req.user.id, req.params.id, parseComment(req.body).body)
    if (!comment) throw notFound('card')
    res.status(201).json(comment)
  })

  // Change a comment's text: body { body }. Its author only.
  app.patch('/api/comments/:id', auth, (req, res) => {
    const comment = editComment(db, req.user.id, req.params.id, parseComment(req.body).body)
    if (!comment) throw notFound('komento')
    res.json(comment)
  })

  // Delete a comment: its author, or the project's owner
  app.delete('/api/comments/:id', auth, (req, res) => {
    if (!deleteComment(db, req.user.id, req.params.id)) throw notFound('komento')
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
