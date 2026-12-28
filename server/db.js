// Opens the SQLite database and makes sure its tables exist.
//
// SQLite keeps the whole database in one file (server/daloy.db), so there is
// no database server to install or start. Node 22 has SQLite built in
// (node:sqlite), so there is no package to install either.

import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

export const DEFAULT_DB_PATH = fileURLToPath(new URL('./daloy.db', import.meta.url))

// users: one row per account. The password is never stored, only a hash of
// it (see auth.js). Emails are saved in lowercase, so each can sign up once.
// A profile photo is a small image the browser has already cut to a square;
// it is served at /api/photos/<photo_id> (see app.js). The photo before it is
// kept in the previous_ columns, so its owner can go back to it.
//
// sessions: one row per logged-in browser. The browser keeps a random token in
// a cookie; only a hash of that token is stored here, so someone who reads
// this file still can't log in as anyone.
//
// password_resets: one row per "forgot password" link that still works. Like
// sessions, only a hash of the link's token is stored.
//
// projects: belong to one user. next_num is the number the next card gets in
// its key (MID-1, MID-2, ...). position keeps the user's projects in the order
// they were made. Keys only need to be unique for each user.
//
// cards: instead of the columns[].cardIds arrays the React app uses, each card
// stores which column it is in (status) and where it sits in that column
// (position: 0 is the top). assignee is '' or the email of someone in the
// project: its owner or one of its members.
//
// project_members: people the owner invited to a project, by email. Until
// they open the emailed link, user_id is NULL and token_hash is the hash of
// the link's token. Opening it while logged in with that email sets user_id
// and clears token_hash; from then on the project is theirs to work in too.
// Someone invited can be assigned cards straight away.
//
// card_comments: what people in a project wrote on a card, oldest first.
// Times are milliseconds since 1970; edited_at is NULL until the author
// changes it. A comment stays when its author leaves the project.
//
// ON DELETE CASCADE: deleting a user deletes their sessions, reset links,
// projects, memberships and comments; deleting a project deletes its cards
// and members, and deleting a card deletes its comments.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL DEFAULT '',  -- what others see instead of the email; '' if not set
    password_hash TEXT NOT NULL,
    photo_id      TEXT NOT NULL DEFAULT '',  -- random, new for every upload; '' if no photo
    photo         BLOB,                      -- the image's bytes, NULL if no photo
    photo_type    TEXT NOT NULL DEFAULT '',  -- e.g. 'image/jpeg'
    previous_photo_id   TEXT NOT NULL DEFAULT '',  -- the photo before this one, same as above
    previous_photo      BLOB,
    previous_photo_type TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at  INTEGER NOT NULL  -- milliseconds since 1970, like Date.now()
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    token_hash  TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS projects (
    id        TEXT PRIMARY KEY,
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name      TEXT NOT NULL,
    key       TEXT NOT NULL,
    icon      TEXT NOT NULL,
    next_num  INTEGER NOT NULL DEFAULT 1,
    position  INTEGER NOT NULL,
    UNIQUE (user_id, key)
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

  CREATE TABLE IF NOT EXISTS project_members (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    email       TEXT NOT NULL,
    name        TEXT NOT NULL DEFAULT '',  -- given by the owner when inviting; '' if none
    user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,  -- NULL until the invite is accepted
    token_hash  TEXT UNIQUE,                                   -- NULL once accepted
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (project_id, email)
  );

  CREATE TABLE IF NOT EXISTS card_comments (
    id          TEXT PRIMARY KEY,
    card_id     TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    edited_at   INTEGER
  );

  CREATE INDEX IF NOT EXISTS comments_by_card ON card_comments (card_id, created_at);
  CREATE INDEX IF NOT EXISTS projects_by_user ON projects (user_id, position);
  CREATE INDEX IF NOT EXISTS members_by_user ON project_members (user_id);
  CREATE INDEX IF NOT EXISTS cards_by_column ON cards (project_id, status, position);
  CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id);
  CREATE INDEX IF NOT EXISTS password_resets_by_user ON password_resets (user_id);
`

// The version of the tables above. SQLite keeps a spare number in the file
// (user_version, 0 in a new file) that we use to remember which version a
// database file has, so an older file can be brought up to date.
//   1: projects and cards, without accounts
//   2: accounts; every project belongs to a user
//   3: "forgot password" links (a new table; nothing else changes)
//   4: project members. A card's assignee must now be someone in the project,
//      so typed-in names from before are cleared
//   5: names: users.name and project_members.name (new columns, '' at first)
//   6: comments on cards (a new table; nothing else changes)
//   7: profile photos: users.photo_id, photo and photo_type (new columns)
//   8: the photo before it: users.previous_photo_id and so on (new columns)
const VERSION = 8

// Adds a column to a table from an older file, unless it is already there
function addColumn(db, table, column, definition) {
  const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)
  if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
}

// path can be ':memory:' for a throwaway database (used by the tests).
// onUpgrade(message) is told about changes made to an older database.
export function openDatabase(path = DEFAULT_DB_PATH, { onUpgrade = () => {} } = {}) {
  const db = new DatabaseSync(path)
  // SQLite ignores REFERENCES / ON DELETE CASCADE unless this is switched on
  db.exec('PRAGMA foreign_keys = ON')

  const version = db.prepare('PRAGMA user_version').get().user_version
  if (version < VERSION) {
    transaction(db, () => {
      const old = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'projects'").get()
      if (old && version < 2) {
        // Projects from before accounts have no owner. As decided, they are
        // removed rather than given to someone.
        const { n } = db.prepare('SELECT COUNT(*) AS n FROM projects').get()
        db.exec('DROP TABLE IF EXISTS cards; DROP TABLE IF EXISTS projects;')
        onUpgrade(`Added accounts. Removed ${n} project(s) saved before accounts existed.`)
      }
      // CREATE TABLE IF NOT EXISTS only adds the tables a file doesn't have
      // yet, so a version 2 file keeps its accounts and projects
      db.exec(SCHEMA)
      if (old && version >= 2 && version < 4) {
        // Assignees used to be any typed-in name. Now they are a project
        // member's email, and the only person in a project so far is its
        // owner, so every other assignee is cleared, as decided.
        const { changes } = db
          .prepare(
            `UPDATE cards SET assignee = '' WHERE assignee <> '' AND assignee <> (
               SELECT users.email FROM projects JOIN users ON users.id = projects.user_id
               WHERE projects.id = cards.project_id)`,
          )
          .run()
        if (changes > 0) onUpgrade(`Added project members. Cleared ${changes} assignee(s) that were not an account's email.`)
      }
      db.exec(`PRAGMA user_version = ${VERSION}`)
    })
  }
  // CREATE TABLE IF NOT EXISTS leaves tables a file already has as they are,
  // so columns added since are added here. Checked on every open, not only
  // when the version goes up: cheap, and it also mends a file whose version
  // was raised without them (e.g. a server restarted halfway through an edit).
  addColumn(db, 'users', 'name', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'project_members', 'name', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'users', 'photo_id', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'users', 'photo', 'BLOB')
  addColumn(db, 'users', 'photo_type', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'users', 'previous_photo_id', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'users', 'previous_photo', 'BLOB')
  addColumn(db, 'users', 'previous_photo_type', "TEXT NOT NULL DEFAULT ''")
  return db
}

// Runs fn so that either all of its changes are saved or none are.
// Example: adding a card inserts the card AND bumps the project's next_num;
// if the second step failed we must not keep the first.
//
// It uses a SAVEPOINT instead of BEGIN/COMMIT because savepoints can be
// nested: one function that uses a transaction can call another.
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
