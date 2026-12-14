// Starts the API server: npm run server
//
// Settings (optional environment variables):
//   PORT      port to listen on (default 3001)
//   DALOY_DB  path of the SQLite file (default server/daloy.db)
//   NODE_ENV  'production' sends the login cookie over HTTPS only

import { createApp } from './app.js'
import { deleteExpiredSessions } from './auth.js'
import { DEFAULT_DB_PATH, openDatabase } from './db.js'

const PORT = Number(process.env.PORT) || 3001
const DB_PATH = process.env.DALOY_DB || DEFAULT_DB_PATH

const db = openDatabase(DB_PATH, { onUpgrade: (message) => console.log(`Database upgraded: ${message}`) })
deleteExpiredSessions(db)

// 'localhost' so only this computer can reach the API while developing
createApp(db).listen(PORT, 'localhost', (err) => {
  if (err) {
    console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is the server already running?` : err)
    process.exit(1)
  }
  console.log(`Daloy API running. Try http://localhost:${PORT}/api/health`)
  console.log(`Database file: ${DB_PATH}`)
})
