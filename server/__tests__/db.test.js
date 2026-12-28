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
// The version every file is brought up to
const LATEST = 8

describe('openDatabase', () => {
  it('sets up a new file with every table, without calling it an upgrade', () => {
    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(tables(db)).toEqual(['card_comments', 'cards', 'password_resets', 'project_members', 'projects', 'sessions', 'users'])
    expect(version(db)).toBe(LATEST)
    expect(onUpgrade).not.toHaveBeenCalled()
  })

  it("adds project members to a file from before them, clearing assignees that aren't the owner's email", () => {
    // A database file as the version without project members left it
    const old = open(path)
    old.exec('DROP TABLE project_members; PRAGMA user_version = 3;')
    old.prepare("INSERT INTO users (id, email, password_hash) VALUES ('u1', 'owner@b.co', 'x')").run()
    old.prepare("INSERT INTO projects (id, user_id, name, key, icon, position) VALUES ('p1', 'u1', 'Kept', 'K', 'palm', 0)").run()
    const addCard = old.prepare("INSERT INTO cards (id, project_id, key, title, assignee, status, position) VALUES (?, 'p1', ?, 'T', ?, 'todo', ?)")
    addCard.run('c1', 'K-1', 'Joana', 0)
    addCard.run('c2', 'K-2', 'owner@b.co', 1)
    addCard.run('c3', 'K-3', '', 2)
    addCard.run('c4', 'K-4', 'someone@else.co', 3)
    old.close()
    opened = []

    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(version(db)).toBe(LATEST)
    expect(tables(db)).toContain('project_members')
    expect(db.prepare('SELECT id, assignee FROM cards ORDER BY id').all().map((r) => [r.id, r.assignee])).toEqual([
      ['c1', ''],
      ['c2', 'owner@b.co'],
      ['c3', ''],
      ['c4', ''],
    ])
    expect(onUpgrade).toHaveBeenCalledWith("Added project members. Cleared 2 assignee(s) that were not an account's email.")
  })

  it('adds the reset links table to a file from before it, keeping accounts and projects', () => {
    // A database file as the version without "forgot password" left it
    const old = open(path)
    old.exec('DROP TABLE password_resets; DROP TABLE project_members; PRAGMA user_version = 2;')
    old.prepare("INSERT INTO users (id, email, password_hash) VALUES ('u1', 'a@b.co', 'x')").run()
    old.prepare("INSERT INTO projects (id, user_id, name, key, icon, position) VALUES ('p1', 'u1', 'Kept', 'K', 'palm', 0)").run()
    old.close()
    opened = []

    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(version(db)).toBe(LATEST)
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
    expect(version(db)).toBe(LATEST)
    expect(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n).toBe(0)
    expect(db.prepare('SELECT COUNT(*) AS n FROM cards').get().n).toBe(0)
    // The new projects table has an owner column
    expect(db.prepare('PRAGMA table_info(projects)').all().map((c) => c.name)).toContain('user_id')
  })

  it('adds the name columns to a file from before names, keeping everything else', () => {
    // A database file as the version without names left it
    const old = open(path)
    old.exec('ALTER TABLE users DROP COLUMN name; ALTER TABLE project_members DROP COLUMN name; PRAGMA user_version = 4;')
    old.prepare("INSERT INTO users (id, email, password_hash) VALUES ('u1', 'a@b.co', 'x')").run()
    old.close()
    opened = []

    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(version(db)).toBe(LATEST)
    expect(db.prepare('SELECT email, name FROM users').all()).toEqual([{ email: 'a@b.co', name: '' }])
    expect(db.prepare('PRAGMA table_info(project_members)').all().map((c) => c.name)).toContain('name')
    expect(onUpgrade).not.toHaveBeenCalled()
  })

  it('adds the photo columns to a file from before photos, keeping its accounts', () => {
    // A database file as the version without profile photos left it
    const old = open(path)
    old.exec(`
      ALTER TABLE users DROP COLUMN photo_id; ALTER TABLE users DROP COLUMN photo; ALTER TABLE users DROP COLUMN photo_type;
      PRAGMA user_version = 6;
    `)
    old.prepare("INSERT INTO users (id, email, name, password_hash) VALUES ('u1', 'a@b.co', 'Ana', 'x')").run()
    old.close()
    opened = []

    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(version(db)).toBe(LATEST)
    expect(db.prepare('SELECT email, name, photo_id, photo, photo_type FROM users').all()).toEqual([
      { email: 'a@b.co', name: 'Ana', photo_id: '', photo: null, photo_type: '' },
    ])
    expect(onUpgrade).not.toHaveBeenCalled()
  })

  it('adds the previous photo columns to a file from before them, keeping the photo', () => {
    const old = open(path)
    old.exec(`
      ALTER TABLE users DROP COLUMN previous_photo_id; ALTER TABLE users DROP COLUMN previous_photo;
      ALTER TABLE users DROP COLUMN previous_photo_type;
      PRAGMA user_version = 7;
    `)
    old.prepare("INSERT INTO users (id, email, password_hash, photo_id) VALUES ('u1', 'a@b.co', 'x', 'pic')").run()
    old.close()
    opened = []

    const db = open(path)
    expect(version(db)).toBe(LATEST)
    expect(db.prepare('SELECT photo_id, previous_photo_id, previous_photo, previous_photo_type FROM users').all()).toEqual([
      { photo_id: 'pic', previous_photo_id: '', previous_photo: null, previous_photo_type: '' },
    ])
  })

  it('adds the comments table to a file from before comments, keeping its cards', () => {
    // A database file as the version without comments left it
    const old = open(path)
    old.exec('DROP TABLE card_comments; PRAGMA user_version = 5;')
    old.prepare("INSERT INTO users (id, email, password_hash) VALUES ('u1', 'a@b.co', 'x')").run()
    old.prepare("INSERT INTO projects (id, user_id, name, key, icon, position) VALUES ('p1', 'u1', 'Kept', 'K', 'palm', 0)").run()
    old.prepare("INSERT INTO cards (id, project_id, key, title, status, position) VALUES ('c1', 'p1', 'K-1', 'Kept', 'todo', 0)").run()
    old.close()
    opened = []

    const onUpgrade = vi.fn()
    const db = open(path, { onUpgrade })
    expect(version(db)).toBe(LATEST)
    expect(tables(db)).toContain('card_comments')
    expect(db.prepare('SELECT title FROM cards').all()).toEqual([{ title: 'Kept' }])
    expect(onUpgrade).not.toHaveBeenCalled()
  })

  it('adds missing name columns even to a file that already says version 5', () => {
    const half = open(path)
    half.exec('ALTER TABLE users DROP COLUMN name; ALTER TABLE project_members DROP COLUMN name;')
    half.close()
    opened = []

    const db = open(path)
    expect(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)).toContain('name')
    expect(db.prepare('PRAGMA table_info(project_members)').all().map((c) => c.name)).toContain('name')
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
