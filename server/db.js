// Opens the SQLite database and makes sure its tables exist.
//
// SQLite keeps the whole database in one file (server/daloy.db), so there is
// no database server to install or start. Node 22 has SQLite built in
// (node:sqlite), so there is no package to install either.

import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

export const DEFAULT_DB_PATH = fileURLToPath(new URL('./daloy.db', import.meta.url))

// One row per project. next_num is the number the next card gets in its key
// (MID-1, MID-2, ...). position keeps projects in the order they were made.
//
// One row per card. Instead of the columns[].cardIds arrays the React app
// uses, each card stores which column it is in (status) and where it sits in
// that column (position: 0 is the top).
//
// ON DELETE CASCADE: deleting a project deletes its cards too.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS projects (
    id        TEXT PRIMARY KEY,
    name      TEXT NOT NULL,
    key       TEXT NOT NULL UNIQUE,
    icon      TEXT NOT NULL,
    next_num  INTEGER NOT NULL DEFAULT 1,
    position  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cards (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    key         TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    type        TEXT NOT NULL DEFAULT 'task',
    priority    TEXT NOT NULL DEFAULT 'medium',
    assignee    TEXT NOT NULL DEFAULT '',
    due_date    TEXT NOT NULL DEFAULT '',
    labels      TEXT NOT NULL DEFAULT '[]',  -- JSON array, e.g. ["design","frontend"]
    status      TEXT NOT NULL,
    position    INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS cards_by_column ON cards (project_id, status, position);
`

// path can be ':memory:' for a throwaway database (used by the tests)
export function openDatabase(path = DEFAULT_DB_PATH) {
  const db = new DatabaseSync(path)
  // SQLite ignores REFERENCES / ON DELETE CASCADE unless this is switched on
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(SCHEMA)
  return db
}

// Runs fn so that either all of its changes are saved or none are.
// Example: adding a card inserts the card AND bumps the project's next_num;
// if the second step failed we must not keep the first.
//
// It uses a SAVEPOINT instead of BEGIN/COMMIT because savepoints can be
// nested: the seed runs createCard (one transaction) inside its own.
export function transaction(db, fn) {
  db.exec('SAVEPOINT tx')
  try {
    const result = fn()
    db.exec('RELEASE tx')
    return result
  } catch (err) {
    db.exec('ROLLBACK TO tx')
    db.exec('RELEASE tx')
    throw err
  }
}
