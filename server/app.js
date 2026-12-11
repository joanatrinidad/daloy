// The API: which URL + HTTP method runs which code.
//
// Every route does the same three things:
//   1. check the request          (validate.js)
//   2. read or change the data    (board.js)
//   3. send back JSON and a status code
//
// Status codes used:
//   200 OK          here is what you asked for
//   201 Created     the new thing is in the response
//   204 No Content  done, nothing to send back (after a delete)
//   400 Bad Request the data sent is wrong; "error" says why
//   404 Not Found   no project/card with that id
//   409 Conflict    clashes with what's already saved (e.g. key taken)

import express from 'express'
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
import {
  parseCardPatch,
  parseColumns,
  parseImport,
  parseNewCard,
  parseNewProject,
  parseProjectPatch,
} from './validate.js'

const notFound = (what) => new HttpError(404, `${what} not found`)

// db is passed in (not opened here) so the tests can use a throwaway database
export function createApp(db) {
  const app = express()

  // Turns a JSON request body into req.body. 1mb leaves room for copying a
  // big board in one go (POST /api/import).
  app.use(express.json({ limit: '1mb' }))

  // Quick check that the server is up: open http://localhost:3001/api/health
  app.get('/api/health', (req, res) => {
    res.json({ ok: true })
  })

  // ----- projects -----

  // Read: every project with its columns and cards
  app.get('/api/projects', (req, res) => {
    res.json(listProjects(db))
  })

  // Create: body { name, key, icon, id? }
  app.post('/api/projects', (req, res) => {
    const project = createProject(db, parseNewProject(req.body))
    res.status(201).json(project)
  })

  // Update: body { name?, icon? }
  app.patch('/api/projects/:id', (req, res) => {
    const project = updateProject(db, req.params.id, parseProjectPatch(req.body))
    if (!project) throw notFound('Project')
    res.json(project)
  })

  // Delete: also deletes the project's cards
  app.delete('/api/projects/:id', (req, res) => {
    if (!deleteProject(db, req.params.id)) throw notFound('Project')
    res.status(204).end()
  })

  // Save card order after drag and drop: body { columns: [{ id, cardIds }] }
  app.put('/api/projects/:id/columns', (req, res) => {
    const project = saveColumns(db, req.params.id, parseColumns(req.body))
    if (!project) throw notFound('Project')
    res.json(project)
  })

  // ----- cards -----

  // Create: body { title, status?, type?, priority?, assignee?, dueDate?, labels?, description?, id? }
  app.post('/api/projects/:id/cards', (req, res) => {
    const card = createCard(db, req.params.id, parseNewCard(req.body))
    if (!card) throw notFound('Project')
    res.status(201).json(card)
  })

  // Update: body has only the fields to change; status moves it to another column
  app.patch('/api/cards/:id', (req, res) => {
    const card = updateCard(db, req.params.id, parseCardPatch(req.body))
    if (!card) throw notFound('Card')
    res.json(card)
  })

  app.delete('/api/cards/:id', (req, res) => {
    if (!deleteCard(db, req.params.id)) throw notFound('Card')
    res.status(204).end()
  })

  // ----- moving a browser-saved board to the server -----

  // Replaces ALL projects with the ones sent: body { projects: [...] } in the
  // same shape GET /api/projects returns. The app calls this once, and only
  // after asking.
  app.post('/api/import', (req, res) => {
    res.json(replaceAllProjects(db, parseImport(req.body)))
  })

  // Any other /api URL
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' })
  })

  // Errors thrown in any route end up here. Express knows this is the error
  // handler because it takes 4 arguments, so _next must stay even if unused.
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' })
    if (err.status && err.status < 500 && err.expose) return res.status(err.status).json({ error: err.message })
    // A real bug: log the details here, but don't show them to the browser
    console.error(err)
    res.status(500).json({ error: 'Something went wrong on the server' })
  })

  return app
}
