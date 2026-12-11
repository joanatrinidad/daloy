// Starts the API server: npm run server
//
// Settings (optional environment variables):
//   PORT      port to listen on (default 3001)
//   DALOY_DB  path of the SQLite file (default server/daloy.db)

import { createApp } from './app.js'
import { DEFAULT_DB_PATH, openDatabase } from './db.js'
import { seedOnFirstRun } from './seed.js'

const PORT = Number(process.env.PORT) || 3001
const DB_PATH = process.env.DALOY_DB || DEFAULT_DB_PATH

const db = openDatabase(DB_PATH)
if (seedOnFirstRun(db)) console.log('New database: added the demo projects')

// 'localhost' so only this computer can reach the API. There is no login yet
// (step 3), so it must not be open to the network.
createApp(db).listen(PORT, 'localhost', (err) => {
  if (err) {
    console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is the server already running?` : err)
    process.exit(1)
  }
  console.log(`Daloy API running. Try http://localhost:${PORT}/api/projects`)
  console.log(`Database file: ${DB_PATH}`)
})
