import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../db.js'

let path
let opened = []

const open = (...args) => {
  const db = openDatabase(...args)
  opened.push(db)
  return db
}

beforeEach(() => {
  path = join(tmpdir(), `daloy-test-${randomUUID()}.db`)
})

afterEach(() => {
  for (const db of opened) db.close()
  opened = []
  rmSync(path, { force: true })
})

const tables = (db) =>
  db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((r) => r.name)
const version = (db) => db.prepare('PRAGMA user_version').get().user_version

describe('openDatabase', () => {
  it('sets up a new file with every table, without calling it an upgrade', () => {
    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(tables(db)).toEqual(['cards', 'password_resets', 'projects', 'sessions', 'users'])
    expect(version(db)).toBe(3)
    expect(onUpgrade).not.toHaveBeenCalled()
  })

  it('adds the reset links table to a file from before it, keeping accounts and projects', () => {
    // A database file as the version without "forgot password" left it
    const old = open(path)
    old.exec('DROP TABLE password_resets; PRAGMA user_version = 2;')
    old.prepare("INSERT INTO users (id, email, password_hash) VALUES ('u1', 'a@b.co', 'x')").run()
    old.prepare("INSERT INTO projects (id, user_id, name, key, icon, position) VALUES ('p1', 'u1', 'Kept', 'K', 'palm', 0)").run()
    old.close()
    opened = []

    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(version(db)).toBe(3)
    expect(tables(db)).toContain('password_resets')
    expect(db.prepare('SELECT email FROM users').all()).toEqual([{ email: 'a@b.co' }])
    expect(db.prepare('SELECT name FROM projects').all().map((r) => r.name)).toEqual(['Kept'])
    expect(onUpgrade).not.toHaveBeenCalled()
  })

  it('removes projects saved before accounts existed when upgrading an old file, and says so', () => {
    // A database file as the version without accounts left it
    const old = new DatabaseSync(path)
    old.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT, key TEXT UNIQUE, icon TEXT, next_num INTEGER, position INTEGER);
      CREATE TABLE cards (id TEXT PRIMARY KEY, project_id TEXT, key TEXT, title TEXT, status TEXT, position INTEGER);
      INSERT INTO projects VALUES ('p1', 'Old', 'OLD', 'palm', 2, 0), ('p2', 'Old 2', 'OLD2', 'palm', 1, 1);
      INSERT INTO cards VALUES ('c1', 'p1', 'OLD-1', 'Old card', 'todo', 0);
      PRAGMA user_version = 1;
    `)
    old.close()

    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(onUpgrade).toHaveBeenCalledWith('Added accounts. Removed 2 project(s) saved before accounts existed.')
    expect(version(db)).toBe(3)
    expect(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n).toBe(0)
    expect(db.prepare('SELECT COUNT(*) AS n FROM cards').get().n).toBe(0)
    // The new projects table has an owner column
    expect(db.prepare('PRAGMA table_info(projects)').all().map((c) => c.name)).toContain('user_id')
  })

  it('leaves an up-to-date file alone when opened again', () => {
    const first = open(path)
    first.prepare("INSERT INTO users (id, email, password_hash) VALUES ('u1', 'a@b.co', 'x')").run()
    first.prepare("INSERT INTO projects (id, user_id, name, key, icon, position) VALUES ('p1', 'u1', 'Kept', 'K', 'palm', 0)").run()
    first.close()
    opened = []

    const onUpgrade = vi.fn()
    const again = open(path, { onUpgrade })
    expect(onUpgrade).not.toHaveBeenCalled()
    expect(again.prepare('SELECT name FROM projects').all().map((r) => r.name)).toEqual(['Kept'])
  })
})
